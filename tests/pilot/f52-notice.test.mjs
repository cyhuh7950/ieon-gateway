// F52: 비서 앱의 승인을 기다리는 동안 한 번 알리고 계속 지켜본다. 실패한 이유와 예상 시간을 보인다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100'; const KEY = 'itm_test.caller-1';
const NOTICE = /비서 앱에서 승인해 주세요/;
const still = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const count = (b, re) => b.out.filter((x) => re.test(x.text)).length;
async function setup(t, { grade = null, timing } = {}) {
  const w = await world(t, { start: () => startFakeA2a(), timing });
  if (grade) w.fake.grades.dots = grade;
  await w.adopt(KEY); await w.connect('dots');
  const conv = (await w.assistant('dots')).link.conversationId;
  const get = async (id) => (await w.web('GET', `/v1/requests/${id}`)).body;
  const room = async (key = DM) => { const b = w.bot(); if (key === DM) await b.say(1, '/sessions'); else await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', key); if (key === DM) await b.say(1, '/sessions'); return b; };
  // 메신저가 의뢰만 내고 꺼진 것처럼
  const post = async (question) => { const r = await w.call('msg', 'POST', `/v1/conversations/${conv}/requests`, { question }, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(DM), 'x-ieon-sender': '1', 'idempotency-key': `k-${randomUUID()}` }); return r.body.requestId; };
  const waiting = (id) => until(async () => { const r = await get(id); return r.waiting === 'approval' && r; });
  return { w, conv, get, room, post, waiting };
}

test('승인 대기는 끝이 아니다: 안내 한 번, 승인하면 답 한 번', async (t) => {
  const s = await setup(t); const { w } = s; const b = await s.room();
  const p = b.say(1, '로그인필요 하나'); await until(() => count(b, NOTICE)); await still();
  const id = (await w.web('GET', '/v1/tasks?filter=active')).body.tasks[0]; assert.deepEqual([id.status, id.waiting], ['running', 'approval']);
  assert.match((await b.say(1, '/last')).join(), /승인 대기/);
  w.fake.move('하나', 'WORKING'); await until(async () => (await s.get(id.requestId)).waiting === null); // 승인한 뒤에는 표시가 사라진다
  w.fake.finish('하나', '끝'); assert.equal((await p).at(-1), '끝'); assert.equal(count(b, NOTICE), 2); assert.equal(count(b, /^끝$/), 1); // 안내 1 + /last의 답 1
});

test('메신저와 서버를 중간에 껐다 켜도 안내와 답은 한 번씩이다', async (t) => {
  const s = await setup(t); const { w } = s; await s.room(); const store = { rooms: {}, routes: { [DM]: { chatId: '1' } }, save() {} };
  const id = await s.post('로그인필요 하나'); await s.waiting(id); await still(150);
  let b = w.bot('telegram', { roomStore: store }); await b.bridge.deliverAssistants(); assert.equal(count(b, NOTICE), 1);
  await b.bridge.deliverAssistants(); b = w.bot('telegram', { roomStore: store }); await w.restart(); await s.waiting(id); await still(150); await b.bridge.deliverAssistants(); assert.equal(count(b, NOTICE), 0);
  w.fake.move('하나', 'COMPLETED', '끝'); await w.status(id, 'completed'); await still(150); await b.bridge.deliverAssistants(); await b.bridge.deliverAssistants(); assert.deepEqual(b.out.map((x) => x.text), ['[Dots] 끝']);
  // 알리기 전에 끝난 일은 안내하지 않는다
  const two = await s.post('로그인필요 둘'); await s.waiting(two); w.fake.move('둘', 'COMPLETED', '끝둘'); await w.status(two, 'completed'); await still(150); await b.bridge.deliverAssistants();
  assert.deepEqual(b.out.map((x) => x.text), ['[Dots] 끝', '[Dots] 끝둘']);
});

test('안내를 보내던 중 끊기면 다시 보내지 않고, 잠깐의 실패는 다시 보낸다', async (t) => {
  const s = await setup(t); const { w } = s; await s.room(); const store = { rooms: {}, routes: { [DM]: { chatId: '1' } }, save() {} }; const id = await s.post('로그인필요 하나'); await s.waiting(id); await still(150);
  const b = w.bot('telegram', { roomStore: store }); b.fails.push(new Error('잠깐')); await b.bridge.deliverAssistants(); assert.equal(count(b, NOTICE), 0); await still(150); await b.bridge.deliverAssistants(); assert.equal(count(b, NOTICE), 1);
  const db = new DatabaseSync(join(w.dir, 'pilot.db')); db.prepare("UPDATE assistant_deliveries SET notice_state = 'sending', notice_at = 0 WHERE request_id = ?").run(id); db.close();
  await b.bridge.deliverAssistants(); assert.equal(count(b, NOTICE), 1);
});

test('승인 대기 뒤 실패·그만두기도 상태 하나로 끝나고, 오래되면 조회가 드물어진다', async (t) => {
  const s = await setup(t, { grade: { grade: 'delayed', features: [{ id: 'cancel', name: '취소', state: 'unsupported' }] }, timing: { slowPollMs: 700 } }); const { w } = s;
  const a = await w.send(s.conv, '로그인필요 하나'); await s.waiting(a); w.fake.move('하나', 'FAILED'); assert.deepEqual([(await w.status(a, 'failed')).waiting], [null]);
  const c = await w.send(s.conv, '로그인필요 둘'); await s.waiting(c); assert.equal((await w.web('POST', `/v1/requests/${c}/stop-waiting`, {})).status, 200); assert.deepEqual([(await s.get(c)).status, (await s.get(c)).waiting], ['abandoned', null]);
  const d = await w.send(s.conv, '느리게 셋'); await w.status(d, 'running'); const polls = () => w.fake.calls.filter((x) => x === 'GetTask').length;
  let n = polls(); await still(500); assert.ok(polls() - n >= 3, `빠른 조회 ${polls() - n}`);
  const db = new DatabaseSync(join(w.dir, 'pilot.db')); db.prepare('UPDATE assistant_tasks SET sent_at = ? WHERE request_id = ?').run(new Date(Date.now() - 11 * 60_000).toISOString(), d); db.close();
  await w.restart(); await w.status(d, 'running'); await still(100); n = polls(); await still(600); assert.ok(polls() - n <= 1, `느린 조회 ${polls() - n}`); // 다시 켜도 처음 보낸 시각부터
});

test('함께 부른 비서의 승인을 오래 기다리다 다시 켜도 이어 간다. 받았는지 모르는 의뢰는 다시 보내지 않는다', async (t) => {
  for (const known of [true, false]) {
    const s = await setup(t); const { w } = s; await w.connect('duet'); const b = await s.room(GROUP); await w.room('duet', GROUP); w.fake.hold = (agent) => agent === 'duet';
    const p = b.say(-100, '도츠 듀엣, 표 만들어', { isGroup: true }); p.catch(() => {}); const id = await until(async () => { const x = (await w.web('GET', '/v1/tasks?filter=active')).body.tasks[0]; return x?.waiting === 'approval' && x.requestId; });
    const asked = () => w.fake.calls.filter((c) => c === 'SendMessage').length; const db = new DatabaseSync(join(w.dir, 'pilot.db')); const row = db.prepare('SELECT sent, steps FROM assistant_tasks WHERE request_id = ?').get(id);
    const steps = JSON.parse(row.steps); if (!known) steps[0].remoteId = null; const n = asked();
    await w.restart(() => { db.prepare('UPDATE assistant_tasks SET sent = ?, steps = ? WHERE request_id = ?').run(JSON.stringify({ ...JSON.parse(row.sent), at: Date.now() - 6 * 60_000 }), JSON.stringify(steps), id); db.close(); });
    if (known) { await s.waiting(id); w.fake.hold = null; w.fake.move('표 만들어', 'COMPLETED', '듀엣 의견'); }
    w.fake.hold = null; await w.status(id, 'completed'); assert.equal(asked(), n + 1, '맡은 비서에게 한 번'); // 함께 부른 비서에게는 다시 보내지 않음
    assert.match(w.fake.executed.filter((e) => e.assistant === 'dots').at(-1).text, known ? /듀엣 의견/ : /모름/);
  }
});

test('함께 부른 비서의 승인 대기도 기다리고, 어느 비서인지 알린다', async (t) => {
  const s = await setup(t); const { w } = s; await w.connect('duet'); const b = await s.room(GROUP); await w.room('duet', GROUP);
  const work = /로그인필요/; w.fake.hold = (agent, text) => agent === 'duet' && work.test(text);
  const p = b.say(-100, '도츠 듀엣, 로그인필요', { isGroup: true }); const got = await until(() => b.out.find((x) => NOTICE.test(x.text))); assert.match(got.text, /Duet/);
  w.fake.move('로그인필요', 'COMPLETED', '듀엣 의견'); await until(() => w.fake.executed.some((e) => e.assistant === 'dots' && /듀엣 의견/.test(e.text)));
  w.fake.move('듀엣 의견', 'COMPLETED', '마무리'); assert.match((await p).at(-1), /마무리/); assert.equal(count(b, NOTICE), 1);
});

test('연결 확인도 승인을 기다리며 그렇게 보인다', async (t) => {
  const w = await world(t, { start: () => startFakeA2a() }); w.fake.hold = (_, text) => /표식/.test(text); await w.adopt(KEY); await w.web('POST', '/v1/assistants', { assistant: 'dots' });
  await until(async () => (await w.assistant('dots')).link.waiting === 'approval'); assert.equal((await w.assistant('dots')).link.state, 'checking');
  w.fake.hold = null; const nonce = /IEON-\w+/.exec(w.fake.executed[0].text)[0]; w.fake.move('표식', 'COMPLETED', nonce); await w.ready('dots'); assert.equal((await w.assistant('dots')).link.waiting, null);
});

test('실패 이유: 500자까지, 줄바꿈 말고 제어 문자 없이. 이유가 없으면 전 문구', async (t) => {
  const s = await setup(t); const { w } = s; const b = await s.room();
  assert.equal((await b.say(1, '실패')).at(-1), '[Dots] 비서가 일을 끝내지 못했어요.');
  w.fake.reasons.FAILED = '구독이 끝났습니다.\r\n설정\u0007에서\u001b[31m 갱신\u202e하세요.'; const r = await w.ask(s.conv, '실패'); assert.equal(r.errorCode, 'assistant_failed'); assert.equal(r.reason, '구독이 끝났습니다.\n설정에서[31m 갱신하세요.');
  assert.match((await b.say(1, '실패')).at(-1), /비서가 알린 이유: 구독이 끝났습니다/); assert.match((await b.say(1, '/last')).join(), /비서가 알린 이유/);
  w.fake.reasons.FAILED = '가'.repeat(501); assert.equal((await w.ask(s.conv, '실패')).reason, '가'.repeat(500));
  assert.equal((await w.web('GET', `/v1/tasks/${r.requestId}`)).body.reason, r.reason); assert.equal((await w.ask(s.conv, '안녕')).reason, null);
  // 늦게 알리는 실패에도
  const id = await s.post('실패'); await w.status(id, 'failed'); await still(150); const n = b.out.length; await b.bridge.deliverAssistants(); assert.match(b.out[n].text, /비서가 알린 이유/);
});

test('이어 묻기를 미지원으로 밝힌 비서는 연결 확인을 한 번만 한다', async (t) => {
  const f = (state) => ({ grade: 'delayed', features: [{ id: 'multi-turn', name: '이어서 묻기', state }] });
  for (const [grade, n, cap] of [[f('unsupported'), 1, 'unsupported'], [f('unverified'), 2, 'verified'], [null, 2, 'verified']]) { const { w } = await setup(t, { grade }); assert.equal(w.fake.executed.length, n); assert.equal((await w.assistant('dots')).capabilities.multiTurn, cap); }
});

test('접수 안내에 예상 시간을 넣고, 넘겨도 실패로 바꾸지 않는다', async (t) => {
  const s = await setup(t, { grade: { grade: 'delayed', expectedWaitSeconds: 1 } }); const { w } = s; const b = await s.room();
  assert.equal((await b.say(1, '안녕'))[0], 'Dots에 맡겼습니다. 보통 1초 안에 답합니다.');
  const slow = await w.send(s.conv, '느리게 하나'); await still(1200); assert.equal((await s.get(slow)).status, 'running'); w.fake.finish('하나', '끝'); await w.status(slow, 'completed');
  for (const [sec, text] of [[90, '90초'], [600, '10분'], [7200, '2시간']]) { w.app.store.assistants.saveLink((await w.assistant('dots')).link.linkId, { grade: { grade: 'delayed', expectedWaitSeconds: sec, features: [] } }); assert.equal((await b.say(1, '안녕'))[0], `Dots에 맡겼습니다. 보통 ${text} 안에 답합니다.`); }
  const plain = await setup(t); const b2 = await plain.room(); assert.equal((await b2.say(1, '안녕'))[0], '[Dots] 접수됨 — 답을 기다리는 중');
});

test('열쇠가 끊긴 계정에는 관리자에게 알리라고 한다', async (t) => {
  const s = await setup(t); const { w } = s; const b = await s.room(); w.fake.tokens.clear(); const id = await w.send(s.conv, '하나'); await until(async () => (await w.web('GET', '/v1/assistants')).body.account.state === 'revoked');
  assert.equal((await w.web('GET', '/v1/assistants')).body.account.error, 'itmaru_key_revoked'); await until(async () => !['queued', 'dispatching', 'running'].includes((await s.get(id)).status));
  assert.match((await b.say(1, '둘')).join(), /잇마루 연결이 끊겼습니다\. 관리자에게 알려 주세요\./);
});
