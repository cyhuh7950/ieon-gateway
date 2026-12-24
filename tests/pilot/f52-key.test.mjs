// F52: 사람마다 열쇠 하나. 바꿔도 확인 의뢰가 나가지 않고, 옛 열쇠의 늦은 거절이 새 열쇠를 지우지 않는다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const OLD = 'itm_test.caller-1'; const NEW = 'itm_test.caller-2'; const GROUP = 'telegram:default:-100';
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const setup = async (t, ids = ['dots', 'duet'], o = {}) => {
  const w = await world(t, { start: () => startFakeA2a(o.opts), timing: o.timing });
  await w.adopt(OLD); for (const id of ids) await w.connect(id);
  w.fake.tokens.add(NEW); return w;
};
const conv = async (w, id) => (await w.assistant(id)).link.conversationId;
const account = async (w) => (await w.web('GET', '/v1/assistants')).body.account;
const sends = (w) => w.fake.used.filter((x) => x.name === 'SendMessage');
const kept = (w) => readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8');
// 옛 열쇠로 온 요청 하나를 붙잡았다가, 열쇠를 바꾸고 회수한 뒤에 놓는다 → 늦은 401
function holdOld(w, name, match = () => true) {
  let go; let hit; let used = false;
  const reached = new Promise((r) => { hit = r; }); const open = new Promise((r) => { go = r; });
  w.fake.gate = async (n, body, token) => { if (used || n !== name || token !== OLD || !match(body)) return; used = true; hit(); await open; };
  return { reached, go };
}
const swapLate = async (w, h) => { await h.reached; assert.equal((await w.adopt(NEW)).status, 200); w.fake.tokens.delete(OLD); h.go(); };
const textOf = (body) => body.params.message.parts[0].text;

test('열쇠를 바꾸면 확인 의뢰 없이 연결과 대화가 그대로고, 다음 의뢰는 새 열쇠로 간다', async (t) => {
  const w = await setup(t); const c = await conv(w, 'dots'); await w.ask(c, '하나');
  const links = async () => [(await w.assistant('dots')).link, (await w.assistant('duet')).link];
  const before = await links(); const n = w.fake.executed.length;
  assert.equal((await w.adopt(NEW)).status, 200); w.fake.tokens.delete(OLD);
  assert.deepEqual((await links()).map((l) => [l.state, l.linkId, l.conversationId, l.verifiedAt]), before.map((l) => ['ready', l.linkId, l.conversationId, l.verifiedAt]));
  await rest(200); assert.equal(w.fake.executed.length, n);
  assert.equal((await w.ask(c, '둘')).answer, 'Dots#2: 둘'); assert.equal(sends(w).at(-1).token, NEW);
  assert.equal((await account(w)).state, 'paired');
});

test('열쇠 원문은 계정에 하나만 남는다', async (t) => {
  const w = await setup(t); assert.equal(kept(w).split(OLD).length - 1, 1);
  await w.adopt(NEW); assert.equal(kept(w).split(NEW).length - 1, 1); assert.ok(!kept(w).includes(OLD));
});

test('조회 도중에 바꿔도 답은 한 번 오고, 옛 열쇠의 늦은 거절이 새 열쇠를 지우지 않는다', async (t) => {
  const w = await setup(t); const h = holdOld(w, 'GetTask');
  const id = await w.send(await conv(w, 'dots'), '느리게 하나'); await swapLate(w, h); w.fake.finish('하나', '끝');
  assert.equal((await w.status(id, 'completed')).answer, '끝'); assert.equal((await account(w)).state, 'paired');
  assert.equal(w.fake.executed.filter((e) => /하나/.test(e.text)).length, 1);
});

test('보내는 도중에 바꾸면 거절된 의뢰를 같은 번호로 새 열쇠에 한 번 더 보낸다', async (t) => {
  const w = await setup(t); const h = holdOld(w, 'SendMessage', (b) => /보냄/.test(textOf(b)));
  const id = await w.send(await conv(w, 'dots'), '보냄'); await swapLate(w, h);
  assert.equal((await w.status(id, 'completed')).answer, 'Dots#1: 보냄'); assert.equal((await account(w)).state, 'paired');
  assert.deepEqual(sends(w).filter((x) => /보냄/.test(textOf(x.body))).map((x) => [x.token, x.body.params.message.messageId]), [[OLD, id], [NEW, id]]);
});

test('상태 확인 도중에 바꿔도 새 열쇠가 남고 연결이 멈추지 않는다', async (t) => {
  const w = await setup(t, ['dots'], { timing: { healthMs: 40 } }); const h = holdOld(w, `GET ${new URL(w.fake.cardUrlOf('dots')).pathname}`);
  await swapLate(w, h); await rest(150);
  assert.equal((await account(w)).state, 'paired'); assert.equal((await w.assistant('dots')).link.state, 'ready');
  assert.equal((await w.ask(await conv(w, 'dots'), '안녕')).status, 'completed');
});

test('협업에서 함께 부른 비서에게 묻는 도중에 바꿔도 끝까지 간다', async (t) => {
  const w = await setup(t); const b = w.bot(); await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); await w.room('duet', GROUP);
  const h = holdOld(w, 'SendMessage', (x) => /계획/.test(textOf(x)));
  const said = b.say(-100, '도츠 듀엣, 계획', { isGroup: true }); await swapLate(w, h);
  assert.match((await said).at(-1), /Dots → Duet\(완료\)/); assert.equal((await account(w)).state, 'paired');
});

test('지금 열쇠가 거절되면 멈추고, 진행 중 의뢰는 새 열쇠로 결과를 확인한다', async (t) => {
  const w = await setup(t); const id = await w.send(await conv(w, 'dots'), '느리게 하나'); await w.status(id, 'running');
  w.fake.tokens.delete(OLD); assert.equal((await w.status(id, 'unknown')).errorCode, 'itmaru_unreachable'); assert.equal((await account(w)).state, 'revoked');
  assert.equal((await w.assistant('dots')).link.state, 'paused');
  w.fake.finish('하나', '끝'); const n = w.fake.executed.length; await w.adopt(NEW);
  assert.equal((await w.status(id, 'completed')).answer, '끝'); assert.equal(w.fake.executed.length, n); assert.equal((await w.assistant('dots')).link.state, 'ready');
});

test('새 목록에 없는 비서만 멈추고, 다시 있으면 의뢰 없이 돌아온다', async (t) => {
  const w = await setup(t); await w.ask(await conv(w, 'duet'), '하나'); const l = (await w.assistant('duet')).link;
  const [skill, duet] = [...w.fake.agents].find(([, v]) => v.id === 'duet'); w.fake.agents.delete(skill); await w.adopt(NEW);
  const gone = (await w.assistant('duet')).link; assert.deepEqual([gone.state, gone.error], ['failed', 'assistant_not_registered']);
  assert.equal((await w.assistant('dots')).link.state, 'ready');
  const n = w.fake.executed.length; w.fake.agents.set(skill, duet); await w.adopt(OLD);
  const back = (await w.assistant('duet')).link; assert.deepEqual([back.state, back.error, back.linkId, back.conversationId], ['ready', null, l.linkId, l.conversationId]);
  await rest(150); assert.equal(w.fake.executed.length, n);
  assert.match((await w.ask(l.conversationId, '둘')).answer, /#2: 둘/);
});

test('열쇠는 관리자만 넣는다', async (t) => {
  const w = await world(t, { start: () => startFakeA2a(), members: ['u_mem'] }); const mem = w.as('u_mem');
  const r = await mem('PUT', '/v1/assistants/account/key', { token: OLD }); assert.deepEqual([r.status, r.body.error], [403, 'admin_only']);
  assert.equal(w.fake.used.length, 0);
  assert.equal((await mem('GET', '/v1/assistants')).body.keyEntry, false);
  assert.equal((await w.web('GET', '/v1/assistants')).body.keyEntry, true); assert.equal((await w.adopt(OLD)).status, 200);
});

test('옛 열쇠로 나간 요청이 끝나야 회수해도 된다고 알려 준다', async (t) => {
  const w = await setup(t); const h = holdOld(w, 'SendMessage', (b) => /천천히/.test(textOf(b)));
  const id = await w.send(await conv(w, 'dots'), '천천히'); await h.reached; await w.adopt(NEW);
  let done = false; const idle = w.app.assistants.idle(OLD).then(() => { done = true; });
  await rest(100); assert.equal(done, false); h.go(); await idle; assert.equal(done, true);
  await w.status(id, 'completed'); await w.app.assistants.idle('itm_none.unused-000');
});
