// F61: 연결 코드 없이 비서 앱과 잇기. 이어온이 시작 열쇠를 만들어 지문만 내주고, 주인이 [연결]을 누르면 허용 창을 열어 준 뒤 끝난 것을 스스로 알아챈다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { startFakeConnector } from './fake-connector.mjs';
import { koView } from './web-page.mjs';

const MEM = 'u_0123456789abcdef';
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { timing, register = true, paired = true } = {}) {
  const log = []; const write = process.stderr.write; process.stderr.write = function (s, ...a) { log.push(String(s)); return write.call(this, s, ...a); }; t.after(() => { process.stderr.write = write; });
  const c = await startFakeConnector(); t.after(() => c.close());
  const w = await world(t, { start: () => startFakeA2a(), members: [MEM], timing: { startLookMs: 20, ...timing }, config: (dir) => {
    for (const d of ['', 'requests', 'results']) mkdirSync(join(dir, 'handover', d), { mode: 0o700 });
    return { itmaruHandoverDir: join(dir, 'handover'), publicUrl: 'https://ieon.example' };
  } });
  const at = (...p) => join(w.dir, 'handover', ...p);
  const send = async (content, id = randomUUID()) => {
    writeFileSync(at('requests', 'x.partial'), JSON.stringify({ v: 1, ...content }), { mode: 0o600 }); renameSync(at('requests', 'x.partial'), at('requests', `${id}.json`));
    return until(() => existsSync(at('results', `${id}.json`)) && JSON.parse(readFileSync(at('results', `${id}.json`), 'utf8')));
  };
  const link = (o = {}) => send({ kind: 'link', user: 'admin', assistant: 'dots', url: c.url, ...o });
  if (paired) await w.adopt('itm_test.caller-1');
  if (register) c.digest = (await link()).digest;
  const start = (who = w.web, assistant = 'dots') => who('POST', '/v1/assistants/start', { assistant });
  const app = async () => (await w.assistant('dots')).app;
  const kept = () => readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8');
  return { w, c, log, send, link, start, app, kept };
}

test('준비: 이어온이 시작 열쇠를 만들어 지문만 알리고, 다시 시켜도 같은 지문이다', async (t) => {
  const { c, link, send, kept, log } = await setup(t, { register: false }); const id = randomUUID();
  const one = await send({ kind: 'link', user: 'admin', assistant: 'dots', url: c.url }, id);
  assert.deepEqual(Object.keys(one).sort(), ['digest', 'ok', 'userId', 'v']); assert.match(one.digest, /^[0-9a-f]{64}$/);
  assert.equal((await link()).digest, one.digest); assert.notEqual((await link({ user: MEM })).digest, one.digest);
  const token = Object.values(JSON.parse(kept())).map((v) => v?.token).find((x) => x && createHash('sha256').update(x).digest('hex') === one.digest);
  assert.ok(token); assert.ok(!JSON.stringify(one).includes(token)); assert.ok(!log.join('').includes(token)); assert.ok(!log.join('').includes(one.digest));
  // 연결기가 바뀌면 전 열쇠를 새 곳으로 보내지 않는다
  assert.notEqual((await link({ url: 'https://other.example' })).digest, one.digest);
  for (const bad of [{ url: 'http://other.example' }, { url: 'https://a.example/path' }, { url: undefined }, { assistant: 'nobody' }, { assistant: undefined }]) assert.equal((await link(bad)).error, 'bad_request', JSON.stringify(bad));
  assert.equal((await link({ user: 'u_none' })).error, 'user_not_found');
});

test('[연결] 한 번: 창 주소를 받고, 앱에서 허용하면 화면을 닫아도 저절로 연결된다', async (t) => {
  const { w, c, start, app, kept, log } = await setup(t);
  await w.restart(); assert.deepEqual(await app(), { state: 'off', waiting: false }); // 처음 여는 화면부터 안다(모르는 채로 내면 허용 창 없이 연결을 누르게 된다)
  const r = await start(); assert.equal(r.status, 200); assert.ok(r.body.url.startsWith(`${c.url}/link/`)); assert.deepEqual(c.starts, ['이어온 ieon.example · 관리자']);
  assert.deepEqual(await app(), { state: 'off', waiting: true }); assert.equal((await w.assistant('dots')).link, null);
  c.connected = true; await until(async () => (await app()).state === 'part'); assert.equal((await w.assistant('dots')).link, null); // 받을 준비까지 끝나야 한다
  c.subscribed = true; const n = w.fake.executed.length;
  await until(() => log.join('').includes('"assistant_link","assistant":"dots","state":"ready"')); await w.ready('dots');
  assert.deepEqual(await app(), { state: 'on', waiting: false }); assert.equal(w.fake.executed.length, n); // 확인용 의뢰는 보내지 않는다
  const token = Object.entries(JSON.parse(kept())).find(([k]) => k.startsWith('start:'))[1].token; const view = JSON.stringify((await w.web('GET', '/v1/assistants')).body);
  for (const secret of [token, r.body.url]) { assert.ok(!view.includes(secret)); assert.ok(!log.join('').includes(secret)); }
});

test('이미 이어져 있으면 창을 열지 않고 바로 연결한다', async (t) => {
  const { w, c, start } = await setup(t); c.connected = c.subscribed = true;
  const r = await start(); assert.deepEqual(r.body, { connected: true }); assert.equal(c.starts.length, 0); await w.ready('dots');
});

test('쓰던 연결이 앱 쪽에서 끊기면 알려 주고, 다시 이으면 대화와 연결은 그대로다', async (t) => {
  const { w, c, start, app } = await setup(t, { timing: { startSeenMs: 30 } }); c.connected = c.subscribed = true; await w.connect('dots');
  const before = (await w.assistant('dots')).link; await until(async () => (await app()).state === 'on');
  c.connected = c.subscribed = false; await until(async () => (await app()).state === 'off'); assert.equal((await w.assistant('dots')).link.state, 'ready');
  assert.ok((await start()).body.url); c.connected = c.subscribed = true; await until(async () => { const a = await app(); return a.state === 'on' && !a.waiting; });
  const after = (await w.assistant('dots')).link; assert.equal(after.linkId, before.linkId); assert.equal(after.conversationId, before.conversationId);
});

test('연결하지 못했던 비서도 허용이 끝나면 다시 시도한다', async (t) => {
  const { w, c, start } = await setup(t); await w.connect('dots'); const { linkId } = (await w.assistant('dots')).link;
  w.app.store.assistants.saveLink(linkId, { state: 'failed', error: 'assistant_unsupported' });
  await start(); c.connected = c.subscribed = true; await w.ready('dots');
});

test('기다리다 해제하거나 잇마루와 끊으면 나중에 허용이 끝나도 저절로 연결하지 않는다', async (t) => {
  const { w, c, start, app } = await setup(t); await w.connect('dots'); await start(); assert.equal((await app()).waiting, true);
  await w.web('DELETE', `/v1/assistants/${(await w.assistant('dots')).link.linkId}`); assert.equal((await app()).waiting, false);
  c.connected = c.subscribed = true; await nap(150); assert.equal((await w.assistant('dots')).link, null);
  c.connected = c.subscribed = false; await nap(50); await start(); await w.web('DELETE', '/v1/assistants/account'); c.connected = c.subscribed = true; await nap(150); assert.equal((await w.assistant('dots')).link, null);
});

test('기다리는 시간이 지나면 그만 묻고, 다시 누르면 된다', async (t) => {
  const { c, start, app } = await setup(t, { timing: { startMaxMs: 120, startSeenMs: 60_000 } }); await start(); await until(async () => !(await app()).waiting);
  const n = c.states; await nap(100); assert.ok(c.states <= n + 1); assert.equal((await start()).status, 200); assert.equal(c.starts.length, 2);
});

test('주인의 웹에서만: 가입자·메신저는 남의 것을 시작하지 못하고, 준비되지 않은 비서는 없다고 한다', async (t) => {
  const { w, c, start } = await setup(t);
  assert.equal((await start(w.as(MEM))).status, 404); assert.equal((await w.as(MEM)('GET', '/v1/assistants')).body.assistants.find((a) => a.assistant === 'dots').app, null);
  assert.equal((await start((...a) => w.call('msg', ...a))).status, 403); assert.equal((await start(w.web, 'duet')).status, 404); assert.equal((await start(w.web, 'constructor')).status, 404); assert.equal(c.starts.length, 0);
});

test('가입자에게는 자기 이메일이 보이고, 가입자를 지우면 시작 열쇠도 지운다', async (t) => {
  const { w, c, link, send, start, kept } = await setup(t, { register: false }); c.digest = (await link({ user: MEM })).digest;
  const mem = w.as(MEM); assert.equal((await start(mem)).body.error, 'assistant_not_ready'); // 잇마루 열쇠가 먼저다
  const { credentialId, digest } = await send({ kind: 'create', user: MEM }); w.fake.prints.set(credentialId, digest); await send({ kind: 'activate', user: MEM, credentialId });
  assert.ok((await start(mem)).body.url); assert.deepEqual(c.starts, [`이어온 ieon.example · ${MEM}@example.com`]);
  assert.ok(kept().includes(`start:${MEM}:dots`));
  assert.equal((await w.web('POST', `/v1/admin/users/${MEM}/delete`, {})).status < 300, true); assert.ok(!kept().includes(`start:${MEM}:dots`));
});

test('연결기가 꺼져 있거나 닿지 않거나 이상한 주소를 주면 창을 열지 않고 까닭을 알린다', async (t) => {
  const { w, c, start, app } = await setup(t, { timing: { startSeenMs: 10 } }); await until(async () => (await app()).state === 'off');
  c.off = true; assert.deepEqual([(await start()).status, (await start()).body.error], [409, 'assistant_app_not_ready']); assert.equal((await until(async () => { const a = await app(); return a.state === null && a; })).waiting, false); // 모르면 끊겼다고 하지 않는다
  c.off = false; await until(async () => (await app()).state === 'off');
  for (const fault of [503, 'cut', 302, 429]) { c.fault = fault; const r = await start(); assert.deepEqual([r.status, r.body.error], [502, 'assistant_app_unreachable'], String(fault)); }
  await nap(40); assert.equal((await app()).state, 'off'); c.fault = null; // 잠깐 닿지 않은 것은 마지막으로 안 상태 그대로
  for (const given of ['https://elsewhere.example/link/x', 'javascript:alert(1)', `${c.url}/other/x`]) { c.given = given; assert.equal((await start()).body.error, 'assistant_app_unreachable', given); }
  c.given = null; const { digest } = c; c.digest = '0'.repeat(64); assert.equal((await start()).body.error, 'assistant_app_not_ready'); c.digest = digest; assert.equal((await app()).waiting, false);
  // 연결 자체는 막지 않는다
  c.fault = 503; await w.connect('dots');
});

test('준비하지 않은 이어온은 전과 같다', async (t) => {
  const { w, c, start, app } = await setup(t, { register: false }); assert.equal(await app(), null); assert.equal((await start()).status, 404); await w.connect('dots'); assert.equal(c.seen.length, 0);
});

test('화면: 앱과 이어지지 않은 비서는 [연결]이 허용 창을 열고, 묶어 연결하는 목록에는 넣지 않는다', () => {
  const page = koView('settings.html'); for (const part of ["asDo('/start', { method: 'POST', body: { assistant: a.assistant } })", "!a.link && a.status === 'available' && !asNeedApp(a)", 'x.app?.waiting']) assert.ok(page.includes(part), part);
});
