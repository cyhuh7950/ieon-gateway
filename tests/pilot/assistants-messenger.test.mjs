// PA-4: SNS 1:1 동등성·단체방·권한·중복·늦은 답(실제 서버와 실제 메신저 브리지, 시험용 잇마루. 실제 메신저 접속 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { world, until } from './assistants-world.mjs';
import { splitText } from '../../src/pilot/messenger/bridge.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100';
const last = (list) => list.at(-1);

test('1:1: 방은 저절로 목록에 나타나고, 더하면 바로 비서와 이야기하며 웹과 같은 대화·답이다', async (t) => {
  const w = await world(t); const id = await w.connect('dots'); const b = w.bot();
  assert.ok(!(await w.web('GET', '/v1/assistants')).body.rooms.length);
  await b.say(1, '/sessions', { userName: '신산' });
  const [room] = (await w.web('GET', '/v1/assistants')).body.rooms;
  assert.deepEqual([room.roomKey, room.kind, room.title], [DM, 'dm', '신산']);
  await b.say(1, '/use 1'); // 전에 연결해 둔 대화
  assert.equal(b.roomStore.rooms[DM], 'c_codex');
  assert.equal((await w.room('dots', DM)).status, 200);
  const a1 = await b.say(1, '오늘 일정');
  assert.match(a1[0], /Dots/); assert.equal(last(a1), 'Dots#1: 오늘 일정');
  assert.equal((await w.ask(id, '웹에서')).answer, 'Dots#2: 웹에서'); // 웹과 1:1 방이 한 대화
  assert.equal(last(await b.say(1, '다시 메신저')), 'Dots#3: 다시 메신저');
  assert.equal(new Set(w.fake.executed.map((e) => e.contextId)).size, 1);
  // 비서 이름으로 시작해도 글을 바꾸지 않는다(비서 앱에서 쓴 것과 같게)
  await b.say(1, '도츠, 안녕'); assert.equal(last(w.fake.executed).text, '도츠, 안녕');
  // 되물음 → 답이 같은 업무로
  assert.equal(last(await b.say(1, '되물음')), '몇 시로 할까요?');
  const n = w.fake.tasks.size; await b.say(1, '세 시'); assert.equal(w.fake.tasks.size, n);
  // 실패도 웹과 같은 상태
  assert.match(last(await b.say(1, '실패해')), /비서가 일을 끝내지 못했어요/);
  const msgs = (await w.web('GET', `/v1/conversations/${id}/messages`)).body.messages;
  assert.ok(JSON.stringify(msgs).includes('다시 메신저'));
  // 빼면 전에 연결했던 대화로 돌아간다
  await w.room('dots', DM, false);
  await b.say(1, '/sessions');
  assert.equal(b.roomStore.rooms[DM], 'c_codex');
});

test('1:1 승인·멈추기: 메신저에서 허용하면 한 번만 실행되고, 주인이 아니면 안 된다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot('telegram', { owners: ['1'], allowed: ['1', '2'] });
  await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true, called: true }); await w.room('dots', DM); await w.room('dots', GROUP);
  const p = b.say(1, '승인 필요한 일');
  const n = await until(() => b.out.find((x) => /승인/.test(x.text) && /\/허용 \d/.test(x.text)));
  assert.match(n.text, /메일 보내기/);
  await b.say(1, '/허용 1');
  assert.match(last(await p), /승인 필요한 일/);
  assert.deepEqual(w.fake.decisions.map((d) => d.decision), ['allow']);
  const g = b.say(-100, '도츠 승인 필요한 일', { isGroup: true });
  await until(() => b.out.filter((x) => /\/허용 \d/.test(x.text)).length === 2);
  assert.match(last(await b.say(-100, '/허용 1', { isGroup: true, userId: '2', called: true })), /주인/);
  assert.equal(w.fake.decisions.length, 1);
  await b.say(-100, '/거부 1', { isGroup: true, called: true });
  assert.equal((await g).filter((x) => x === '하지 않았어요').length, 1); // 거부 안내와 비서의 답은 순서가 바뀔 수 있음
  const s = b.say(1, '느리게 해'); await until(() => w.fake.executed.some((e) => e.text === '느리게 해'));
  await b.say(1, '/stop'); assert.match(last(await s), /멈|중지/);
});

test('단체방: 부를 때만 답하고, 방 대화는 1:1과 섞이지 않으며, 더하지 않은 방·다른 봇·직접 API에는 새지 않는다', async (t) => {
  const w = await world(t); const id = await w.connect('dots'); const b = w.bot();
  await b.say(1, '비밀 이야기'); await b.say(-100, '안녕', { isGroup: true, title: '가족방' }); await b.say(-200, '안녕', { isGroup: true, title: '다른 방' });
  await w.room('dots', DM); await b.say(1, '비밀 이야기');
  assert.equal((await w.room('dots', GROUP)).status, 200);
  assert.deepEqual(await b.say(-100, '우리끼리 하는 말', { isGroup: true }), []);
  assert.equal(last(await b.say(-100, '도츠, 장보기 정리', { isGroup: true })), 'Dots#1: 장보기 정리');
  assert.equal(last(await b.say(-100, '하나뿐이면 봇만 불러도', { isGroup: true, called: true })), 'Dots#2: 하나뿐이면 봇만 불러도');
  const [dmCtx, groupCtx] = [w.fake.executed[0].contextId, w.fake.executed[1].contextId];
  assert.notEqual(dmCtx, groupCtx);
  // 더하지 않은 방
  assert.doesNotMatch((await b.say(-200, '/sessions', { isGroup: true, called: true })).join(), /Dots/);
  const count = w.fake.executed.length;
  await b.say(-200, '도츠, 해 줘', { isGroup: true, called: true });
  assert.equal(w.fake.executed.length, count);
  // 직접 API: 방을 밝히지 않음·다른 방·다른 봇 이름으로 속임 → 모두 404
  const groupConv = (await w.web('GET', '/v1/conversations')).body.conversations.find((c) => c.label.includes('가족방')).conversationId;
  const direct = (conv, room, bot = 'telegram:default') => w.call('msg', 'POST', `/v1/conversations/${conv}/requests`, { question: 'x' }, { 'x-ieon-bot': bot, 'x-ieon-sender': '1', 'idempotency-key': `d-${Math.random().toString(36).slice(2)}xxxx`, ...(room ? { 'x-ieon-room': encodeURIComponent(room) } : {}) });
  for (const [conv, room, bot] of [[id, null], [id, GROUP], [groupConv, DM], [groupConv, 'telegram:default:-200'], [groupConv, GROUP, 'discord:default'], [id, DM, 'discord:default']]) assert.equal((await direct(conv, room, bot)).status, 404, `${conv} ${room} ${bot}`);
  assert.equal(w.fake.executed.length, count);
  // 방에서 빼면 바로
  await w.room('dots', GROUP, false);
  assert.equal((await direct(groupConv, GROUP)).status, 404);
  // 방 더하기는 웹 주인만, 메신저로는 못 함
  assert.equal((await w.call('msg', 'GET', '/v1/assistants', undefined, { 'x-ieon-bot': 'telegram:default' })).status, 403);
});

test('주인이 없는 방·남의 1:1에는 더할 수 없고, 허용되지 않은 사람에게는 답하지 않는다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot('telegram', { owners: ['1'], allowed: ['1', '2'] });
  await b.say(2, '안녕', { userId: '2' });
  assert.equal((await w.web('GET', '/v1/assistants')).body.rooms.length, 0);
  assert.equal((await w.room('dots', 'telegram:default:2')).body.error, 'unknown_room');
  await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP);
  assert.deepEqual(await b.say(-100, '도츠, 알려 줘', { isGroup: true, userId: '9' }), []);
  assert.equal(w.fake.executed.length, 0);
});

test('비서끼리 협업: 앞에 여럿을 부르면 첫 비서가 맡아 잇마루로 함께 처리하고, 결과에 누가 했는지 붙는다', async (t) => {
  const w = await world(t); await w.connect('dots'); await w.connect('duet'); const b = w.bot();
  await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); await w.room('duet', GROUP);
  assert.match(last(await b.say(-100, '정리해', { isGroup: true, called: true })), /어느 비서/);
  const sends = () => w.fake.calls.filter((c) => c === 'SendMessage').length; const before = sends();
  for (const call of ['도츠 듀엣, 여행 계획', '도츠랑 듀엣 여행 계획', '도츠, 듀엣, 여행 계획']) {
    const a = last(await b.say(-100, call, { isGroup: true }));
    assert.match(a, /^Dots\+Duet: 여행 계획\n\n함께한 비서: Dots → Duet\(완료\)$/, call);
  }
  assert.equal(w.fake.collabs.size, 3);
  assert.equal(sends(), before); // 이어온이 글을 대신 옮기지 않음
  // 이 방에 없는 비서는 함께 부를 수 없다
  await w.room('duet', GROUP, false);
  await b.say(-100, '도츠 듀엣, 또', { isGroup: true });
  assert.equal(w.fake.collabs.size, 3); assert.equal(last(w.fake.executed).text, '듀엣, 또');
  // 웹의 방에서도 비서만 여럿 부르면 협업
  await w.room('duet', GROUP);
  const ids = (await w.web('GET', '/v1/conversations')).body.conversations.filter((c) => ['Dots', 'Duet'].includes(c.label)).map((c) => c.conversationId);
  const room = (await w.web('POST', '/v1/rooms', { name: '비서방', members: ids, lead: ids[0] })).body;
  const r = await w.web('POST', `/v1/rooms/${room.roomId ?? room.room?.roomId}/posts`, { text: '@Dots @Duet 같이 해' }, { 'idempotency-key': 'room-post-1' });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  await until(() => w.fake.collabs.size === 4);
});

test('같은 메신저 글이 다시 와도(메신저를 다시 켠 뒤에도) 한 번만 실행하고 한 번만 답한다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot();
  await b.say(1, '안녕'); await w.room('dots', DM);
  await b.say(1, '한 번만', { msgId: 'same' }); await b.say(1, '한 번만', { msgId: 'same' });
  const b2 = w.bot('telegram', { roomStore: b.roomStore }); await b2.say(1, '한 번만', { msgId: 'same' });
  assert.equal(w.fake.executed.filter((e) => e.text === '한 번만').length, 1);
  assert.equal([...b.out, ...b2.out].filter((x) => /한 번만$/.test(x.text)).length, 1);
});

test('늦은 답: 메신저가 꺼진 동안 끝난 답을 한 번 보내고, 일시 실패는 다시, 일부만 간 글은 다시 보내지 않으며, 뺀 방에는 보내지 않는다', async (t) => {
  const w = await world(t); await w.connect('dots');
  const b = w.bot('telegram', { waitMs: 5000 });
  await b.say(1, '안녕'); await w.room('dots', DM); await b.say(1, '/status');
  const post = async (q, room = DM) => { const l = (await w.assistant('dots')).link; const r = await w.call('msg', 'POST', `/v1/conversations/${l.conversationId}/requests`, { question: q }, { 'x-ieon-bot': 'telegram:default', 'x-ieon-sender': '1', 'x-ieon-room': encodeURIComponent(room), 'idempotency-key': `late-${Math.random().toString(36).slice(2, 10)}` }); assert.equal(r.status, 202); await w.status(r.body.requestId, 'completed'); await new Promise((ok) => setTimeout(ok, 120)); return r.body.requestId; };
  // 보낸 뒤 메신저가 꺼짐 → 새로 켠 봇이 저장된 방으로 보냄
  await post('늦은 일');
  const b2 = w.bot('telegram', { roomStore: b.roomStore });
  assert.equal(await b2.bridge.deliverAssistants(), 1); assert.equal(await b2.bridge.deliverAssistants(), 0);
  assert.match(b2.out[0].text, /^\[Dots\] Dots#\d+: 늦은 일$/);
  // 메신저가 거절 → 다음 차례에 다시
  await post('거절됨'); b2.fails.push(new Error('x'));
  assert.equal(await b2.bridge.deliverAssistants(), 0); await new Promise((ok) => setTimeout(ok, 120)); assert.equal(await b2.bridge.deliverAssistants(), 1);
  // 두 조각 중 하나만 감 → 통째로 다시 보내지 않음
  const long = '가'.repeat(5000); assert.equal(splitText(long, 3800).length, 2);
  const rid = await post(long); b2.fails.push(null, new Error('x'));
  await b2.bridge.deliverAssistants(); await new Promise((ok) => setTimeout(ok, 120)); assert.equal(await b2.bridge.deliverAssistants(), 0);
  assert.equal(w.app.store.assistants.delivery(rid).state, 'unknown');
  // 방에서 뺀 뒤에는 보내지 않음
  await post('빼기 전'); await w.room('dots', DM, false);
  assert.equal(await b2.bridge.deliverAssistants(), 0);
  // 카카오처럼 먼저 보낼 수 없는 메신저는 묻지도 않는다
  assert.equal(await w.bot('kakao', { canPush: false }).bridge.deliverAssistants(), 0);
});

test('잇마루가 끊긴 동안 물은 일: 결과를 아직 모른다고 알리고, 돌아오면 그 방에 결과를 보낸다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot();
  await b.say(1, '안녕'); await w.room('dots', DM);
  const p = b.say(1, '느리게 해'); await until(() => w.fake.executed.length === 1);
  w.fake.down = true;
  assert.match(last(await p), /결과를 아직 몰라요/);
  w.fake.finish('다 했어요'); w.fake.down = false;
  await until(() => b.bridge.deliverAssistants());
  assert.equal(last(b.out).text, '[Dots] 다 했어요');
  assert.equal(w.fake.executed.length, 1);
});

test('카카오(먼저 보낼 수 없음): 오래 걸린 답은 /last로 받고, 카카오를 다시 켠 뒤에도 받을 수 있다', async (t) => {
  const w = await world(t); await w.connect('dots');
  w.app.store.saveBot({ platform: 'kakao', botId: 'default', name: '카카오 봇', callNames: [], extraUsers: [], enabled: true });
  const b = w.bot('kakao', { canPush: false, waitMs: 80 });
  await b.say(1, '안녕'); await w.room('dots', 'kakao:default:1');
  // 비서 답을 기다리는 시간(2시간)과 상관없이 메신저가 꺼졌다고 보고 새 봇으로
  b.say(1, '느리게 해'); await until(() => w.fake.executed.length === 1); w.fake.finish('카카오 답');
  await until(() => b.out.some((x) => x.text === '카카오 답'));
  const b2 = w.bot('kakao', { canPush: false, roomStore: b.roomStore });
  assert.equal(last(await b2.say(1, '/last')), '카카오 답');
  assert.equal(w.fake.executed.length, 1);
});

test('처리 중 방에서 빼면 답이 가지 않는다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot();
  await b.say(1, '안녕'); await w.room('dots', DM);
  const p = b.say(1, '느리게 해'); await until(() => w.fake.executed.length === 1);
  await w.room('dots', DM, false); w.fake.finish('비밀 답');
  await p; await b.bridge.deliverAssistants();
  assert.ok(!b.out.some((x) => x.text.includes('비밀 답')));
});

test('단체방 대화를 1:1과 같이 쓰도록 바꾸면 이미 더한 방에도 바로 적용된다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot();
  await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', DM); await w.room('dots', GROUP);
  await b.say(1, '하나'); await w.web('PUT', `/v1/assistants/${(await w.assistant('dots')).link.linkId}`, { groupContext: 'shared' });
  assert.equal(last(await b.say(-100, '도츠 둘', { isGroup: true })), 'Dots#2: 둘');
});

test('메신저 연결 코드가 방 이름을 넘기고(텔레그램·디스코드), 카카오·라인은 1:1만 받는다', () => {
  const src = (f) => readFileSync(fileURLToPath(new URL(`../../src/pilot/messenger/${f}.mjs`, import.meta.url)), 'utf8');
  assert.match(src('platforms'), /title: msg\.chat\.title/); assert.match(src('platforms'), /title: channels\.get/);
  for (const f of ['kakao', 'line']) assert.match(src(f), /isGroup: false/);
  assert.match(src('main'), /deliverAssistants/);
});

test('처리 중에 단체방 대화 설정을 바꿔도 그 답은 물은 방에 온다', async (t) => {
  const w = await world(t); await w.connect('dots'); const b = w.bot();
  await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP);
  const p = b.say(-100, '도츠 느리게 해', { isGroup: true }); await until(() => w.fake.executed.length === 1);
  await w.web('PUT', `/v1/assistants/${(await w.assistant('dots')).link.linkId}`, { groupContext: 'shared' });
  w.fake.finish('늦은 답'); await p;
  await until(async () => { await b.bridge.deliverAssistants(); return b.out.some((x) => x.text.includes('늦은 답')); });
  assert.equal(b.out.filter((x) => x.text.includes('늦은 답')).length, 1);
});

test('봇을 지웠다가 같은 ID로 다시 만들면 비서의 방 권한은 되살아나지 않는다', async (t) => {
  const w = await world(t); await w.connect('dots');
  const make = () => w.app.store.saveBot({ platform: 'telegram', botId: 'second', name: '둘째', callNames: [], extraUsers: [], enabled: true });
  make(); const b = w.bot('telegram', { botId: 'second' });
  await b.say(1, '안녕'); assert.equal((await w.room('dots', 'telegram:second:1')).status, 200);
  assert.equal(w.app.store.deleteBot('telegram', 'second').http, 204); make();
  assert.deepEqual((await w.assistant('dots')).link.rooms, []);
  await b.say(1, '들리니'); assert.equal(w.fake.executed.length, 0);
});

test('가입자의 비서 예약 답은 예약 알림으로 또 나가지 않는다', () => {
  const src = readFileSync(fileURLToPath(new URL('../../src/pilot/server.mjs', import.meta.url)), 'utf8');
  assert.match(src.match(/const noticeConvs = .*/)[0], /filter\(\(c\) => !isAssistant\(c\)\)/);
});
