// F52: 취소할 수 없는 비서의 답을 기다리지 않기로 하고 대화를 다시 연다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const DM = 'telegram:default:1'; const HOUR = 3600_000;
const cancel = (state) => ({ grade: 'delayed', expectedWaitSeconds: 90, features: [{ id: 'cancel', name: '취소', state }] });
async function setup(t, { grade = cancel('unsupported'), ...o } = {}) {
  const w = await world(t, { start: () => startFakeA2a(), ...o });
  if (grade) w.fake.grades.dots = grade;
  await w.adopt('itm_test.caller-1'); await w.connect('dots');
  const conv = (await w.assistant('dots')).link.conversationId;
  const post = async (id, what, api = w.web) => { const r = await api('POST', `/v1/requests/${id}/${what}`, {}); return r.status < 300 ? [r.status, r.body.status] : [r.status, r.body.error]; };
  const get = async (id) => (await w.web('GET', `/v1/requests/${id}`)).body;
  const slow = async (word) => { const id = await w.send(conv, `느리게 ${word}`); await w.status(id, 'running'); return id; };
  // 처음 보낸 시각을 옮긴다
  const age = (id, ms) => { const db = new DatabaseSync(join(w.dir, 'pilot.db')); assert.equal(db.prepare('UPDATE assistant_tasks SET sent_at = ? WHERE request_id = ?').run(new Date(Date.now() - ms).toISOString(), id).changes, 1); db.close(); };
  return { w, conv, post, get, slow, age, cancels: () => w.fake.calls.filter((c) => c === 'CancelTask').length };
}
const still = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('취소 미지원 비서: 멈추면 묻고, 그만두면 다음 의뢰를 받는다. 취소를 보내지 않고 늦은 답도 받지 않는다', async (t) => {
  const s = await setup(t); const { w, conv } = s; const id = await s.slow('하나');
  assert.deepEqual(await s.post(id, 'stop'), [409, 'stop_waiting_offered']); assert.equal((await s.get(id)).canStopWaiting, true); assert.equal((await s.get(id)).status, 'running');
  const row = (await w.web('GET', '/v1/tasks?filter=active')).body.tasks.find((x) => x.requestId === id); assert.deepEqual([row.canStop, row.canStopWaiting], [false, true]);
  assert.equal((await w.web('POST', `/v1/conversations/${conv}/requests`, { question: '다음' }, { 'idempotency-key': `k-${randomUUID()}` })).status, 409);
  assert.deepEqual(await s.post(id, 'stop-waiting'), [200, 'abandoned']);
  const v = await s.get(id); assert.deepEqual([v.status, v.errorCode, v.answer, v.canStopWaiting], ['abandoned', 'stopped_waiting', null, false]);
  assert.equal((await w.ask(conv, '다음')).status, 'completed');
  w.fake.finish('하나', '늦은 답'); await still(); await w.restart(); await still();
  assert.equal((await s.get(id)).status, 'abandoned'); assert.ok(!JSON.stringify((await w.web('GET', `/v1/conversations/${conv}/messages`)).body).includes('늦은 답'));
  assert.equal(s.cancels(), 0); assert.deepEqual(await s.post(id, 'stop-waiting'), [409, 'not_offered']); assert.deepEqual(await s.post(id, 'review'), [409, 'not_reviewable']);
  assert.ok(!(await w.web('GET', '/v1/tasks?filter=active')).body.tasks.some((x) => x.requestId === id));
});

test('취소를 거절한 비서와 결과 불명도 그만둘 수 있고, 취소가 되면 전처럼 중지됨이다', async (t) => {
  const s = await setup(t, { grade: null }); const { w, conv } = s;
  const ok = await s.slow('하나'); assert.deepEqual(await s.post(ok, 'stop-waiting'), [409, 'not_offered']); // 아직 멈출 수 있음
  assert.deepEqual(await s.post(ok, 'stop'), [202, 'stopping']); await w.status(ok, 'cancelled');
  w.fake.refuseCancel = true; const no = await s.slow('둘'); assert.deepEqual(await s.post(no, 'stop'), [202, 'stopping']);
  await until(async () => (await s.get(no)).canStopWaiting); assert.equal((await s.get(no)).status, 'running'); assert.deepEqual(await s.post(no, 'stop'), [409, 'stop_waiting_offered']);
  assert.deepEqual(await s.post(no, 'stop-waiting'), [200, 'abandoned']);
  const lost = (await w.ask(conv, '모름')); assert.equal(lost.status, 'unknown'); assert.deepEqual(await s.post(lost.requestId, 'stop'), [409, 'stop_waiting_offered']);
  assert.deepEqual(await s.post(lost.requestId, 'stop-waiting'), [200, 'abandoned']); assert.equal((await w.ask(conv, '다음')).status, 'completed');
});

test('답이 먼저면 그만둘 수 없고, 그만두기가 먼저면 다시 닿아도 되살아나지 않는다', async (t) => {
  const s = await setup(t); const { w, conv } = s;
  const done = await w.ask(conv, '하나'); assert.deepEqual(await s.post(done.requestId, 'stop-waiting'), [409, 'not_offered']); assert.equal((await s.get(done.requestId)).answer, 'Dots#1: 하나');
  const id = await s.slow('둘'); w.fake.down = true; await w.status(id, 'unknown'); assert.deepEqual(await s.post(id, 'stop-waiting'), [200, 'abandoned']);
  w.fake.finish('둘', '늦은 답'); w.fake.down = false; await still(400); assert.equal((await s.get(id)).status, 'abandoned');
  // 보내는 중(응답을 기다리는 동안)에 그만둔 것도
  let open; w.fake.gate = (name) => (name === 'SendMessage' ? new Promise((r) => { open = r; }) : null);
  const mid = await w.send(conv, '셋'); await until(() => open); assert.deepEqual(await s.post(mid, 'stop-waiting'), [200, 'abandoned']);
  w.fake.gate = null; open(); await still(); assert.equal((await s.get(mid)).status, 'abandoned');
});

test('6일이 지나면 닫고 방에 한 번 알린다. 그 전에는 닫지 않으며, 열쇠가 없어도 닫힌다', async (t) => {
  const s = await setup(t); const { w } = s; const b = w.bot(); await b.say(1, '/sessions'); await w.room('dots', DM);
  const ask = async (question) => { const r = await w.call('msg', 'POST', `/v1/conversations/${s.conv}/requests`, { question }, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(DM), 'x-ieon-sender': '1', 'idempotency-key': `k-${randomUUID()}` }); assert.equal(r.status, 202, JSON.stringify(r)); return r.body.requestId; };
  const told = () => b.out.filter((x) => /답을 확인하지 못했/.test(x.text)).length;
  const id = await ask('느리게 하나'); await w.status(id, 'running');
  s.age(id, 143 * HOUR); await still(); assert.equal((await s.get(id)).status, 'running');
  s.age(id, 144 * HOUR + 1000); const v = await w.status(id, 'abandoned'); assert.equal(v.errorCode, 'assistant_wait_expired');
  await still(150); await b.bridge.deliverAssistants(); assert.equal(told(), 1);
  await w.restart(); await still(150); await b.bridge.deliverAssistants(); assert.equal(told(), 1);
  // 메신저가 기다리고 있을 때도 한 번
  const waiting = b.say(1, '느리게 둘'); const two = await until(async () => (await w.web('GET', '/v1/tasks?filter=active')).body.tasks.find((x) => x.status === 'running' && /둘/.test(x.preview)));
  s.age(two.requestId, 145 * HOUR); await waiting; await still(150); await b.bridge.deliverAssistants(); assert.equal(told(), 2);
  // 열쇠가 끊긴 계정
  const three = await ask('느리게 셋'); await w.status(three, 'running'); w.fake.tokens.clear(); await w.status(three, 'unknown'); s.age(three, 145 * HOUR); await w.status(three, 'abandoned');
});

test('비서가 아닌 대화와 남의 의뢰에는 없는 길이다', async (t) => {
  const s = await setup(t, { members: ['u_mem'] }); const { w } = s; const id = await s.slow('하나');
  const S = w.app.store; const r = S.submit({ userId: 'u_sinsan', appId: 'app_web' }, 'c_codex', `k-${randomUUID()}`, { question: '코덱스' });
  assert.ok(r.requestId, JSON.stringify(r)); assert.deepEqual(await s.post(r.requestId, 'stop-waiting'), [404, 'not_found']);
  assert.deepEqual(await s.post(id, 'stop-waiting', w.as('u_mem')), [404, 'not_found']); assert.deepEqual(await s.post('no-such', 'stop-waiting'), [404, 'not_found']);
  assert.equal((await s.get(id)).status, 'running');
});

test('메신저: 멈추기에 묻고, /그만두기는 그 방의 마지막 의뢰만 닫는다. 메신저를 다시 켠 뒤에도 된다', async (t) => {
  const s = await setup(t); const { w } = s; let b = w.bot(); await b.say(1, '/sessions'); await w.room('dots', DM);
  assert.match((await b.say(1, '/그만두기')).join(), /없음/);
  const p = b.say(1, '느리게 하나'); await until(() => w.fake.executed.some((e) => /하나/.test(e.text)));
  assert.match((await b.say(1, '/stop')).join(), /그만둘까요\? \/그만두기/); assert.match((await b.say(1, '/그만두기')).join(), /기다리지 않/); await p;
  assert.equal(b.out.filter((x) => /기다리지 않/.test(x.text)).length, 1); // 기다리던 글이 또 알리지 않는다
  assert.equal((await b.say(1, '둘')).at(-1), 'Dots#2: 둘'); assert.match((await b.say(1, '/giveup')).join(), /이미 끝남/);
  b.say(1, '느리게 셋').catch(() => {}); await until(() => w.fake.executed.some((e) => /셋/.test(e.text)));
  b = w.bot(); assert.match((await b.say(1, '/stop')).join(), /그만둘까요/); assert.match((await b.say(1, '/giveup')).join(), /기다리지 않/); assert.equal(s.cancels(), 0);
});

test('메신저: 비서가 취소를 거절하면 기다리던 방에서 한 번 묻는다', async (t) => {
  const s = await setup(t, { grade: null }); const { w } = s; const b = w.bot(); await b.say(1, '/sessions'); await w.room('dots', DM); w.fake.refuseCancel = true;
  const p = b.say(1, '느리게 하나'); await until(() => w.fake.executed.some((e) => /하나/.test(e.text))); await b.say(1, '/stop');
  await until(() => b.out.some((x) => /그만둘까요/.test(x.text))); await still(); assert.equal(b.out.filter((x) => /그만둘까요/.test(x.text)).length, 1);
  w.fake.finish('하나', '끝'); assert.equal((await p).at(-1), '끝');
});
