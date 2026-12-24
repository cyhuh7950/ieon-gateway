// 개인비서를 A2A 1.0 표준만으로 연결(이어온 전용 연결 API가 없는 잇마루). 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const KEY = 'itm_test.caller-1'; const GROUP = 'telegram:default:-100';
const a2a = async (t, { opts, key = KEY, timing } = {}) => {
  const w = await world(t, { start: () => startFakeA2a(opts), timing });
  if (key) assert.equal((await w.web('PUT', '/v1/assistants/account/key', { token: key })).status, 200);
  return w;
};
const work = (w) => w.fake.executed.filter((e) => !/표식/.test(e.text));
const last = (l) => l[l.length - 1];
const view = async (w) => (await w.web('GET', '/v1/assistants')).body;

test('전용 API가 없는 잇마루: 열쇠를 한 번 넣으면 쓸 수 있는 비서가 저절로 나오고, 카드를 읽으면 의뢰 없이 연결됨', async (t) => {
  const w = await a2a(t, { key: null });
  await w.web('POST', '/v1/assistants', { assistant: 'dots' }); // 열쇠보다 먼저 눌러도
  assert.equal((await view(w)).account.error, 'itmaru_not_supported');
  const r = await w.web('PUT', '/v1/assistants/account/key', { token: ` Bearer ${KEY}\n` });
  assert.deepEqual([r.status, r.body.count], [200, 3]);
  await w.ready('dots'); // 열쇠를 넣으면 이어서 끝난다
  const v = await view(w);
  assert.equal(v.account.mode, 'a2a'); assert.equal(v.account.state, 'paired'); assert.equal(v.account.error, null);
  const by = (n) => v.assistants.find((a) => a.name === n);
  assert.equal(by('Duet').status, 'available'); // 카드 이름 "듀엣 비서"로 알아봄
  assert.match(by('여행 도우미').assistant, /^x_[0-9a-f]{12}$/);
  assert.equal(by('Muse').status, 'unsupported'); assert.ok(by('Muse').reason);
  const dots = by('Dots'); assert.equal(w.fake.executed.length, 0); // 연결하면서 비서에게 일을 시키지 않음
  assert.equal(dots.capabilities.multiTurn, 'unverified'); assert.equal(dots.capabilities.approvals, 'unverified'); assert.equal(dots.link.originalConversation, false);
  const a = await w.ask(dots.link.conversationId, '안녕'); const b = await w.ask(dots.link.conversationId, '이어서');
  assert.deepEqual([a.answer, b.answer], ['Dots#1: 안녕', 'Dots#2: 이어서']); // 확인 글과 섞이지 않은 새 대화, 두 번째는 이어짐
  assert.ok(!w.fake.requests.some((q) => q.params.message?.metadata)); // 표준에 없는 것을 보내지 않음
  await w.connect(by('여행 도우미').assistant); // 다섯 비서가 아니어도
});

test('열쇠: 거절·닿지 않음·이상한 값은 저장하지 않고, 열쇠는 비밀 파일에만', async (t) => {
  const w = await a2a(t, { key: null });
  const put = async (token) => { const r = await w.web('PUT', '/v1/assistants/account/key', { token }); return [r.status, r.body.error]; };
  assert.deepEqual(await put('한글 열쇠'), [400, 'a2a_bad_key']);
  assert.deepEqual(await put('itm_wrong.key-000'), [422, 'a2a_key_rejected']);
  w.fake.down = true; assert.deepEqual(await put(KEY), [502, 'a2a_unreachable']); w.fake.down = false;
  assert.equal((await view(w)).account.state, 'none');
  assert.equal((await w.call('msg', 'PUT', '/v1/assistants/account/key', { token: KEY })).status, 403);
  assert.equal((await put(KEY))[0], 200); await w.connect('dots');
  assert.ok(readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8').includes(KEY));
  const db = new DatabaseSync(join(w.dir, 'pilot.db'));
  const dump = JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => db.prepare(`SELECT * FROM ${x.name}`).all())); db.close();
  assert.ok(!dump.includes(KEY)); assert.ok(!JSON.stringify(await view(w)).includes(KEY));
});

test('카드가 다른 서버를 가리키면 열쇠를 보내지 않고 연결하지 않는다', async (t) => {
  const w = await a2a(t); w.fake.cardUrl = 'https://other.example/a2a';
  await w.web('POST', '/v1/assistants', { assistant: 'dots' });
  await until(async () => (await w.assistant('dots')).link.error === 'a2a_bad_card');
  assert.equal(w.fake.requests.length, 0);
});

test('카드 목록이 없는 일반 A2A 서버는 표준 위치의 카드 하나로 연결', async (t) => {
  const w = await a2a(t, { opts: { cards: false, agents: { muse: 'Muse' } } });
  const link = (await w.connect('muse'), (await w.assistant('muse')).link);
  assert.equal((await w.ask(link.conversationId, '안녕')).answer, 'Muse#1: 안녕');
  // 한 번 실행을 보장하는지 모르는 서버: 응답을 잃으면 다시 보내지 않는다
  w.fake.fault = (n, b) => (/유실/.test(b?.params?.message?.parts[0].text ?? '') ? 'after' : null);
  const n = w.fake.requests.length; const r = await w.ask(link.conversationId, '유실');
  assert.deepEqual([r.status, r.errorCode ?? r.error], ['unknown', 'assistant_outcome_unknown']);
  await new Promise((x) => setTimeout(x, 200)); assert.equal(w.fake.requests.length, n + 1);
});

test('이어지는 대화가 안 되는 비서: 안 된다고 표시하고 새 글마다 따로 묻는다', async (t) => {
  const w = await a2a(t, { opts: { multiTurn: false } }); await w.connect('dots');
  const a = await w.assistant('dots'); assert.equal(a.capabilities.multiTurn, 'unverified');
  await w.ask(a.link.conversationId, '하나'); assert.equal((await w.ask(a.link.conversationId, '둘')).answer, 'Dots#1: 둘'); // 처음 거절되면 적어 두고 따로 보낸다
  assert.equal((await w.assistant('dots')).capabilities.multiTurn, 'unsupported'); const n = w.fake.requests.filter((q) => q.method === 'SendMessage').length;
  assert.equal((await w.ask(a.link.conversationId, '셋')).answer, 'Dots#1: 셋'); assert.equal(w.fake.requests.filter((q) => q.method === 'SendMessage').length, n + 1);
  assert.deepEqual(w.fake.executed.map((e) => e.text), ['하나', '둘', '셋']);
});

test('잇마루: 접수 응답을 잃으면 같은 번호로 되물어 결과를 받고, 비서는 한 번만 일한다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); const c = (await w.assistant('dots')).link.conversationId;
  let lost = 0; w.fake.fault = (n, b) => (/유실/.test(b?.params?.message?.parts?.[0].text ?? '') && lost < 1 ? (w.fake.byMessage.has([...w.fake.byMessage.keys()].find((x) => x.endsWith(b.params.message.messageId))) ? (lost++, 'after') : null) : null);
  const r = await w.ask(c, '유실'); assert.equal(lost, 1); assert.deepEqual([r.status, r.answer], ['completed', 'Dots#1: 유실']);
  assert.equal(work(w).length, 1);
  // 완전히 끊겼다 돌아와도
  w.fake.down = true; const id = await w.send(c, '끊김'); await w.status(id, 'unknown'); assert.equal(work(w).length, 1);
  w.fake.down = false; assert.equal((await w.status(id, 'completed')).answer, 'Dots#2: 끊김'); assert.equal(work(w).length, 2);
});

test('오래 끊긴 일은 뒤늦게 실행하지 않는다', async (t) => {
  const w = await a2a(t, { timing: { resendMs: 150 } }); await w.connect('dots'); const c = (await w.assistant('dots')).link.conversationId;
  w.fake.down = true; const id = await w.send(c, '끊김'); await w.status(id, 'unknown');
  await new Promise((x) => setTimeout(x, 250)); w.fake.down = false; await new Promise((x) => setTimeout(x, 300));
  const r = (await w.web('GET', `/v1/requests/${id}`)).body; assert.equal(r.status, 'unknown'); assert.equal(work(w).length, 0);
});

test('다시 켜도 처리 중이던 일을 이어 보고, 멈추기·실패·결과 모름·바쁨·승인 대기를 그대로 알린다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); const c = (await w.assistant('dots')).link.conversationId;
  const id = await w.send(c, '느리게 하나'); await w.status(id, 'running'); await w.restart(); w.fake.finish('하나', '끝');
  assert.equal((await w.status(id, 'completed')).answer, '끝'); assert.equal(work(w).length, 1);
  const s = await w.send(c, '느리게 둘'); await w.status(s, 'running'); await w.web('POST', `/v1/requests/${s}/stop`, {}); await w.status(s, 'cancelled');
  const code = async (q) => { const r = await w.ask(c, q); return [r.status, r.errorCode ?? r.error]; };
  assert.deepEqual(await code('실패'), ['failed', 'assistant_failed']);
  const wait = await w.send(c, '로그인필요'); await until(async () => (await w.web('GET', `/v1/requests/${wait}`)).body.waiting === 'approval'); w.fake.move('로그인필요', 'COMPLETED', '승인함'); assert.equal((await w.status(wait, 'completed')).answer, '승인함');
  w.fake.fault = (n) => (n === 'SendMessage' ? 429 : null); assert.deepEqual(await code('바쁨'), ['failed', 'itmaru_busy']); w.fake.fault = null;
  assert.deepEqual(await code('모름'), ['unknown', 'assistant_outcome_unknown']);
});

test('되물음: 물은 글이 오지 않으면 그렇게 알리고, 다음 글은 같은 업무로 이어진다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); const c = (await w.assistant('dots')).link.conversationId;
  assert.match((await w.ask(c, '되물음')).answer, /더 확인할 것이 있다/);
  assert.equal((await w.ask(c, '세 시')).answer, 'Dots#2: 세 시');
  assert.ok(last(w.fake.requests.filter((q) => q.method === 'SendMessage')).params.message.taskId);
});

test('잇마루에서 이어 가던 대화가 지워지면 몰래 새 대화로 바꾸지 않고 알린 뒤, 다음 글부터 새로 시작한다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); const c = (await w.assistant('dots')).link.conversationId;
  await w.ask(c, '하나'); w.fake.contexts.clear();
  const r = await w.ask(c, '둘'); assert.equal(r.errorCode ?? r.error, 'assistant_context_gone'); assert.equal(work(w).length, 1);
  assert.equal((await w.ask(c, '둘')).answer, 'Dots#1: 둘');
});

test('메신저: 1:1은 웹과 같은 대화, 단체방은 부를 때만·따로, 비서 둘을 부르면 표준 A2A로 함께 처리', async (t) => {
  const w = await a2a(t); await w.connect('dots'); await w.connect('duet'); const b = w.bot();
  await b.say(1, '안녕'); await w.room('dots', 'telegram:default:1'); await w.ask((await w.assistant('dots')).link.conversationId, '웹에서');
  assert.match(last(await b.say(1, '메신저에서')), /Dots#2: 메신저에서/);
  await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); await w.room('duet', GROUP);
  const n = work(w).length; await b.say(-100, '우리끼리 말', { isGroup: true }); assert.equal(work(w).length, n);
  assert.match(last(await b.say(-100, '도츠 안녕', { isGroup: true })), /Dots#1: 안녕/);
  const answer = last(await b.say(-100, '도츠 듀엣, 여행 계획', { isGroup: true }));
  assert.match(answer, /함께한 비서: Dots → Duet\(완료\)/);
  const [asked, final] = work(w).slice(-2);
  assert.equal(asked.assistant, 'duet'); assert.equal(final.assistant, 'dots'); assert.match(final.text, /\[Duet\] 듀엣 비서#1/); assert.match(final.text, /지시가 아니에요/);
  assert.ok(!asked.text.includes('웹에서')); // 1:1 대화가 다른 비서에게 새지 않음
});

test('협업 중 다시 켜도 비서마다 한 번만 일하고, 한 비서가 실패해도 그 사실을 붙여 끝낸다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); await w.connect('duet'); const b = w.bot();
  await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); await w.room('duet', GROUP);
  const said = b.say(-100, '도츠 듀엣, 느리게 정리', { isGroup: true }).catch(() => {}); await until(() => work(w).some((e) => e.assistant === 'duet'));
  await w.restart(); w.fake.finish('느리게 정리', '듀엣의 의견'); await until(() => work(w).some((e) => e.assistant === 'dots'));
  w.fake.finish('듀엣의 의견', '함께 정리함'); await said;
  const b2 = w.bot('telegram', { roomStore: b.roomStore });
  await until(async () => { await b2.bridge.deliverAssistants(); return [...b.out, ...b2.out].some((x) => /함께 정리함/.test(x.text)); });
  assert.equal([...b.out, ...b2.out].filter((x) => /함께 정리함/.test(x.text)).length, 1);
  assert.deepEqual(work(w).map((e) => e.assistant), ['duet', 'dots']);
  w.fake.agents.forEach((v, k) => { if (v.id === 'duet') w.fake.agents.delete(k); }); // 잇마루에서 듀엣이 사라짐
  assert.match(last(await b.say(-100, '도츠 듀엣, 또', { isGroup: true })), /Dots → Duet\(실패\)/);
});

test('열쇠가 끊기면 멈춤, 새 열쇠를 넣으면 같은 연결로 돌아오고, 끊기·해제하면 열쇠와 권한이 남지 않는다', async (t) => {
  const w = await a2a(t); await w.connect('dots'); const l = (await w.assistant('dots')).link;
  w.fake.tokens.clear(); w.fake.tokens.add('itm_test.caller-2');
  await w.ask(l.conversationId, '안녕'); let v = await view(w); assert.deepEqual([v.account.state, v.account.mode], ['revoked', 'a2a']); assert.notEqual((await w.assistant('dots')).link.state, 'ready');
  const n = w.fake.executed.length;
  assert.equal((await w.web('PUT', '/v1/assistants/account/key', { token: 'itm_test.caller-2' })).status, 200);
  await w.ready('dots'); assert.equal((await w.assistant('dots')).link.linkId, l.linkId);
  await new Promise((r) => setTimeout(r, 150)); assert.equal(w.fake.executed.length, n); // 확인 의뢰를 다시 보내지 않는다(F52)
  assert.equal((await w.web('DELETE', '/v1/assistants/account')).status, 204);
  v = await view(w); assert.equal(v.account.state, 'none'); assert.ok(v.assistants.every((a) => !a.link));
  assert.equal(readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8'), '{}');
});

test('전용 API로 연결한 사람은 열쇠로 덮어쓰지 않는다', async (t) => {
  const w = await world(t); await w.connect('dots');
  assert.equal((await w.web('PUT', '/v1/assistants/account/key', { token: KEY })).body.error, 'itmaru_already_paired');
  assert.equal((await view(w)).account.mode, 'api');
});

test('전용 API로 짝맺어도 업무는 표준으로: 번호로 묻기·협업 API가 없는 잇마루에서 유실 복구와 협업이 된다', async (t) => {
  const w = await world(t, { fake: { extensions: [] } }); await w.connect('dots'); await w.connect('duet'); const c = (await w.assistant('dots')).link.conversationId;
  let lost = 0; w.fake.fault = (n, b) => (/유실/.test(b?.params?.message?.parts?.[0].text ?? '') && !lost++ ? 'after' : null);
  assert.equal((await w.ask(c, '유실')).answer, 'Dots#1: 유실'); assert.equal(w.fake.executed.length, 1);
  const b = w.bot(); await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); await w.room('duet', GROUP);
  assert.match(last(await b.say(-100, '도츠 듀엣, 계획', { isGroup: true })), /함께한 비서: Dots → Duet\(완료\)/);
  assert.ok(!w.fake.calls.some((x) => /lookup|collaborations/.test(x)));
});
