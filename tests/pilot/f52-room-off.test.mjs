// 사람이 뺀 자동 연결은 영구히 기억한다(2026-12-24 신산님): 연결이 몇 개든, 다시 켜든, 직접 다시 더할 때까지 저절로 더하지 않는다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';

const ME = '7253'; const key = (n) => `telegram:dots:${n}`;
async function setup(t) {
  const w = await world(t); await w.connect('dots');
  w.app.store.saveBot({ platform: 'telegram', botId: 'default', name: '기본 봇', callNames: [], extraUsers: [ME], enabled: true });
  assert.equal((await w.web('PUT', '/v1/admin/bots/telegram/dots', { name: 'dots', callNames: [] })).status, 200);
  // 실제 메신저가 첫 글을 받았을 때 하는 요청. 저절로 더했으면 true
  const write = async (n) => { const r = await w.call('msg', 'POST', '/v1/assistant-rooms/seen', { kind: 'dm', title: null, owner: true }, { 'x-ieon-bot': 'telegram:dots', 'x-ieon-room': encodeURIComponent(key(n)), 'x-ieon-sender': ME }); assert.ok(r.status < 300, JSON.stringify(r)); return r.body?.joined === true; };
  const pick = (assistant) => w.web('PUT', '/v1/assistants/bot', { platform: 'telegram', botId: 'dots', assistant });
  const on = async (n) => (await w.assistant('dots')).link.rooms.some((r) => r.roomKey === key(n));
  return { w, write, pick, on };
}

test('501개가 넘게 저절로 연결된 뒤에도, 다시 켠 뒤에도 전에 뺀 방은 되살아나지 않는다', async (t) => {
  const { w, write, on } = await setup(t);
  for (const n of [1, 2, 3]) assert.equal(await write(n), true);
  assert.equal((await w.room('dots', key(1), false)).status, 200);
  for (let i = 0; i < 501; i += 1) assert.equal(await write(1000 + i), true);
  assert.equal(await write(1), false); assert.equal(await on(1), false);
  // 화면 목록(최근 100개) 밖으로 밀린 방을 지금 빼도 기억한다
  assert.equal((await w.room('dots', key(2), false)).status, 200); assert.equal(await write(2), false);
  await w.restart();
  for (const n of [1, 2]) { assert.equal(await write(n), false, `방 ${n}`); assert.equal(await on(n), false); }
  assert.equal(await on(3), true); assert.equal(await on(1500), true); assert.equal(await write(5000), true); // 다른 방은 그대로 된다
  assert.equal((await w.room('dots', key(1))).status, 200); assert.equal(await on(1), true); // 직접 더하면 된다
  await w.restart(); assert.equal(await on(1), true); assert.equal(await on(2), false);
});

test('하나뿐인 방을 빼도 다시 켠 뒤 그대로다. 비서를 해제했다 다시 연결해도 되살아나지 않고, 봇에서 비서를 직접 고르면 된다', async (t) => {
  const { w, write, pick, on } = await setup(t); await write(1); await w.room('dots', key(1), false);
  await w.restart(); assert.equal(await write(1), false);
  const { linkId } = (await w.assistant('dots')).link; w.app.store.assistants.blockLink(linkId); w.app.store.assistants.purgeLink(linkId); await w.connect('dots');
  assert.equal(await write(1), false); assert.equal(await on(1), false);
  assert.equal((await pick('dots')).status, 200); assert.equal(await on(1), true);
});

test('봇의 상대를 바꾸지 않고 다시 저장한 것은 고른 것이 아니다', async (t) => {
  const { w, write, pick, on } = await setup(t); await write(1); await write(2); await w.room('dots', key(1), false);
  assert.equal((await pick('dots')).status, 200); assert.equal(await on(1), false); assert.equal(await write(1), false); assert.equal(await on(2), true);
  await pick(''); assert.equal(await on(2), false); assert.equal(await write(2), false); await pick('dots'); assert.equal(await on(1), true); assert.equal(await on(2), true);
});

test('전 판의 자동 연결 기록에서 사람이 뺀 방을 한 번 옮긴다', async (t) => {
  const { w, write, on } = await setup(t); await write(1); await write(2); await w.room('dots', key(1), false); const { linkId } = (await w.assistant('dots')).link;
  await w.restart(() => { // 전 판(ee57658)의 DB처럼: 새 표와 봇별 상대가 없고 500개 목록만 있다
    const db = new DatabaseSync(join(w.dir, 'pilot.db')); db.exec('DROP TABLE assistant_room_offs'); db.prepare("DELETE FROM settings WHERE key = 'assistant.bots'").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('assistant.autoRooms', ?, '')").run(JSON.stringify([`${key(1)} ${linkId}`, `${key(2)} ${linkId}`, '망가진 값'])); db.close();
  });
  assert.equal(await write(1), false); assert.equal(await on(1), false); assert.equal(await on(2), true);
  await w.room('dots', key(1)); await w.restart(); assert.equal(await on(1), true); // 두 번 옮기지 않는다
});

test('비서를 해제한 뒤 그 봇에 글을 쓰면 세션을 고르라고 하지 않고 비서를 연결하라고 알린다. 다른 봇은 대화를 고르라고 한다', async (t) => {
  const { w } = await setup(t); const dots = w.bot('telegram', { botId: 'dots' });
  assert.deepEqual(await dots.say(1, '안녕'), ['Dots#1: 안녕']);
  const { linkId } = (await w.assistant('dots')).link; assert.equal((await w.web('DELETE', `/v1/assistants/${linkId}`)).status, 202); await until(async () => !(await w.assistant('dots')).link);
  const sent = w.fake.executed.length; const said = (await dots.say(1, '아직 있어?')).join();
  assert.match(said, /이 방에 연결된 비서가 없어요\. 이어온 웹의 설정 → 비서에서 연결/); assert.doesNotMatch(said, /\/sessions|\/use|세션/); assert.equal(w.fake.executed.length, sent);
  assert.match((await w.bot('telegram').say(1, '안녕')).join(), /이어진 대화가 없어요.*\/sessions/);
});
