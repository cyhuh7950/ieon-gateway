// F52: 주인이 아닌 사람이 비서를 부르거나 비서에 묶인 방에서 말하면 봇은 아무 말도 하지 않는다(실제 서버와 실제 메신저 브리지). 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100';
async function setup(t) {
  const w = await world(t, { start: () => startFakeA2a() }); await w.adopt('itm_test.caller-1'); await w.connect('dots');
  const calls = []; let broken = null;
  const b = w.bot('telegram', { owners: ['1'], allowed: ['1', '2'], intercept: (path) => { calls.push(path); return broken?.test(path) ? { status: 500, body: { error: 'internal' } } : null; } });
  const say = (text, userId, o = {}) => b.say(-100, text, { isGroup: true, userId, ...o });
  await say('안녕', '1'); assert.equal((await w.room('dots', GROUP)).status, 200);
  const group = w.app.store.assistants.roomsOf((await w.assistant('dots')).link.linkId)[0].conversationId;
  const asked = () => w.app.store.tasks({ userId: 'u_sinsan', appId: 'app_web' }, { filter: 'all' }).length;
  return { w, b, say, group, calls, asked, fail: (re) => { broken = re; }, executed: () => w.fake.executed.filter((e) => !/표식/.test(e.text)).length };
}
const snapshot = (s) => JSON.stringify([s.b.roomStore.rooms, s.b.roomStore.routes, s.b.out.length, s.asked(), s.executed()]);

test('비서를 부르면 봇만 불러 말해도, 방의 다른 대화로도 넘어가지 않고 답도 없다', async (t) => {
  const s = await setup(t); s.b.roomStore.rooms[GROUP] = 'c_codex'; const before = snapshot(s);
  for (const text of ['도츠, 일정 알려 줘', '도츠야 뭐 해', '@Dots 안녕', '도츠']) for (const called of [false, true]) assert.deepEqual(await s.say(text, '2', { called }), [], text);
  assert.equal(snapshot(s), before);
  assert.equal((await s.say('도츠, 내 차례', '1')).at(-1), 'Dots#1: 내 차례'); // 바로 뒤 주인은 그대로
});

test('비서에 묶인 방에서는 글도 명령도 버린다. /whoami만 답한다', async (t) => {
  const s = await setup(t); s.b.roomStore.rooms[GROUP] = s.group; await s.say('도츠, 하나', '1'); const before = snapshot(s);
  for (const text of ['아무 말', '/status', '/stop', '/last', '/use 1', '/sessions', '/help', '/허용 1']) assert.deepEqual(await s.say(text, '2', { called: true }), [], text);
  assert.equal(snapshot(s), before);
  assert.match((await s.say('/whoami', '2'))[0], /2/); assert.equal((await s.say('둘', '1')).at(-1), 'Dots#2: 둘');
});

test('묶이지 않은 방에서도 끼어들지 않고, 주인의 비서 의뢰를 /last·/stop으로 건드리지 못한다', async (t) => {
  const s = await setup(t); await s.say('도츠, 하나', '1'); const before = snapshot(s);
  for (const text of ['우리끼리 하는 말', '/last', '/stop']) assert.deepEqual(await s.say(text, '2'), [], text);
  assert.equal(snapshot(s), before);
});

test('방에 다른 대화가 묶여 있으면 비서와 무관한 글에는 지금처럼 답한다', async (t) => {
  const s = await setup(t); s.b.roomStore.rooms[GROUP] = 'c_codex';
  assert.match((await s.say('/status', '2', { called: true })).join(), /c_codex|Codex/); assert.match((await s.say('/sessions', '2', { called: true })).join(), /Codex/);
  assert.equal(s.b.roomStore.rooms[GROUP], 'c_codex');
});

test('어떤 비서가 있는지 읽지 못하면 단체방에서는 답하지 않고, 1:1에서는 지금처럼 안내한다', async (t) => {
  for (const path of [/assistant-rooms\/reserved/, /\/v1\/conversations$/]) {
    const s = await setup(t); s.fail(path); const before = s.b.out.length;
    for (const who of ['1', '2']) assert.deepEqual(await s.say('도츠, 해 줘', who, { called: true }), []);
    assert.equal(s.b.out.length, before); assert.equal(s.executed(), 0);
    assert.ok((await s.b.say(1, '안녕', { userId: '1' })).length > 0);
    s.fail(null); assert.equal((await s.say('도츠, 다시', '1')).at(-1), 'Dots#1: 다시');
  }
});

test('예약 정보는 봇의 그 방 것만 주고 답이나 상태는 주지 않는다', async (t) => {
  const s = await setup(t); const get = (room, headers = {}) => s.w.call('msg', 'GET', '/v1/assistant-rooms/reserved', undefined, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(room), 'x-ieon-sender': '2', ...headers });
  const r = await get(GROUP); assert.equal(r.status, 200); assert.equal(r.body.assistants.length, 1); assert.deepEqual(Object.keys(r.body.assistants[0]).sort(), ['callNames', 'conversationIds']);
  assert.ok(r.body.assistants[0].conversationIds.includes(s.group)); assert.deepEqual((await get(DM)).body.assistants, []);
  assert.equal((await get('discord:default:-100')).status, 403); assert.equal((await s.w.web('GET', '/v1/assistant-rooms/reserved')).status, 403);
});
