// F52: 메신저에서는 연결 주인만 비서를 쓴다. 메신저 화면을 거치지 않고 서버 API로 직접 확인한다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100'; const KEY = 'itm_test.caller-1';
async function setup(t, opts = {}) {
  const w = await world(t, { start: () => startFakeA2a(), members: ['u_mem'], ...opts });
  await w.adopt(KEY); const primary = await w.connect('dots');
  const S = w.app.store;
  const see = (roomKey, userId = 'u_sinsan') => { const [platform, botId, chat] = roomKey.split(':'); S.assistants.sawRoom({ roomKey, userId, platform, botId, kind: chat.startsWith('-') ? 'group' : 'dm', title: null, byOwner: true }); };
  const add = async (roomKey) => { see(roomKey); const r = await w.room('dots', roomKey); assert.equal(r.status, 200); return S.assistants.roomsOf((await w.assistant('dots')).link.linkId).find((x) => x.roomKey === roomKey).conversationId; };
  // 메신저가 보내는 요청 그대로: 봇·방·보낸 사람
  const from = (sender, room = DM) => (method, path, body) => w.call('msg', method, path, body, { 'x-ieon-bot': room.split(':').slice(0, 2).join(':'), 'x-ieon-room': encodeURIComponent(room), 'idempotency-key': `k-${randomUUID()}`, ...(sender ? { 'x-ieon-sender': sender } : {}) });
  const names = async (api) => (await api('GET', '/v1/conversations')).body.conversations.filter((c) => c.engine === 'itmaru_a2a').map((c) => c.conversationId);
  const ask = async (api, conv, question = '안녕') => { const r = await api('POST', `/v1/conversations/${conv}/requests`, { question }); return r.status === 202 ? until(async () => { const x = (await api('GET', `/v1/requests/${r.body.requestId}`)).body; return x.status === 'completed' && { ...x, requestId: r.body.requestId }; }) : r.status; };
  const owners = (platform, list) => S.setSetting('messenger_owners', { ...(S.getSetting('messenger_owners')?.value ?? {}), [platform]: list });
  const extra = (...extraUsers) => assert.equal(S.saveBot({ platform: 'telegram', botId: 'default', name: '봇', callNames: [], extraUsers, enabled: true }).http, 200);
  return { ...w, w, S, primary, see, add, from, names, ask, owners, extra, saved: () => S.getSetting('assistant.owners')?.value ?? {} };
}
const executed = (s) => s.w.fake.executed.filter((e) => !/표식/.test(e.text)).length;

test('주인 후보가 한 명이면 저절로 정하고, 그 뒤 후보가 늘어도 바뀌지 않는다', async (t) => {
  const s = await setup(t); await s.add(DM); s.owners('telegram', ['1']);
  assert.equal((await s.ask(s.from('1'), s.primary)).answer, 'Dots#1: 안녕'); assert.deepEqual(s.saved(), { telegram: '1' });
  s.owners('telegram', ['1', '2']); assert.deepEqual(await s.names(s.from('1')), [s.primary]); assert.deepEqual(await s.names(s.from('2')), []);
});

test('후보가 둘이거나 없으면 관리자가 고르기 전까지 관리자 본인도 404', async (t) => {
  const s = await setup(t); await s.add(DM); s.extra('5', '6');
  for (const list of [[], ['1', '2']]) { s.owners('telegram', list); for (const who of ['1', '2', '5']) { assert.deepEqual(await s.names(s.from(who)), []); assert.equal(await s.ask(s.from(who), s.primary), 404); } }
  assert.deepEqual(s.saved(), {}); assert.equal(executed(s), 0);
  const view = (await s.w.web('GET', '/v1/assistants')).body.owners.find((o) => o.platform === 'telegram');
  assert.deepEqual(view, { platform: 'telegram', senderId: null, choices: ['1', '2', '5', '6'].map((senderId) => ({ senderId, name: null })) });
  const pick = (senderId, who = s.w.web, platform = 'telegram') => who('PUT', '/v1/assistants/owner', { platform, senderId });
  assert.equal((await pick('1', s.w.as('u_mem'))).status, 403); assert.equal((await pick('1', s.from('1'))).status, 403);
  for (const [id, platform] of [['9', 'telegram'], ['', 'telegram'], ['1', 'nowhere']]) assert.equal((await pick(id, s.w.web, platform)).status, 400, id + platform);
  s.S.linkMessenger('telegram', '2', 'u_mem'); assert.equal((await pick('2')).status, 400); // 가입자의 계정
  assert.deepEqual(s.saved(), {}); assert.equal((await pick('5')).status, 200); // 봇이 허용한 사람 중에서 직접 고름
  assert.deepEqual(await s.names(s.from('5')), [s.primary]); assert.deepEqual(await s.names(s.from('1')), []);
  assert.equal((await pick('1')).status, 200); assert.equal((await s.ask(s.from('1'), s.primary)).answer, 'Dots#1: 안녕'); assert.deepEqual(await s.names(s.from('5')), []);
});

test('웹에서 정한 공통 허용 사용자가 후보이고, 그때는 봇에 더한 사람으로 짐작하지 않는다', async (t) => {
  const s = await setup(t); await s.add(DM); s.extra('2');
  s.S.setSetting('messenger.allowedUsers', { telegram: ['1'] }); assert.deepEqual(await s.names(s.from('2')), []); assert.deepEqual(await s.names(s.from('1')), [s.primary]);
});

test('봇에 더한 사람·다른 가입자·보낸 사람을 모르는 요청에는 비서가 없고 무엇을 해도 404, 비서에 닿지 않는다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1']); s.extra('2'); s.S.linkMessenger('telegram', '3', 'u_mem');
  await s.add(DM); const group = await s.add(GROUP);
  const mine = await s.ask(s.from('1', GROUP), group, '답'); const before = s.w.fake.calls.length; const count = executed(s);
  for (const who of ['2', '3', null]) for (const [room, conv] of [[DM, s.primary], [GROUP, group]]) {
    const api = s.from(who, room); assert.deepEqual(await s.names(api), [], `${who} ${room}`);
    for (const [method, path, body] of [['POST', `/v1/conversations/${conv}/requests`, { question: 'x' }], ['GET', `/v1/requests/${mine.requestId}`], ['POST', `/v1/requests/${mine.requestId}/stop`], ['POST', `/v1/requests/${mine.requestId}/review`, { executed: true }],
      ['GET', `/v1/tasks/${mine.requestId}`], ['GET', `/v1/conversations/${conv}/messages`], ['DELETE', `/v1/conversations/${conv}/messages`], ['GET', `/v1/conversations/${conv}/approvals`], ['GET', `/v1/conversations/${conv}/cards`], ['GET', '/v1/assistant-deliveries/last']])
      assert.equal((await api(method, path, body)).status, 404, `${who} ${method} ${path}`);
    assert.ok(!JSON.stringify((await api('GET', '/v1/tasks')).body).includes(mine.requestId));
  }
  assert.equal(s.w.fake.calls.length, before); assert.equal(executed(s), count);
  assert.equal((await s.from('1', GROUP)('GET', '/v1/assistant-deliveries/last')).body.requestId, mine.requestId);
});

test('주인은 1:1과 단체방에서 쓰고, 연결된 가입자는 자기 비서만 본다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1']); s.S.linkMessenger('telegram', '3', 'u_mem'); await s.add(DM); const group = await s.add(GROUP);
  assert.equal((await s.ask(s.from('1'), s.primary, '하나')).answer, 'Dots#1: 하나'); assert.equal((await s.ask(s.from('1', GROUP), group, '둘')).answer, 'Dots#1: 둘');
  s.w.fake.tokens.add('itm_test.caller-9'); await s.w.app.assistants.useKey('u_mem', 'itm_test.caller-9'); const web = s.w.as('u_mem');
  await web('POST', '/v1/assistants', { assistant: 'duet' }); const link = await until(async () => { const l = (await web('GET', '/v1/assistants')).body.assistants.find((a) => a.assistant === 'duet').link; return l.state === 'ready' && l; });
  s.see(GROUP, 'u_mem'); assert.equal((await web('PUT', `/v1/assistants/${link.linkId}/rooms`, { roomKey: GROUP, on: true })).status, 200);
  const [theirs, ...rest] = await s.names(s.from('3', GROUP)); assert.equal(rest.length, 0); assert.match((await s.ask(s.from('3', GROUP), theirs, '셋')).answer, /^듀엣 비서#1: 셋$/);
  assert.deepEqual(await s.names(s.from('1', GROUP)), [group]); assert.equal(await s.ask(s.from('1', GROUP), theirs), 404);
});

test('다른 메신저의 같은 번호는 주인이 아니다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1']); await s.add(DM); await s.add('discord:default:1');
  assert.deepEqual(await s.names(s.from('1')), [s.primary]); assert.deepEqual(await s.names(s.from('1', 'discord:default:1')), []);
  assert.equal(await s.ask(s.from('1', 'discord:default:1'), s.primary), 404);
});

test('보낸 사람이 없어도 늦은 답은 가져가지만 그 길로 의뢰를 만들 수 없다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1']); await s.add(DM); const done = await s.ask(s.from('1'), s.primary, '늦은 일'); const api = s.from(null);
  const [d] = (await api('GET', '/v1/assistant-deliveries?lease=0')).body.deliveries; assert.deepEqual([d.requestId, d.answer], [done.requestId, 'Dots#1: 늦은 일']);
  assert.equal((await api('POST', `/v1/assistant-deliveries/${d.requestId}`, { state: 'sending' })).status, 200); assert.equal((await api('POST', `/v1/assistant-deliveries/${d.requestId}`, { state: 'delivered' })).status, 200);
  assert.equal(await s.ask(api, s.primary), 404);
});

test('방을 비서에 더할 수 있는지는 메신저의 말이 아니라 서버가 정한 주인으로 판단한다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1']); const rooms = async () => (await s.w.web('GET', '/v1/assistants')).body.rooms.map((r) => r.roomKey);
  await s.from('2', GROUP)('POST', '/v1/assistant-rooms/seen', { kind: 'group', owner: true }); await s.from(null, GROUP)('POST', '/v1/assistant-rooms/seen', { kind: 'group', owner: true });
  assert.deepEqual(await rooms(), []); assert.equal((await s.w.room('dots', GROUP)).body.error, 'unknown_room');
  await s.from('1', GROUP)('POST', '/v1/assistant-rooms/seen', { kind: 'group', owner: false }); assert.deepEqual(await rooms(), [GROUP]);
});

test('고를 계정은 번호 대신 본 적 있는 이름으로 알린다', async (t) => {
  const s = await setup(t); s.owners('telegram', ['1', '2']); s.owners('discord', ['1', '2']);
  assert.equal((await s.from('1')('POST', '/v1/assistant-rooms/seen', { roomKey: 'telegram:default:1', kind: 'dm', title: '신산' })).status, 204);
  const of = async (p) => (await s.w.web('GET', '/v1/assistants')).body.owners.find((o) => o.platform === p)?.choices;
  assert.deepEqual(await of('telegram'), [{ senderId: '1', name: '신산' }, { senderId: '2', name: null }]);
  assert.equal(s.S.assistants.senderName('discord', '1'), null); // 다른 메신저의 같은 번호는 다른 사람
});
