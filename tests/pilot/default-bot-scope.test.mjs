// PA-1: 기본 봇의 공용 대화 누출. 고른 대화는 그 봇에만, 고른 봇은 고른 것만(목록·직접 API 모두).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../src/pilot/server.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const bind = (id, apps) => ({ conversationId: id, ownerUserId: 'u_sinsan', appIds: apps, hostId: 'h_sinsan', engine: 'codex_thread', sessionRef: 'ref-' + id });
const config = (dir) => ({
  dbPath: join(dir, 'pilot.db'),
  users: [{ tokenSha256: sha('web'), userId: 'u_sinsan', appId: 'app_web' }, { tokenSha256: sha('msg'), userId: 'u_sinsan', appId: 'app_messenger' }],
  devices: [{ tokenSha256: sha('dev'), hostId: 'h_sinsan' }],
  bindings: [bind('c_shared1', ['app_web', 'app_messenger']), bind('c_shared2', ['app_web', 'app_messenger']), bind('c_qa', ['app_web']), bind('c_private', ['app_web'])],
});
async function open(dir) {
  const app = createApp(config(dir));
  const port = await app.listen(0);
  const call = (path, { token = 'web', method = 'GET', body, bot, headers } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(bot ? { 'x-ieon-bot': bot } : {}), ...headers }, body: body && JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json() }));
  const ids = async (bot) => (await call('/v1/conversations', { token: 'msg', bot })).body.conversations.map((c) => c.conversationId);
  return { app, call, ids };
}
const tmp = (t) => { const dir = mkdtempSync(join(tmpdir(), 'ieon-scope-')); const apps = []; t.after(async () => { for (const a of apps) await a.close(); rmSync(dir, { recursive: true, force: true }); }); return { dir, apps }; };
async function start(t) { const w = tmp(t); const o = await open(w.dir); w.apps.push(o.app); return o; }

test('카카오 기본 봇에 대화 하나를 고르면 그 하나만 보이고, 다른 메신저 기본 봇에는 새지 않는다', async (t) => {
  const { app, call, ids } = await start(t);
  await call('/v1/admin/bots/kakao/default', { method: 'PUT', body: { name: '기본 봇' } });
  assert.deepEqual(await ids('kakao:default'), ['c_shared1', 'c_shared2']); // 고르기 전에는 지금까지처럼 메신저 공용
  const saved = await call('/v1/admin/bots/kakao/default', { method: 'PUT', body: { name: '기본 봇', sessions: ['c_qa'] } });
  assert.equal(saved.body.scope, 'selected');
  assert.deepEqual(await ids('kakao:default'), ['c_qa']);
  for (const b of ['telegram:default', 'discord:default', 'slack:default', 'line:default']) assert.deepEqual(await ids(b), ['c_shared1', 'c_shared2'], b);
  // 목록만 가린 것이 아니라 직접 API도 막는다
  const ask = (bot, id) => call(`/v1/conversations/${id}/requests`, { token: 'msg', bot, method: 'POST', headers: { 'idempotency-key': 'key-' + id + bot.replace(':', '-') }, body: { question: 'x' } });
  await fetch(''.concat('http://127.0.0.1:', app.server.address().port, '/v1/device/jobs'), { headers: { authorization: 'Bearer dev' } });
  assert.equal((await ask('kakao:default', 'c_shared1')).status, 404);
  assert.equal((await ask('telegram:default', 'c_qa')).status, 404);
  assert.equal((await call('/v1/conversations/c_shared1/messages', { token: 'msg', bot: 'kakao:default' })).status, 404);
  const ok = await ask('kakao:default', 'c_qa');
  assert.equal(ok.status, 202);
  assert.equal((await call(`/v1/requests/${ok.body.requestId}`, { token: 'msg', bot: 'telegram:default' })).status, 404);
});

test('범위를 "모두"로 두면 공용 대화와 고른 대화를 함께 보고, 고른 대화는 여전히 그 봇에만', async (t) => {
  const { app, call, ids } = await start(t);
  await call('/v1/admin/bots/telegram/default', { method: 'PUT', body: { name: '기본 봇', sessions: ['c_qa'], scope: 'shared' } });
  assert.deepEqual(await ids('telegram:default'), ['c_shared1', 'c_shared2', 'c_qa']);
  assert.deepEqual(await ids('discord:default'), ['c_shared1', 'c_shared2']);
  assert.equal((await call('/v1/admin/bots/telegram/default', { method: 'PUT', body: { name: '기본 봇', scope: 'everything' } })).body.error, 'bad_scope');
  // 이름만 바꾸면 범위는 그대로
  await call('/v1/admin/bots/telegram/default', { method: 'PUT', body: { name: '새 이름' } });
  assert.deepEqual(await ids('telegram:default'), ['c_shared1', 'c_shared2', 'c_qa']);
  // 고른 것만 + 고른 것 없음 = 아무것도 안 보임
  await call('/v1/admin/bots/telegram/default', { method: 'PUT', body: { name: '새 이름', scope: 'selected', sessions: [] } });
  assert.deepEqual(await ids('telegram:default'), []);
});

test('예전 DB 옮기기: 고른 대화가 있던 기본 봇만 "고른 것만"이 되고 나머지는 그대로', async (t) => {
  const { dir, apps } = tmp(t);
  const first = await open(dir); await first.app.close();
  const db = new DatabaseSync(join(dir, 'pilot.db'));
  db.exec('ALTER TABLE bots DROP COLUMN scope');
  db.prepare("INSERT INTO bot_sessions (platform, bot_id, conversation_id) VALUES ('telegram', 'default', 'c_qa')").run();
  db.close();
  const { app, ids } = await open(dir); apps.push(app);
  assert.deepEqual(await ids('telegram:default'), ['c_qa']);
  assert.deepEqual(await ids('discord:default'), ['c_shared1', 'c_shared2']);
});
