// 비서가 답하는 동안 메신저에서 이어 보낸 글: 거절하지 않고 차례를 기다렸다가 순서대로 한 번씩 간다(2026-12-26 신산님 "고치기"). 시험용 서버와 가짜 메신저. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const DM = 'telegram:default:1';
const PNG = (o = {}) => ({ name: '그림.png', type: 'image/png', size: 3, get: async () => Buffer.from('png'), ...o });
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function setup(t, o = {}) {
  const w = await world(t, o); await w.connect('dots'); const b = w.bot();
  await b.say(1, '안녕'); await w.room('dots', DM);
  const conv = (await w.assistant('dots')).link.conversationId;
  const texts = () => w.fake.executed.map((e) => e.text);
  const waiting = (n) => until(() => w.app.store.assistants.line(conv).length === n);
  return { w, b, conv, texts, waiting };
}

test('답하는 동안 이어 보낸 글은 앞의 답이 끝난 뒤 순서대로 한 번씩 가고, 기다린다는 글은 보내지 않는다', async (t) => {
  const { w, b, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1);
  const p2 = b.say(1, '둘째'); await waiting(1); const p3 = b.say(1, '셋째'); await waiting(2);
  await nap(120); assert.deepEqual(texts(), ['느리게 해']); assert.equal(b.out.filter((x) => /처리 중/.test(x.text)).length, 0);
  w.fake.finish('첫 답'); await Promise.all([p1, p2, p3]);
  assert.deepEqual(texts(), ['느리게 해', '둘째', '셋째']);
  assert.deepEqual(b.out.slice(-3).map((x) => x.text), ['첫 답', 'Dots#2: 둘째', 'Dots#3: 셋째']);
  assert.equal(new Set(w.fake.executed.map((e) => e.contextId)).size, 1);
});

test('파일을 받아 오는 중에 온 질문은 파일 뒤에 간다', async (t) => {
  const w = await world(t, { start: async () => Object.assign(await startFakeA2a(), { modes: { dots: ['text/plain', 'image/png'] } }) });
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const b = w.bot(); await b.say(1, '안녕'); await w.room('dots', DM);
  let go; const gate = new Promise((ok) => { go = ok; });
  const p1 = b.say(1, '', { files: [PNG({ get: async () => { await gate; return Buffer.from('png'); } })], fileOnly: true });
  await nap(40); const p2 = b.say(1, '이 파일 내용을 한 줄로 알려 줘'); await nap(60); go(); await Promise.all([p1, p2]);
  const ran = w.fake.executed.filter((x) => !/IEON-/.test(x.text));
  assert.deepEqual(ran.map((x) => [x.text, x.files.length]), [['', 1], ['이 파일 내용을 한 줄로 알려 줘', 0]]);
});

test('앞 질문의 결과를 모르면 기다리던 글을 보내지 않고 알린다', async (t) => {
  const { w, b, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1);
  const p2 = b.say(1, '둘째'); await waiting(1); w.fake.down = true;
  assert.match((await p1).join(), /결과를 아직 몰라요/); assert.match((await p2).join(), /앞 질문의 결과를 확인하지 못해/);
  w.fake.finish('다 했어요'); w.fake.down = false; await until(() => b.bridge.deliverAssistants()); await nap(100);
  assert.deepEqual(texts(), ['느리게 해']); assert.equal(await b.say(1, '이제').then((x) => x.at(-1)), 'Dots#2: 이제');
});

test('서버를 다시 켜도 앞 질문의 결과를 모르면 기다리던 글은 보내지 않는다', async (t) => {
  const { w, b, conv, texts, waiting } = await setup(t);
  b.say(1, '느리게 해').catch(() => {}); await until(() => texts().length === 1); b.say(1, '둘째').catch(() => {}); await waiting(1);
  await w.restart(); w.fake.finish('끝'); await nap(150);
  assert.deepEqual(texts(), ['느리게 해']); assert.equal(w.app.store.assistants.line(conv).length, 0);
  const b2 = w.bot('telegram', { roomStore: b.roomStore }); await until(async () => { await b2.bridge.deliverAssistants(); return [...b.out, ...b2.out].some((x) => /앞 질문의 결과를 확인하지 못해/.test(x.text)); });
});

test('/stop은 하던 일을 멈추고 기다리던 글도 보내지 않는다', async (t) => {
  const { w, b, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1);
  const p2 = b.say(1, '둘째'); await waiting(1); const p3 = b.say(1, '셋째'); await waiting(2);
  const s = await b.say(1, '/stop'); assert.match(s.join(), /기다리던 글 2개/); await Promise.all([p1, p2, p3]); await nap(80);
  assert.deepEqual(texts(), ['느리게 해']); assert.equal(b.out.filter((x) => /이 질문만 멈췄어요/.test(x.text)).length, 1); // 거둔 글마다 따로 알리지 않는다
  assert.equal((await b.say(1, '다음')).at(-1), 'Dots#2: 다음'); assert.ok(w.app);
});

test('방에서 빼면 그 방에서 기다리던 글은 비서에게 가지 않는다', async (t) => {
  const { w, b, conv, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1);
  const p2 = b.say(1, '비밀 둘째'); await waiting(1); await w.room('dots', DM, false);
  w.fake.finish('끝'); await Promise.all([p1, p2]); await nap(100);
  assert.deepEqual(texts(), ['느리게 해']); assert.equal(w.app.store.assistants.line(conv).length, 0);
  assert.equal((await w.ask(conv, '웹에서')).status, 'completed'); // 자리가 막히지 않는다
});

test('같은 글이 다시 오면 한 번만 기다리고, 웹·예약은 전처럼 거절하며, 기다리는 글은 10개까지다', async (t) => {
  const { w, b, conv, texts, waiting } = await setup(t);
  const all = [b.say(1, '느리게 해')]; await until(() => texts().length === 1);
  all.push(b.say(1, '한 번', { msgId: 'same' }), b.say(1, '한 번', { msgId: 'same' })); await waiting(1);
  const web = await w.web('POST', `/v1/conversations/${conv}/requests`, { question: '웹' }, { 'idempotency-key': `k-${randomUUID()}` });
  assert.deepEqual([web.status, web.body.error], [409, 'conversation_busy']);
  for (let i = 2; i <= 10; i += 1) { all.push(b.say(1, `글${i}`)); await waiting(i); }
  assert.match((await b.say(1, '열하나째')).at(-1), /10개/);
  w.fake.finish('끝'); await Promise.all(all); assert.equal(texts().filter((x) => x === '한 번').length, 1);
  assert.deepEqual(texts().slice(1), ['한 번', ...Array.from({ length: 9 }, (_, i) => `글${i + 2}`)]);
});

test('대화 기록을 지우면 기다리던 글도 비서에게 가지 않는다', async (t) => {
  const { w, b, conv, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1); const p2 = b.say(1, '둘째'); await waiting(1);
  assert.equal((await w.web('DELETE', `/v1/conversations/${conv}/messages`)).status, 204);
  w.fake.finish('끝'); await Promise.all([p1, p2]); await nap(80); assert.deepEqual(texts(), ['느리게 해']);
});

test('비서 연결이 끊겨 보낼 수 없게 되면 기다리던 글을 나중에 몰래 보내지 않고 알린다', async (t) => {
  const { w, b, conv, texts, waiting } = await setup(t);
  const p1 = b.say(1, '느리게 해'); await until(() => texts().length === 1); const p2 = b.say(1, '둘째'); await waiting(1);
  const l = w.app.store.assistants.linkOf(conv); w.app.store.assistants.saveLink(l.linkId, { state: 'failed', nextAt: Date.now() + 1e9 });
  w.fake.finish('끝'); await p1; assert.match((await p2).join(), /연결돼 있지 않아 보내지 않았어요/);
  w.app.store.assistants.saveLink(l.linkId, { state: 'ready' }); await nap(100); assert.deepEqual(texts(), ['느리게 해']);
});
