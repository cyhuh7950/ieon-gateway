// 기본값으로 바로 되게(2026-12-24 신산님): 새 봇에 주인 저절로 허용, 비서 이름의 봇 1:1 방에 그 비서 저절로 더하기. 모두 고칠 수 있다.
// 실제 서버 + 실제 봇 실행기 + 실제 브리지. 메신저·잇마루는 대역(모델·외부 접속 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, until } from './assistants-world.mjs';
import { createBotRunner } from '../../src/pilot/messenger/runner.mjs';
import { serverApi } from '../../src/pilot/messenger/bridge.mjs';

const ME = '7253';
async function setup(t, { people = [ME], assistant = true, seenMs = 0 } = {}) {
  const w = await world(t); const S = w.app.store;
  if (assistant) await w.connect('dots');
  // 허브와 같은 상태: 공통 허용 사용자·숫자 주인 등록 없이 기본 봇에 더한 사람만 있다
  assert.equal(S.saveBot({ platform: 'telegram', botId: 'default', name: '기본 봇', callNames: [], extraUsers: people, enabled: true }).http, 200);
  assert.equal((await w.web('PUT', '/v1/admin/bots/telegram/dots', { name: 'dots', callNames: ['어울'] })).status, 200);
  writeFileSync(join(w.dir, 'msg.token'), 'msg'); const started = new Map(); const sent = [];
  const runner = createBotRunner({ api: serverApi(w.base, join(w.dir, 'msg.token')), apiFor: (p, b) => serverApi(w.base, join(w.dir, 'msg.token'), `${p}:${b}`),
    env: { TELEGRAM_BOT_TOKEN: 'T0', TELEGRAM_BOT_DOTS_TOKEN: 'T1' }, allowedUsers: {}, roomsPath: join(w.dir, 'rooms.json'), allowRefreshMs: 0,
    runners: { telegram: (o) => { started.set(o.token, o); o.log({ platform: 'telegram', event: 'started', bot: '@' + o.token }); return { push: async (a, text) => { sent.push(text); } }; } },
    bridgeOpts: { pollMs: 5, slowPollMs: 5, waitMs: 5000, seenMs } });
  t.after(() => runner.stopAll()); await runner.sync(); let n = 0;
  const say = async (text, { user = ME, token = 'T1', chat = user, isGroup = false, called = false } = {}) => { const out = []; await started.get(token).onMessage({ platform: 'telegram', userId: Number(user), userName: '나', chatId: Number(chat), text, msgId: `m${++n}`, isGroup, called }, async (s) => { out.push(s); }); return out; };
  const rooms = async () => (await w.assistant('dots')).link.rooms.map((r) => r.roomKey);
  return { w, S, runner, say, rooms, sent };
}
const ROOM = `telegram:dots:${ME}`;

test('새 봇에 첫 글을 쓰면 허용·주인·방을 정하지 않아도 Dots가 바로 답한다', async (t) => {
  const s = await setup(t); const out = await s.say('안녕');
  assert.deepEqual(out, ['Dots#1: 안녕']); assert.deepEqual(await s.rooms(), [ROOM]);
  assert.match((await s.say('또')).join('\n'), /Dots#2: 또/);
  assert.equal((await s.w.web('GET', '/v1/assistants')).body.owners.find((o) => o.platform === 'telegram').senderId, ME);
  assert.deepEqual((await s.w.web('GET', '/v1/admin/denied')).body.denied, []);
});

test('시작을 눌러도 참고 글을 보내지 않고 비서에도 의뢰하지 않는다', async (t) => {
  const s = await setup(t); const before = s.w.fake.executed.length;
  for (let i = 0; i < 2; i += 1) assert.deepEqual(await s.say('/start'), []);
  assert.match((await s.say('/sessions')).join('\n'), /Dots/); assert.equal(s.w.fake.executed.length, before);
});

test('웹에서 방을 빼면 다시 더하지 않고, 웹에서 다시 더할 수 있다', async (t) => {
  const s = await setup(t); await s.say('안녕'); assert.equal((await s.w.room('dots', ROOM, false)).status, 200);
  const n = s.w.fake.executed.length; await s.say('이제는'); assert.deepEqual(await s.rooms(), []); assert.equal(s.w.fake.executed.length, n);
  assert.equal((await s.w.room('dots', ROOM)).status, 200); assert.match((await s.say('다시')).join('\n'), /Dots#2: 다시/);
});

test('모르는 사람은 저절로 허용하지 않고, 비서도 쓰지 못한다', async (t) => {
  const s = await setup(t); assert.deepEqual(await s.say('안녕', { user: '99' }), []); assert.deepEqual(await s.rooms(), []);
  assert.equal((await s.w.web('GET', '/v1/admin/denied')).body.denied[0].userId, '99');
});

test('기본 봇에 둘 이상이면 짐작하지 않고, 웹에서 고르면 그때부터 된다', async (t) => {
  const s = await setup(t, { people: [ME, '88'] }); assert.deepEqual(await s.say('안녕'), []); assert.deepEqual(await s.rooms(), []);
  assert.equal((await s.w.web('PUT', '/v1/assistants/owner', { platform: 'telegram', senderId: ME })).status, 200);
  assert.match((await s.say('안녕')).join('\n'), /Dots#1: 안녕/); assert.deepEqual(await s.say('안녕', { user: '88' }), []);
});

test('허용 목록에서 빠진 계정은 주인이었어도 더 쓰지 못한다', async (t) => {
  const s = await setup(t); await s.say('안녕');
  s.S.saveBot({ platform: 'telegram', botId: 'default', name: '기본 봇', callNames: [], extraUsers: [], enabled: true }); await s.runner.sync();
  assert.deepEqual(await s.say('아직?'), []);
});

test('기본 봇과 부르지 않은 단체방에는 저절로 더하지 않는다', async (t) => {
  const s = await setup(t); await s.say('/sessions', { token: 'T0' }); assert.deepEqual(await s.say('점심 뭐 먹지', G), []); assert.deepEqual(await s.rooms(), []); assert.equal(s.w.fake.executed.length, 0);
});

// 2026-12-28 신산님 실제 화면: 단체방에 봇을 넣고 @봇으로 불렀더니 "/sessions 후 /use"가 나옴
const G = { chat: '-100', isGroup: true }; const GROUP = 'telegram:dots:-100';
test('주인이 단체방에서 봇을 부르면 웹에서 방을 고르지 않아도 그 비서가 바로 답한다', async (t) => {
  const s = await setup(t); await s.say('1:1 이야기'); assert.deepEqual(await s.say('안녕', { ...G, called: true }), ['Dots#1: 안녕']); assert.deepEqual(await s.rooms(), [ROOM, GROUP]);
  const { link } = await s.w.assistant('dots'); assert.equal(new Set(link.rooms.map((r) => r.conversationId)).size, link.rooms[0].conversationId ? 2 : 1); // 1:1과 따로
  const n = s.w.fake.executed.length; assert.deepEqual(await s.say('우리끼리 하는 말', G), []); assert.equal(s.w.fake.executed.length, n); // 더한 뒤에도 부르지 않은 글에는 답하지 않는다
});

test('단체방에서 비서 이름으로 불러도 된다. 부르지 않은 글을 먼저 써서 방을 이미 알린 뒤여도 같다', async (t) => {
  const s = await setup(t, { seenMs: 600_000 }); await s.say('점심 뭐 먹지', G); assert.deepEqual(await s.rooms(), []);
  assert.deepEqual(await s.say('도츠, 장보기 정리해 줘', G), ['Dots#1: 장보기 정리해 줘']); assert.deepEqual(await s.rooms(), [GROUP]);
  const u = await setup(t, { seenMs: 600_000 }); await u.say('점심 뭐 먹지', G); assert.deepEqual(await u.say('안녕', { ...G, called: true }), ['Dots#1: 안녕']);
});

test('단체방에서 뺀 비서는 다시 불러도 저절로 더하지 않는다', async (t) => {
  const s = await setup(t); await s.say('안녕', { ...G, called: true }); assert.equal((await s.w.room('dots', GROUP, false)).status, 200); const n = s.w.fake.executed.length;
  await s.say('안녕', { ...G, called: true }); await s.say('도츠, 안녕', G); assert.deepEqual(await s.rooms(), []); assert.equal(s.w.fake.executed.length, n);
});

test('주인이 아닌 사람이 단체방에서 불러도 더하지 않는다', async (t) => {
  const s = await setup(t, { people: [ME, '88'] }); assert.equal((await s.w.web('PUT', '/v1/assistants/owner', { platform: 'telegram', senderId: ME })).status, 200);
  await s.say('안녕', { ...G, user: '88', called: true }); await s.say('도츠, 안녕', { ...G, user: '88' }); assert.deepEqual(await s.rooms(), []); assert.equal(s.w.fake.executed.length, 0);
});

test('Codex·Claude와 쓰기로 고른 봇은 단체방에서 불러도 비서를 더하지 않는다', async (t) => {
  const s = await setup(t); assert.equal((await s.w.web('PUT', '/v1/assistants/bot', { platform: 'telegram', botId: 'dots', assistant: '' })).status, 200);
  await s.say('안녕', { ...G, called: true }); await s.say('도츠, 안녕', G); assert.deepEqual(await s.rooms(), []); assert.equal(s.w.fake.executed.length, 0);
});

test('비서의 승인도 그 자리에서 답할 수 있고, 다른 대화의 승인은 전처럼 막는다', async (t) => {
  const s = await setup(t); const wait = s.say('승인 필요한 일');
  await until(async () => { const id = (await s.w.assistant('dots')).link.conversationId; const a = (await s.w.web('GET', `/v1/conversations/${id}/approvals`)).body.approvals; return a.some((x) => x.status === 'pending'); });
  const said = (await s.say('/허용 1')).join('\n'); assert.doesNotMatch(said, /주인/); assert.match((await wait).join('\n'), /Dots#1: 승인 필요한 일/);
  assert.match((await s.say('/허용 1', { token: 'T0' })).join('\n'), /주인/);
});

test('웹에서 봇과 토큰을 저장하는 순간 연결되고, 지우면 그 순간 멈춘다. 저장 전에는 아무것도 확인하지 않는다', async (t) => {
  const s = await setup(t); const stop = new AbortController(); t.after(() => stop.abort()); s.runner.watch(stop.signal);
  const reads = () => s.w.app.store.listBots.calls ?? 0; { const real = s.w.app.store.listBots; s.w.app.store.listBots = function f() { s.w.app.store.listBots.calls = (s.w.app.store.listBots.calls ?? 0) + 1; return real.call(this); }; }
  await new Promise((r) => setTimeout(r, 300)); const idle = reads(); await new Promise((r) => setTimeout(r, 800)); assert.equal(reads(), idle);
  const has = (id) => s.runner.running.has(`telegram:${id}`);
  await s.w.web('DELETE', '/v1/admin/bots/telegram/dots'); await until(() => !has('dots'), 1500);
  await s.w.web('PUT', '/v1/admin/bots/telegram/dots', { name: 'dots' }); await until(() => has('dots'), 1500);
  const rev = (await s.w.web('GET', '/v1/admin/bots')).body.statusRev; const held = s.w.web('GET', `/v1/admin/bots?after=${rev}`); await s.w.web('PUT', '/v1/admin/bots/telegram/dots', { name: 'Dots' });
  assert.equal((await held).body.bots.find((b) => b.botId === 'dots').status.state, 'connected');
});
