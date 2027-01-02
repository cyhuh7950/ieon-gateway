// 텔레그램이 작은 그룹을 큰 그룹으로 바꾸며 방 번호를 바꿔도 그 방의 연결이 그대로 이어진다. 시험용 서버와 가짜 메신저. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, until } from './assistants-world.mjs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runTelegram } from '../../src/pilot/messenger/platforms.mjs';
import { createBotRunner } from '../../src/pilot/messenger/runner.mjs';
import { serverApi } from '../../src/pilot/messenger/bridge.mjs';
import { writeFileSync, readFileSync } from 'node:fs';

const OLD = '-100'; const NEW = '-1001234567890'; const key = (n, bot = 'default') => `telegram:${bot}:${n}`;
const G = { isGroup: true, called: true }; const MOVE = { platform: 'telegram', from: Number(OLD), to: Number(NEW) };
async function setup(t, o = {}) {
  const w = await world(t); await w.connect('dots'); const b = w.bot('telegram', o);
  w.app.store.saveBot({ platform: 'telegram', botId: 'default', name: '봇', callNames: [], extraUsers: ['2'], enabled: true });
  await b.say(OLD, '안녕', G); await w.room('dots', key(OLD)); const { linkId } = (await w.assistant('dots')).link; const A = w.app.store.assistants;
  const grant = (n) => w.app.store.assistants.roomsOf(linkId).find((r) => r.roomKey === key(n));
  return { w, b, A, linkId, grant };
}
const moved = (w, from, room, token = 'msg', bot = 'telegram:default') => w.call(token, 'POST', '/v1/assistant-rooms/moved', { from }, { 'x-ieon-bot': bot, 'x-ieon-room': encodeURIComponent(room) });

test('방 번호가 바뀌어도 비서와 같은 대화로 이어지고, 더 허용한 사람도 그대로다. 다시 켠 뒤에도 같다', async (t) => {
  const { w, b, A, linkId, grant } = await setup(t); A.setGuest(key(OLD), linkId, '2', true);
  await b.say(OLD, '첫째', G); const before = grant(OLD);
  assert.equal(await b.bridge.moveRoom(MOVE), true); assert.equal(await b.bridge.moveRoom(MOVE), true); // 옛 방과 새 방의 알림이 따로 와도 한 번
  assert.equal(grant(OLD), undefined); assert.equal(grant(NEW).conversationId, before.conversationId); assert.deepEqual(A.guests(key(NEW), linkId), ['2']);
  assert.match((await b.say(NEW, '둘째', G)).join(), /둘째/);
  const asked = w.fake.executed.filter((e) => /첫째|둘째/.test(e.text)); assert.equal(asked.length, 2); assert.equal(asked[0].contextId, asked[1].contextId);
  await w.restart(); assert.equal(grant(NEW).conversationId, before.conversationId);
  assert.equal((await w.room('dots', key(NEW))).status, 200); assert.equal(grant(NEW).conversationId, before.conversationId); // 다시 더해도 새 대화를 만들지 않는다
  assert.equal((await w.web('GET', '/v1/assistants')).body.rooms?.some((r) => r.roomKey === key(OLD)) ?? false, false);
});

test('답을 기다리는 사이에 방 번호가 바뀌어도 답이 한 번 온다', async (t) => {
  const { w, b } = await setup(t); const n = w.fake.executed.length;
  const p = b.say(OLD, '느리게 해', G); await until(() => w.fake.executed.length === n + 1);
  await b.bridge.moveRoom(MOVE); w.fake.finish('늦은 답'); await p;
  assert.equal(b.out.filter((x) => /늦은 답/.test(x.text)).length, 1); assert.equal(await b.bridge.deliverAssistants(), 0);
});

test('메신저를 다시 켠 사이 늦게 끝난 답은 새 방으로 한 번 간다', async (t) => {
  const { w, b, A, grant } = await setup(t); const id = await w.send(grant(OLD).conversationId, '느리게 해'); A.addDelivery(id, grant(OLD).conversationId, key(OLD));
  const again = w.bot('telegram', { roomStore: b.roomStore }); await again.bridge.moveRoom(MOVE);
  w.fake.finish('늦은 답'); await w.status(id, 'completed'); await until(async () => { await again.bridge.deliverAssistants(); return again.out.length > 0; }); await again.bridge.deliverAssistants();
  assert.deepEqual(again.out.map((x) => [x.chat, /늦은 답/.test(x.text)]), [[NEW, true]]);
});

test('사람이 뺀 비서는 번호가 바뀐 뒤에도 저절로 더해지지 않는다', async (t) => {
  const { w, b, A, grant } = await setup(t); await w.room('dots', key(OLD), false); await b.bridge.moveRoom(MOVE);
  assert.equal(A.roomOff('u_sinsan', key(NEW), 'dots'), true); assert.equal(grant(NEW), undefined);
});

test('새 방에서 이미 정한 것이 있으면 그것을 따르고, 옛 방의 허락을 얹지 않는다', async (t) => {
  const { w, b, A, linkId, grant } = await setup(t); A.setGuest(key(OLD), linkId, '2', true);
  await b.say(NEW, '안녕', G); await w.room('dots', key(NEW)); const now = grant(NEW); await b.bridge.moveRoom(MOVE);
  assert.equal(grant(NEW).conversationId, now.conversationId); assert.deepEqual(A.guests(key(NEW), linkId), []); assert.equal(grant(OLD), undefined);
  await w.room('dots', key(NEW), false); await w.room('dots', key(NEW)); assert.equal(grant(NEW).conversationId, now.conversationId); // 다시 더해도 새 방이 쓰던 대화
  const x = await setup(t); await x.b.say(NEW, '안녕', G); await x.w.room('dots', key(NEW)); await x.w.room('dots', key(NEW), false); await x.b.bridge.moveRoom(MOVE);
  assert.equal(x.grant(NEW), undefined); assert.equal(x.grant(OLD), undefined);
});

test('작업 대화의 연결도 따라간다. 서버에 닿지 않았으면 그 방의 다음 글 때 다시 옮긴다', async (t) => {
  const w = await world(t); let down = true; let tries = 0;
  const b = w.bot('telegram', { intercept: (path) => (path === '/v1/assistant-rooms/moved' ? (tries += 1, down ? { status: 503 } : null) : null) });
  await b.say(OLD, '/use 1', G); assert.equal(b.roomStore.rooms[key(OLD)], 'c_codex');
  assert.equal(await b.bridge.moveRoom(MOVE), false); assert.equal(b.roomStore.rooms[key(OLD)], 'c_codex');
  down = false; assert.match((await b.say(NEW, '/status', G)).join(), /Codex/); assert.equal(tries, 2);
  assert.deepEqual(b.roomStore.rooms, { [key(NEW)]: 'c_codex' }); assert.deepEqual(Object.keys(b.roomStore.routes), [key(NEW)]);
});

test('옮기기는 메신저만, 같은 봇의 단체방끼리만 된다', async (t) => {
  const { w, grant } = await setup(t);
  assert.equal((await moved(w, key(OLD), key(NEW), 'web')).status, 403);
  for (const [from, room] of [[key('1'), key(NEW)], [key(OLD), key('1')], [key(OLD, 'dots'), key(NEW)], [key(OLD), key(OLD)], [`${key(OLD)}:7`, key(NEW)], ['', key(NEW)]]) assert.equal((await moved(w, from, room)).status, 400, `${from} → ${room}`);
  assert.ok(grant(OLD)); assert.equal((await moved(w, key(OLD), key(NEW))).status, 200); assert.ok(grant(NEW));
});

test('텔레그램: 두 알림을 모두 읽고, 옛 번호로 보내다 거절되면 새 번호로 한 번만 다시 보낸다', async (t) => {
  const real = globalThis.fetch; const stop = new AbortController(); t.after(() => { stop.abort(); globalThis.fetch = real; });
  let batch = [{ update_id: 1, message: { message_id: 1, chat: { id: -5, type: 'group' }, from: { id: 1 }, text: '안녕' } },
    { update_id: 2, message: { message_id: 2, chat: { id: -7, type: 'group' }, migrate_to_chat_id: -70 } }, { update_id: 3, message: { message_id: 1, chat: { id: -70, type: 'supergroup' }, migrate_from_chat_id: -7 } }];
  const sent = []; const moves = []; const got = [];
  globalThis.fetch = async (u, o) => {
    if (/getMe/.test(u)) return Response.json({ ok: true, result: { username: 'b' } });
    if (/getUpdates/.test(u)) { if (!batch) return new Promise((_, no) => stop.signal.addEventListener('abort', () => no(new Error('off')))); const r = batch; batch = null; return Response.json({ ok: true, result: r }); }
    const to = o.body instanceof FormData ? o.body.get('chat_id') : String(JSON.parse(o.body).chat_id); sent.push(to);
    return Response.json(['-5', '-7'].includes(to) ? { ok: false, error_code: 400, description: 'x', parameters: { migrate_to_chat_id: Number(`${to}0`) } } : { ok: true, result: {} });
  };
  const h = runTelegram({ token: 'x', log() {}, signal: stop.signal, retryMs: 5, onMoved: async (x) => { moves.push(x); }, onMessage: async (m, send) => { got.push([m.chatId, send]); } });
  await until(() => got.length === 1 && moves.length === 2); assert.deepEqual(moves, [{ from: -7, to: -70 }, { from: -7, to: -70 }]);
  await got[0][1]('답'); assert.deepEqual(sent, ['-5', '-50']); assert.deepEqual(moves.at(-1), { from: -5, to: -50 });
  await got[0][1].file({ name: 'a', bytes: Buffer.from('a') }); await h.push({ chatId: '-7' }, '늦은 답'); assert.deepEqual(sent, ['-5', '-50', '-50', '-70']);
});

// 옛 번호로 보내면 그때 방을 옮기고 새 번호로 보내는 메신저(텔레그램이 거절하며 새 번호를 알려 줄 때)
const late = (w, b, o = {}) => { const x = w.bot('telegram', { roomStore: b.roomStore, ...o, onPush: async (chat) => { if (chat !== OLD) return chat; await x.bridge.moveRoom(MOVE); return NEW; } }); return x; };

test('긴 늦은 답을 보내는 사이에 방이 옮겨져도 끝까지 새 방으로 간다', async (t) => {
  const { w, b, A, grant } = await setup(t); const conv = grant(OLD).conversationId; const id = await w.send(conv, '느리게 해'); A.addDelivery(id, conv, key(OLD));
  const x = late(w, b); await until(() => w.fake.executed.some((e) => /느리게/.test(e.text))); w.fake.finish(`처음${'가'.repeat(9000)}끝`); await w.status(id, 'completed');
  await until(async () => { await x.bridge.deliverAssistants(); return x.out.length > 0; }); await x.bridge.deliverAssistants();
  const text = x.out.map((y) => y.text).join(''); assert.ok(x.out.length >= 3); assert.ok(x.out.every((y) => y.chat === NEW)); assert.match(text, /처음/); assert.match(text, /끝/); assert.equal(text.match(/가/g).length, 9000);
});

test('예약 답: 옛 방과 새 방이 같은 대화에 이어져 있어도 한 번만, 긴 답도 끝까지 간다', async (t) => {
  const w = await world(t); const notices = [{ at: '2999-01-01T00:00:00.000Z', conversationId: 'c_codex', label: '아침', when: '매일', status: 'completed', answer: `${'나'.repeat(9000)}끝` }];
  const addr = { [key(OLD)]: { chatId: OLD }, [key(NEW)]: { chatId: NEW } };
  const x = late(w, { roomStore: { rooms: { [key(OLD)]: 'c_codex', [key(NEW)]: 'c_codex' }, routes: addr, save() {} } }, { intercept: (path) => (path.startsWith('/v1/schedules/notices') ? { status: 200, body: { notices } } : null) });
  await x.bridge.deliverScheduled(); const text = x.out.map((y) => y.text).join('');
  assert.ok(x.out.every((y) => y.chat === NEW)); assert.equal(text.match(/나/g).length, 9000); assert.match(text, /끝/);
});

test('옛 방의 질문과 번호 바뀜이 한꺼번에 와도 질문이 비서에게 간다', async (t) => {
  for (let i = 0; i < 3; i += 1) {
    const { w, b } = await setup(t); const n = b.out.length; const p = b.say(OLD, '함께 온 질문', G); await b.bridge.moveRoom(MOVE); await p;
    assert.equal(w.fake.executed.filter((e) => /함께 온 질문/.test(e.text)).length, 1); assert.equal(b.out.slice(n).some((x) => /\/use/.test(x.text)), false);
  }
});

test('옮기지 못한 채 메신저가 다시 켜져도 이어서 옮기고, 그사이 새 대화로 더해지지 않는다', async (t) => {
  let down = true; const o = { botId: 'dots', intercept: (path) => (down && path === '/v1/assistant-rooms/moved' ? { status: 503 } : null) };
  const w = await world(t); await w.connect('dots'); w.app.store.saveBot({ platform: 'telegram', botId: 'dots', name: 'dots', callNames: [], extraUsers: [], enabled: true });
  const b = w.bot('telegram', o); await b.say(OLD, '처음', G); const { linkId } = (await w.assistant('dots')).link; const A = w.app.store.assistants; const grant = (n) => A.roomsOf(linkId).find((r) => r.roomKey === key(n, 'dots'));
  const { conversationId } = grant(OLD); A.setGuest(key(OLD, 'dots'), linkId, '2', true); // 비서 전용 봇: 부르면 저절로 더해진다
  assert.equal(await b.bridge.moveRoom(MOVE), false); assert.deepEqual(b.roomStore.moves, { [key(NEW, 'dots')]: key(OLD, 'dots') });
  const again = w.bot('telegram', { ...o, roomStore: b.roomStore }); await again.say(NEW, '아직', G); assert.equal(grant(NEW), undefined); assert.equal(w.fake.executed.some((e) => /아직/.test(e.text)), false);
  down = false; await again.say(NEW, '이제', G); assert.equal(grant(NEW).conversationId, conversationId); assert.deepEqual(A.guests(key(NEW, 'dots'), linkId), ['2']); assert.deepEqual(b.roomStore.moves, {});
  assert.equal(w.fake.executed.filter((e) => /이제/.test(e.text)).length, 1);
});

test('서버가 옮기지 못한다고 하면 그만두고, 새 방은 보통 방처럼 쓴다', async (t) => {
  let tries = 0; const { b } = await setup(t, { intercept: (path) => (path === '/v1/assistant-rooms/moved' ? (tries += 1, { status: 400 }) : null) });
  await b.bridge.moveRoom(MOVE); assert.deepEqual(b.roomStore.moves, {}); assert.match((await b.say(NEW, '/whoami', G)).join(), new RegExp(NEW)); assert.equal(tries, 1);
});

test('옮긴 방에서 비서를 뺐다 다시 더해도, 기억을 하나로 했다 나눠도 쓰던 대화로 돌아온다', async (t) => {
  const { w, b, A, linkId, grant } = await setup(t); const { conversationId } = grant(OLD); await b.bridge.moveRoom(MOVE);
  await w.room('dots', key(NEW), false); await w.room('dots', key(NEW)); assert.equal(grant(NEW).conversationId, conversationId);
  await w.restart(); await w.room('dots', key(NEW), false); await w.room('dots', key(NEW)); assert.equal(grant(NEW).conversationId, conversationId);
  const mode = (v) => w.web('PUT', `/v1/assistants/${linkId}`, { groupContext: v });
  assert.equal((await mode('shared')).status, 200); assert.notEqual(grant(NEW).conversationId, conversationId); assert.equal((await mode('separate')).status, 200); assert.equal(grant(NEW).conversationId, conversationId);
  assert.equal(w.app.store.assistants.roomNow(key(OLD)), key(NEW)); assert.ok(A);
});

test('올려 둔 파일과 주인이 말한 방이라는 기록도 옮긴다. 이미 맡긴 파일의 기록은 그대로다', async (t) => {
  const { w, A, grant } = await setup(t); const { conversationId } = grant(OLD); const who = (n) => `u_sinsan|app_messenger|${key(n)}|1`;
  const { fileId } = A.addUpload({ conversationId, sender: who(OLD), name: 'a.txt', type: 'text/plain', bytes: Buffer.from('a'), max: { file: 100, total: 100, room: 100, count: 5, files: 5, bytes: 1000 } });
  A.sawRoom({ userId: 'u_sinsan', roomKey: key(NEW), platform: 'telegram', botId: 'default', kind: 'group', byOwner: false });
  assert.equal(A.moveRoom(key(OLD), key(NEW)), true); assert.equal(A.freshUploads([fileId], conversationId, who(NEW))?.length, 1); assert.ok(!A.freshUploads([fileId], conversationId, who(OLD))?.length);
  assert.equal(A.knownRooms('u_sinsan').find((r) => r.roomKey === key(NEW)).byOwner, true);
  assert.equal(A.moveRoom(key(OLD), key('-9')), false); assert.ok(w);
});

test('저장이 실패하면 옮기지 않은 것으로 남아 다시 옮길 수 있다. 봇을 지웠다 다시 만들어도 옮긴 방의 대화로 돌아온다', async (t) => {
  const { w, A, linkId, grant } = await setup(t); const { conversationId } = grant(OLD); const P = DatabaseSync.prototype; const { exec } = P; t.after(() => { P.exec = exec; });
  P.exec = function one(sql) { if (sql === 'COMMIT') { P.exec = exec; throw new Error('disk'); } return exec.call(this, sql); };
  assert.throws(() => A.moveRoom(key(OLD), key(NEW)), /disk/); assert.ok(grant(OLD)); assert.equal(A.roomNow(key(OLD)), key(OLD));
  assert.equal(A.moveRoom(key(OLD), key(NEW)), true); assert.equal(grant(NEW).conversationId, conversationId); assert.equal(grant(OLD), undefined);
  A.dropBotRooms('telegram', 'default'); assert.equal(A.roomsOf(linkId).length, 0);
  A.sawRoom({ userId: 'u_sinsan', roomKey: key(NEW), platform: 'telegram', botId: 'default', kind: 'group', byOwner: true }); await w.room('dots', key(NEW)); assert.equal(grant(NEW).conversationId, conversationId);
});

test('실제 봇 실행기: 텔레그램의 알림이 방 옮기기로 이어지고, 못 옮긴 것은 파일에 남아 다시 켠 뒤 이어진다', async (t) => {
  const w = await world(t); w.app.store.saveBot({ platform: 'telegram', botId: 'default', name: '봇', callNames: [], extraUsers: ['1'], enabled: true });
  const token = join(w.dir, 'msg.token'); writeFileSync(token, 'msg'); const roomsPath = join(w.dir, 'rooms.json'); let down = true; const file = () => JSON.parse(readFileSync(roomsPath, 'utf8'));
  const start = async () => {
    let bot; const api = (p, b) => { const call = serverApi(w.base, token, `${p}:${b}`); return (r) => (down && r.path === '/v1/assistant-rooms/moved' ? Promise.reject(new Error('down')) : call(r)); };
    const r = createBotRunner({ api: serverApi(w.base, token), apiFor: api, env: { TELEGRAM_BOT_TOKEN: 'T0' }, allowedUsers: {}, roomsPath, allowRefreshMs: 0, runners: { telegram: (o) => { bot = o; return { push: async () => {} }; } }, bridgeOpts: { pollMs: 5, slowPollMs: 5, waitMs: 3000, seenMs: 0 } });
    await r.sync(); t.after(() => r.stopAll()); return { r, bot, say: async (chatId, text, n) => { const out = []; await bot.onMessage({ platform: 'telegram', userId: 1, userName: '나', chatId, text, msgId: n, isGroup: true, called: true }, async (x) => { out.push(x); }); return out.join(); } };
  };
  const a = await start(); await a.say(Number(OLD), '/use 1', 'm1'); assert.equal(file().rooms[key(OLD)], 'c_codex');
  await a.bot.onMoved({ from: Number(OLD), to: Number(NEW) }); assert.deepEqual(file().moves, { [key(NEW)]: key(OLD) }); await a.r.stopAll();
  down = false; const b = await start(); assert.match(await b.say(Number(NEW), '/status', 'm2'), /Codex/); assert.deepEqual(file().rooms, { [key(NEW)]: 'c_codex' }); assert.equal(file().moves, undefined);
});
