// F52: 카드의 등급을 읽고, "주인이 아닌 사람의 의뢰"를 확인했다고 밝힌 비서만 단체방에서 다른 사람에게 연다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { gradeOf } from '../../src/pilot/itmaru-client.mjs';

const URI = 'https://itmaru.sinsan.kr/a2a/extensions/assistant-grade/v1';
const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100'; const OTHER = 'telegram:default:-200';
const others = (state) => ({ grade: 'delayed', expectedWaitSeconds: 90, measuredAt: '2026-12-20T00:00:00Z', reason: '공식 화면으로 답합니다', features: [{ id: 'others', name: '주인이 아닌 사람의 의뢰', state }, { id: 'multi-turn', name: '이어서 묻기', state: 'confirmed' }] });
async function setup(t, grade = others('confirmed'), { timing, before } = {}) {
  const w = await world(t, { start: () => startFakeA2a(), members: ['u_mem'], timing: { healthMs: 30, ...timing } });
  if (grade) w.fake.grades.dots = grade; before?.(w.fake);
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const S = w.app.store;
  S.setSetting('messenger_owners', { telegram: ['1'] }); assert.equal(S.saveBot({ platform: 'telegram', botId: 'default', name: '봇', callNames: [], extraUsers: ['2', '5'], enabled: true }).http, 200);
  const from = (sender, room = GROUP) => (method, path, body) => w.call('msg', method, path, body, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(room), 'idempotency-key': `k-${randomUUID()}`, 'x-ieon-sender': sender });
  for (const [room, kind] of [[DM, 'dm'], [GROUP, 'group'], [OTHER, 'group']]) { await from('1', room)('POST', '/v1/assistant-rooms/seen', { kind }); await w.room('dots', room); }
  const linkId = (await w.assistant('dots')).link.linkId; const convOf = (room) => S.assistants.roomsOf(linkId).find((r) => r.roomKey === room).conversationId;
  const guest = async (senderId, on = true, roomKey = GROUP, who = w.web) => { const r = await who('PUT', `/v1/assistants/${linkId}/guests`, { roomKey, senderId, on }); return r.status === 200 ? 200 : `${r.status} ${r.body.error}`; };
  const names = async (api) => (await api('GET', '/v1/conversations')).body.conversations.map((c) => c.conversationId);
  const send = (api, room = GROUP, question = '안녕', more = {}) => api('POST', `/v1/conversations/${convOf(room)}/requests`, { question, ...more });
  const ask = async (api, room, question) => { const r = await send(api, room, question); return r.status === 202 ? until(async () => { const x = (await api('GET', `/v1/requests/${r.body.requestId}`)).body; return x.status === 'completed' && { ...x, requestId: r.body.requestId }; }) : r.status; };
  return { w, S, from, linkId, convOf, guest, names, send, ask, executed: () => w.fake.executed.filter((e) => !/표식/.test(e.text)).length };
}

test('카드의 등급 확장을 읽고, 모르는 값과 형식이 틀린 값은 버린다', () => {
  const card = (params) => ({ capabilities: { extensions: [{ uri: 'https://example.com/x', params: {} }, { uri: URI, params }] } });
  assert.deepEqual(gradeOf(card(others('confirmed'))), { ...others('confirmed'), features: others('confirmed').features.map((f) => ({ ...f, reason: null })) });
  const bad = gradeOf(card({ grade: 'fast', expectedWaitSeconds: -1, measuredAt: 'x', reason: 3, features: [{ id: 'A B', name: '가', state: 'confirmed' }, { id: 'others', name: '나', state: 'maybe' }, { name: 3 }, null] }));
  assert.deepEqual(bad, { grade: null, expectedWaitSeconds: null, measuredAt: null, reason: null, features: [{ id: null, name: '가', state: 'confirmed', reason: null }, { id: 'others', name: '나', state: 'unverified', reason: null }] });
  // 같은 id가 둘이면 어느 쪽도 믿지 않는다
  assert.ok(gradeOf(card({ grade: 'delayed', features: [{ id: 'others', name: '가', state: 'confirmed' }, { id: 'others', name: '나', state: 'unsupported' }] })).features.every((f) => f.id === null));
  for (const x of [{}, { capabilities: null }, { capabilities: { extensions: 'x' } }, card(null), card('x'), card({})]) assert.equal(gradeOf(x), null);
});

test('등급·예상 시간·기능표가 목록에 나오고, 읽히지 않는 카드가 있어도 다른 비서가 나온다', async (t) => {
  const s = await setup(t, { ...others('unsupported'), features: [{ id: 'multi-turn', name: '이어서 묻기', state: 'unsupported' }] }, { before: (f) => { f.brokenCards.add('duet'); f.grades.travel = 'x'; } });
  const list = (await s.w.web('GET', '/v1/assistants')).body.assistants; const by = (name) => list.find((a) => a.name === name);
  assert.deepEqual([by('Dots').grade.grade, by('Dots').grade.expectedWaitSeconds, by('Dots').grade.features[0].state, by('Dots').checkRequests], ['delayed', 90, 'unsupported', 1]);
  for (const a of [list.find((x) => x.assistant === 'duet'), by('여행 도우미')]) assert.deepEqual([a.status, a.grade, a.checkRequests], ['available', null, 2]);
});

test('확인된 비서: 허용한 단체방에서만 의뢰하고 자기 답만 받는다. 봇의 다른 대화는 새로 열리지 않는다', async (t) => {
  const s = await setup(t); const g = s.from('2'); const before = await s.names(g);
  assert.equal(await s.ask(g, GROUP), 404); assert.equal(await s.guest('2'), 200);
  assert.deepEqual((await s.names(g)).sort(), [...before, s.convOf(GROUP)].sort());
  const mine = await s.ask(g, GROUP, '하나'); assert.equal(mine.answer, 'Dots#1: 하나');
  for (const room of [DM, OTHER]) { const api = s.from('2', room); assert.equal(await s.ask(api, room), 404); assert.deepEqual(await s.names(api), before); }
  assert.equal(await s.ask(s.from('5'), GROUP), 404); assert.equal(await s.ask(s.from('2', OTHER), GROUP), 404);
  // 남의 의뢰와 의뢰 말고 다른 일
  const owners = await s.ask(s.from('1'), GROUP, '주인 것'); assert.equal((await g('GET', `/v1/requests/${owners.requestId}`)).status, 404);
  assert.equal(await s.guest('5'), 200); assert.equal((await s.from('5')('GET', `/v1/requests/${mine.requestId}`)).status, 404);
  const conv = s.convOf(GROUP);
  for (const [method, path, body] of [['POST', `/v1/requests/${mine.requestId}/stop`], ['POST', `/v1/requests/${mine.requestId}/review`, { executed: true }], ['GET', `/v1/tasks/${mine.requestId}`], ['GET', `/v1/conversations/${conv}/messages`],
    ['DELETE', `/v1/conversations/${conv}/messages`], ['GET', `/v1/conversations/${conv}/cards`], ['GET', `/v1/conversations/${conv}/approvals`]]) assert.equal((await g(method, path, body)).status, 404, path);
  assert.ok(!JSON.stringify((await g('GET', '/v1/tasks')).body).includes(conv));
  assert.equal((await s.send(g, GROUP, '같이', { with: [s.convOf(DM)] })).status, 404);
  assert.ok((await s.w.web('GET', `/v1/requests/${mine.requestId}`)).body.answer); // 주인은 자기 비서의 일을 모두 본다
});

test('회수·방에서 빼기·봇의 허용 취소는 바로 막고, 방을 다시 더해도 되살아나지 않는다', async (t) => {
  const s = await setup(t); const g = s.from('2'); await s.guest('2'); await s.ask(g, GROUP); let n = s.executed();
  assert.equal(await s.guest('2', false), 200); assert.equal(await s.ask(g, GROUP), 404);
  await s.guest('2'); await s.w.room('dots', GROUP, false); await s.w.room('dots', GROUP); assert.equal(await s.ask(g, GROUP), 404);
  await s.guest('2'); s.S.saveBot({ ...s.S.bot('telegram', 'default'), extraUsers: ['5'] }); assert.equal(await s.ask(g, GROUP), 404);
  assert.equal(s.executed(), n);
});

test('켤 수 있는 것은 주인이 웹에서, 봇이 허용한 사람에게, 확인된 비서의 따로 쓰는 단체방에서만', async (t) => {
  const s = await setup(t); assert.equal(await s.guest('9'), '400 guest_not_allowed'); assert.equal(await s.guest('1'), '400 guest_not_allowed'); // 주인 자신
  assert.equal(await s.guest('2', true, DM), '409 guest_group_only'); assert.equal(await s.guest('2', true, 'telegram:default:-9'), '404 unknown_room');
  assert.equal(await s.guest('2', true, GROUP, s.w.as('u_mem')), '404 not_found'); assert.equal(await s.guest('2', true, GROUP, s.from('1')), '403 admin_only');
  // 주인의 1:1과 한 대화로 쓰는 방에는 열지 않는다
  await s.guest('2'); await s.w.web('PUT', `/v1/assistants/${s.linkId}`, { groupContext: 'shared' }); assert.equal(await s.ask(s.from('2'), GROUP), 404); assert.equal(await s.guest('5'), '409 guest_group_only');
  const people = (await s.w.assistant('dots')).link.rooms.find((r) => r.roomKey === GROUP); assert.deepEqual(people.guests.map((p) => p.senderId), ['2']);
});

test('확인되지 않은 비서는 켤 수 없고, 켠 뒤 카드가 바뀌면 막힌다. 끄기는 언제나 된다', async (t) => {
  for (const grade of [others('unsupported'), others('unverified'), { grade: 'delayed' }, null]) { const s = await setup(t, grade); assert.equal(await s.guest('2'), '409 assistant_others_unsupported'); assert.equal(await s.ask(s.from('2'), GROUP), 404); }
  const s = await setup(t); await s.guest('2'); await s.ask(s.from('2'), GROUP); s.w.fake.grades.dots = others('unsupported'); const n = s.executed();
  await until(async () => (await s.w.assistant('dots')).grade.features[0].state === 'unsupported'); assert.equal(await s.ask(s.from('2'), GROUP), 404); assert.equal(s.executed(), n);
  assert.equal(await s.guest('2', false), 200);
});

test('카드가 읽히지 않으면 이미 허용한 사람도 막고, 다시 읽히면 이어서 쓴다. 주인은 그대로 쓴다', async (t) => {
  const s = await setup(t); await s.guest('2'); await s.ask(s.from('2'), GROUP); s.w.fake.brokenCards.add('dots'); await until(async () => (await s.send(s.from('2'), GROUP)).status === 404);
  assert.equal((await s.ask(s.from('1'), GROUP, '주인')).status, 'completed'); s.w.fake.brokenCards.delete('dots');
  await until(async () => (await s.names(s.from('2'))).includes(s.convOf(GROUP))); assert.equal((await s.ask(s.from('2'), GROUP, '다시')).status, 'completed');
});

test('주인에게 되물은 일에 다른 사람의 글이 답으로 들어가지 않는다', async (t) => {
  const s = await setup(t); await s.guest('2'); await s.ask(s.from('1'), GROUP, '되물음'); const n = s.w.fake.tasks.size;
  assert.equal((await s.ask(s.from('2'), GROUP, '끼어들기')).answer, 'Dots#2: 끼어들기'); assert.equal(s.w.fake.tasks.size, n + 1);
  assert.equal((await s.ask(s.from('1'), GROUP, '세 시')).answer, 'Dots#3: 세 시'); assert.equal(s.w.fake.tasks.size, n + 1); // 주인의 답은 주인의 일로
});

test('실제 메신저에서도 허용한 사람은 부르고 답을 받으며, 남의 일은 멈추거나 다시 받지 못한다', async (t) => {
  const s = await setup(t); await s.guest('2'); const b = s.w.bot('telegram', { owners: ['1'], allowed: ['1', '2', '5'] }); const say = (text, userId) => b.say(-100, text, { isGroup: true, userId });
  assert.equal((await say('도츠, 하나', '2')).at(-1), 'Dots#1: 하나'); assert.equal((await say('도츠, 둘', '1')).at(-1), 'Dots#2: 둘'); assert.deepEqual(await say('도츠, 셋', '5'), []);
  assert.doesNotMatch((await say('/last', '2')).join(), /Dots#/);
  const p = say('도츠 느리게 해', '1'); await until(() => s.executed() === 3); await say('/stop', '2'); assert.ok(!s.w.fake.calls.includes('CancelTask')); s.w.fake.finish('느리게', '끝'); await p;
});

test('고를 사람은 메신저에서 쓰는 이름과 함께 보인다(허용은 번호로만)', async (t) => {
  const s = await setup(t); const b = s.w.bot('telegram', { allowed: ['1', '2', '5'] });
  await b.say(-100, '안녕', { isGroup: true, userId: '2', userName: '민\n수' + '가'.repeat(80) }); await b.say(-100, '안녕', { isGroup: true, userId: '5' });
  await b.say(-200, '안녕', { isGroup: true, userId: '5', userName: 'a' + '😀'.repeat(60) }); assert.equal((await s.w.assistant('dots')).link.rooms.find((r) => r.roomKey === OTHER).people.length, 1); // 긴 이모지 이름도 받는다
  const room = async () => (await s.w.assistant('dots')).link.rooms.find((r) => r.roomKey === GROUP); const name = '민 수' + '가'.repeat(57);
  assert.deepEqual((await room()).people.sort((x, y) => x.senderId - y.senderId), [{ senderId: '2', name }, { senderId: '5', name: null }]);
  assert.equal(await s.guest('2'), 200); assert.deepEqual((await room()).guests, [{ senderId: '2', name }]);
});
