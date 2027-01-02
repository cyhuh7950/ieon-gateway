// F70 방에서 여럿 부르기와 서로 주고받기. 시험용 잇마루(요청 문서대로 답함)와 가짜 메신저, 실제 서버·브리지. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, until as wait } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const HUB = 'https://ieon.example'; const G = { isGroup: true, called: true, title: '우리 방' }; const ROOM = '-100';
const until = (fn, ms = 30_000) => wait(fn, ms); // 다른 일로 바쁜 PC에서도 기다린다
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { agents = { dots: 'Dots', duet: '듀엣' }, modes = null, ...o } = {}) {
  const w = await world(t, { start: async () => { const f = await startFakeA2a({ agents }); f.origins = new Set(Object.keys(agents)); return f; }, ...o,
    config: (dir) => ({ publicUrl: HUB, webAccess: { modes: ['ip_allowlist'], ipAllowlist: ['198.51.100.9'], trustedProxies: ['127.0.0.1'] }, ...o.config?.(dir) }) });
  w.fake.service = await (await fetch(`${w.base}/itmaru-client.json`)).json();
  w.fake.modes = modes; { const r = await w.web('POST', '/v1/assistants/link', {}); await w.web('POST', '/v1/assistants/link/done', w.fake.decide(r.body.url)); for (const id of Object.keys(agents)) await w.ready(id); }
  const b = w.bot(); await b.say(ROOM, '/status', G);
  for (const id of Object.keys(agents)) { const r = await w.room(id, `telegram:default:${ROOM}`); assert.equal(r.status, 200, JSON.stringify(r)); }
  const bots = [b]; let on = true; (async () => { while (on) { for (const x of bots) await x.bridge.deliverAssistants().catch(() => {}); await nap(15); } })(); t.after(() => { on = false; });
  const texts = () => bots.flatMap((x) => x.out.filter((m) => m.chat === ROOM).map((m) => m.text));
  const script = (fn) => { let n = 0; w.fake.makes = (who, text) => { const a = fn(who, ++n, text); return a == null ? null : typeof a === 'string' ? { answer: a } : a; }; };
  const calls = () => w.app.store.assistants.openCalls('u_sinsan', `telegram:${ROOM}`);
  const quiet = async (ms = 200) => { const n = texts().length; const e = w.fake.executed.length; await nap(ms); assert.deepEqual([texts().length, w.fake.executed.length], [n, e], JSON.stringify(texts())); };
  const clear = () => { for (const x of bots) x.out.length = 0; w.fake.executed.length = 0; };
  clear(); return { w, b, bots, texts, script, calls, quiet, clear, exec: w.fake.executed, say: (x, o) => b.say(ROOM, x, { ...G, ...o }) };
}

test('여럿을 부르면 각자 답하고, 부르지 않은 비서는 답하지 않는다', async (t) => {
  const s = await setup(t, { agents: { dots: 'Dots', duet: '듀엣', pickle: '피클' } });
  s.script((who) => `${who} 답`); await s.say('도츠 듀엣, 오늘 점심 뭐 먹지');
  await until(() => s.texts().length === 2); assert.deepEqual(s.texts().sort(), ['[Dots] dots 답', '[Duet] duet 답'].sort());
  assert.deepEqual(s.exec.map((x) => x.text), ['오늘 점심 뭐 먹지', '오늘 점심 뭐 먹지']);
  const o = s.exec.map((x) => x.origin); assert.ok(o.every((x) => x.author === 'person' && x.owner && x.authority === 'instruct' && x.room === 'group' && x.authorRef));
  assert.equal(o[0].roomRef, o[1].roomRef); assert.equal(o[0].authorRef, o[1].authorRef); assert.notEqual(s.exec[0].contextId, s.exec[1].contextId);
  s.clear(); await s.say('듀엣아 날씨는'); await until(() => s.texts().length); assert.deepEqual(s.exec.map((x) => x.assistant), ['duet']); assert.equal(s.exec[0].origin.roomRef, o[0].roomRef); // 혼자 부를 때와 같은 방 번호
  await s.quiet();
});

test('"모두,"는 그 방의 비서 전부, "모두 정리해 줘"는 아니다', async (t) => {
  const s = await setup(t, { agents: { dots: 'Dots', duet: '듀엣', pickle: '피클' } }); s.script((who) => `${who} 답`);
  await s.say('모두, 안녕'); await until(() => s.texts().length === 3); assert.deepEqual(s.exec.map((x) => x.text), ['안녕', '안녕', '안녕']);
  s.clear(); await s.say('모두 정리해 줘'); await s.quiet(); assert.equal(s.exec.length, 0);
  s.clear(); s.script((who) => (who === 'duet' ? { answer: '' } : `${who} 답`)); await s.say('모두: 실패'); await until(() => s.texts().length >= 3); await s.quiet(); assert.equal(s.texts().length, 3); // 하나가 안 되어도 나머지는 보인다
});

test('서로 주고받기: 앞의 답만 참고로 넘기고, [끝]에서 멈춘다', async (t) => {
  const s = await setup(t); s.script((who, n) => (n === 1 ? '초안입니다' : n === 2 ? '이렇게 고쳐요' : '확정했어요\n[끝]'));
  await s.say('도츠 듀엣 서로, 여행 계획 짜 줘'); await until(() => s.texts().length === 3); await s.quiet();
  assert.deepEqual(s.texts(), ['[Dots] 초안입니다', '[Duet] 이렇게 고쳐요', '[Dots] 확정했어요']); assert.deepEqual(s.exec.map((x) => x.assistant), ['dots', 'duet', 'dots']);
  assert.ok(s.exec.every((x) => x.text.startsWith('여행 계획 짜 줘\n\n') && x.text.includes('[끝]만') && x.text.includes('[질문]만')));
  assert.equal(s.exec[0].origin.references, undefined); const r = s.exec[1].origin.references; assert.deepEqual(r.map((x) => [x.author, x.text]), [['agent', 'Dots의 답: 초안입니다']]); assert.ok(r[0].authorRef);
  assert.deepEqual(s.exec[2].origin.references.map((x) => x.text), ['Duet의 답: 이렇게 고쳐요']); assert.equal(s.exec[1].origin.author, 'person'); assert.equal(s.exec[0].contextId, s.exec[2].contextId);
  assert.equal(new Set(s.exec.map((x) => x.origin.roomRef)).size, 1); assert.equal(s.calls().length, 0);
  // [끝]만 있으면 보내지 않는다
  s.clear(); s.script((who, n) => (n === 1 ? '다 했어요' : '[끝]')); await s.say('도츠 듀엣 서로, 확인'); await until(() => s.exec.length === 2 && s.texts().length); await s.quiet(); assert.deepEqual(s.texts(), ['[Dots] 다 했어요']);
});

test('한도에 닿으면 한 번 여쭙고, "응"이면 같은 횟수를 더, 다른 사람 말에는 움직이지 않는다', async (t) => {
  const s = await setup(t); const view = (await s.w.web('GET', '/v1/assistants')).body.talks; assert.deepEqual(view.map((x) => [x.platform, x.title, x.max]), [['telegram', '우리 방', 10]]);
  const put = (max, place = view[0].place) => s.w.web('PUT', '/v1/assistants/talk', { place, max }); assert.equal((await put(2)).status, 200); for (const bad of [0, 51, '3', null]) assert.equal((await put(bad)).status, 400); assert.equal((await put(3, 'telegram:-999')).status, 404);
  s.script((who, n) => `${n}번째`); await s.say('모두 서로, 토론해'); await until(() => s.texts().length === 2); await s.quiet();
  assert.deepEqual(s.texts(), ['[Dots] 1번째', '[Duet] 2번째\n\n2번 주고받았어요. 계속할까요?']);
  await s.say('응', { userId: '9', called: false }); await s.quiet(); await s.say('응', { called: false }); await until(() => s.texts().length === 4); await s.quiet();
  assert.deepEqual(s.texts().slice(2), ['[Dots] 3번째', '[Duet] 4번째\n\n4번 주고받았어요. 계속할까요?']); assert.equal(s.exec[2].origin.references[0].text, 'Duet의 답: 2번째');
  await s.say('그만', { called: false }); await until(() => s.texts().length === 5); assert.equal(s.texts()[4], '멈췄어요.'); assert.equal(s.calls().length, 0); await s.say('응', { called: false }); await s.quiet();
});

test('"그만"과 /중지: 다음 비서로 넘기지 않고, 다시 켜도 이어지지 않는다', async (t) => {
  const s = await setup(t); s.w.fake.hold = () => false; s.w.fake.refuseCancel = true;
  await s.say('도츠 듀엣 서로, 긴 일'); await until(() => s.exec.length === 1);
  const busy = await s.say('모두 서로, 또'); assert.match(busy.at(-1), /아직 주고받고/);
  await s.say('그만해', { called: false }); await until(() => s.texts().includes('멈췄어요.')); s.w.fake.finish('긴 일', '늦은 답'); await nap(300); assert.ok(!s.exec.some((x) => x.assistant === 'duet'));
  s.clear(); s.w.fake.refuseCancel = false; await s.say('모두, 두 번째'); await until(() => s.exec.length >= 1); await s.say('/stop'); await until(() => s.texts().includes('멈췄어요.')); assert.equal(s.calls().length, 0); const n = s.exec.length; await s.w.restart(); await nap(200); assert.equal(s.exec.length, n);
});

test('비서가 물으면 멈추고, 주인의 답은 물은 비서에게 새 의뢰로 간다', async (t) => {
  const s = await setup(t); s.script((who, n) => (n === 1 ? '며칠이 좋으세요?\n[질문]' : n === 2 ? '3일로 짰어요' : '좋아요\n[끝]'));
  await s.say('도츠 듀엣 서로, 여행 계획'); await until(() => s.texts().length === 1); await s.quiet(); assert.deepEqual(s.texts(), ['[Dots] 며칠이 좋으세요?']);
  await s.say('사흘', { userId: '9', called: false }); await s.quiet(); await s.say('3일', { called: false }); await until(() => s.texts().length === 3); await s.quiet();
  assert.equal(s.exec[1].assistant, 'dots'); assert.ok(s.exec[1].text.startsWith('3일\n\n')); assert.equal(s.exec[1].contextId, s.exec[0].contextId);
  assert.deepEqual(s.exec[1].origin.references.map((x) => [x.author, x.text]), [['agent', 'Dots의 답: 며칠이 좋으세요?'], ['person', '여행 계획']]); assert.equal(s.exec[2].assistant, 'duet');
});

test('실패하면 이유 한 줄과 함께 멈추고, 전달을 모르면 다시 보내지 않고 다음 글은 새 대화로 시작한다', async (t) => {
  const s = await setup(t); await s.say('도츠 듀엣 서로, 실패'); await until(() => s.texts().length === 1); await s.quiet(); assert.equal(s.exec.length, 1); assert.equal(s.calls().length, 0);
  s.clear(); await s.say('도츠 듀엣 서로, 모름'); await until(() => s.texts().length === 1); await s.quiet(); assert.match(s.texts()[0], /^\[Dots\].*알 수 없어/); assert.equal(s.exec.length, 1); const old = s.exec[0].contextId;
  s.clear(); await s.say('도츠, 안녕'); await until(() => s.texts().length); assert.equal(s.exec.length, 1); assert.notEqual(s.exec[0].contextId, old);
});

test('429·끊김·사라진 대화: 같은 차례를 두 번 실행하지 않고 이어 간다', async (t) => {
  const s = await setup(t); s.script((who, n) => (n < 3 ? `${n}번째` : '끝냈어요\n[끝]')); let n = 0;
  s.w.fake.fault = (name) => (name === 'SendMessage' ? [429, 'after'][n++] : undefined); await s.say('도츠 듀엣 서로, 이어'); await until(() => s.texts().length === 3, 10_000); await s.quiet();
  assert.equal(s.exec.length, 3); assert.deepEqual(s.texts(), ['[Dots] 1번째', '[Duet] 2번째', '[Dots] 끝냈어요']);
  s.w.fake.fault = null; s.clear(); s.w.fake.contexts.clear(); for (const x of s.w.fake.tasks.values()) x.place = 'gone'; s.script((who) => `${who} 답`); await s.say('모두, 새로'); await until(() => s.texts().length === 2); assert.equal(s.exec.length, 2);
});

test('다시 켜도 이어지고 같은 차례를 두 번 보내지 않는다', async (t) => {
  const s = await setup(t); s.w.fake.hold = (who, text) => false; await s.say('도츠 듀엣 서로, 재시작'); await until(() => s.exec.length === 1);
  await s.w.restart(); s.w.fake.hold = null; s.script(() => '좋아요\n[끝]'); s.w.fake.finish('재시작', '첫 답'); await until(() => s.texts().length === 2); await s.quiet();
  assert.deepEqual(s.texts(), ['[Dots] 첫 답', '[Duet] 좋아요']); assert.equal(s.exec.length, 2);
});

test('시킨 사람이 권한을 잃으면 다음 차례 전에 멈춘다', async (t) => {
  const s = await setup(t); s.w.fake.hold = () => false; await s.say('도츠 듀엣 서로, 권한'); await until(() => s.exec.length === 1);
  s.w.app.store.setSetting('messenger_owners', { telegram: ['2'] }); s.w.fake.finish('권한', '첫 답'); await until(() => s.calls().length === 0); await nap(400); assert.equal(s.exec.length, 1);
});

test('긴 답은 20,000자 안으로 줄여 넘긴다', async (t) => {
  const s = await setup(t); s.script((who, n) => (n === 1 ? '가'.repeat(30_000) : '봤어요\n[끝]')); await s.say('도츠 듀엣 서로, 길게'); await until(() => s.exec.length === 2);
  const x = s.exec[1]; const len = x.text.length + x.origin.references.reduce((a, r) => a + r.text.length, 0); assert.ok(len <= 20_000 && len > 19_900, String(len)); assert.match(x.origin.references[0].text, /뒤는 줄였어요\)$/);
});

test('파일: 받는 비서에게만 가고 못 받는 비서는 한 줄', async (t) => {
  const s = await setup(t, { agents: { dots: 'Dots', duet: '듀엣', pickle: '피클' }, modes: { dots: ['application/pdf'], pickle: ['application/pdf'] } }); s.script((who) => `${who} 답`);
  const file = () => ({ name: '메모.pdf', type: 'application/pdf', size: 2, get: async () => Buffer.from('hi') });
  await s.say('모두, 읽어 줘', { files: [file()] }); await until(() => s.texts().length === 3); await s.quiet();
  assert.deepEqual(s.exec.map((x) => x.assistant).sort(), ['dots', 'pickle'], JSON.stringify(s.texts())); assert.ok(s.exec.every((x) => x.files.length === 1 && x.files[0][2].toString() === 'hi'));
  assert.ok(s.texts().some((x) => /^\[Duet\] .*파일/.test(x))); assert.ok(!s.texts().join().includes('메모'));
  s.clear(); s.script((who, n) => (n === 1 ? '읽었어요' : '저도요\n[끝]')); await s.say('도츠 피클 서로, 살펴봐', { files: [file()] }); await until(() => s.texts().length === 2); assert.deepEqual(s.exec.map((x) => x.files.length), [1, 0]); // 파일은 첫 비서에게만
});

test('봇이 둘이어도 한 번만, 답은 그 비서가 있는 봇에서', async (t) => {
  const s = await setup(t); const { w } = s; const made = w.app.store.saveBot({ platform: 'telegram', botId: 'two', name: '둘째', callNames: [] }); assert.equal(made.http, 200, JSON.stringify(made));
  const two = w.bot('telegram', { botId: 'two' }); await two.say(ROOM, '/status', G); s.bots.push(two); await w.room('duet', `telegram:default:${ROOM}`, false); assert.equal((await w.room('duet', `telegram:two:${ROOM}`)).status, 200); s.clear();
  s.script((who) => `${who} 답`); await Promise.all([s.say('모두, 안녕', { called: false }), two.say(ROOM, '모두, 안녕', { ...G, called: false })]); await until(() => s.texts().length === 2); await s.quiet(); assert.equal(s.exec.length, 2);
  assert.equal(s.exec[0].origin.roomRef, s.exec[1].origin.roomRef); assert.deepEqual([s.b.out.length, two.out.length], [1, 1]);
  s.clear(); s.script((who, n) => (n < 3 ? `${n}` : '끝냄\n[끝]')); await Promise.all([s.say('모두 서로, 토론', { called: false }), two.say(ROOM, '모두 서로, 토론', { ...G, called: false })]); await until(() => s.texts().length === 3); await s.quiet(); assert.equal(s.exec.length, 3);
});

test('이름으로 "모두"·"서로"를 새로 쓸 수 없다', async (t) => {
  const s = await setup(t); const id = (await s.w.assistant('dots')).link.linkId;
  for (const n of ['모두', '서로', 'Everyone', 'each other']) assert.deepEqual([(await s.w.web('PUT', `/v1/assistants/${id}`, { callNames: [n] })).body.error, s.w.app.store.saveBot({ platform: 'telegram', botId: 'x1', name: 'x', callNames: [n] }).code], ['call_name_reserved', 'call_name_reserved']);
});

test('예전 방식으로 이은 계정은 지금처럼 첫 비서가 대표로 답한다', async (t) => {
  const w = await world(t, { start: () => startFakeA2a() }); await w.adopt('itm_test.caller-1'); await w.connect('dots'); await w.connect('duet');
  const b = w.bot(); await b.say(ROOM, '/status', G); for (const id of ['dots', 'duet']) await w.room(id, `telegram:default:${ROOM}`);
  b.out.length = 0; w.fake.executed.length = 0; await b.say(ROOM, '도츠 듀엣, 안녕', G); assert.deepEqual(w.fake.executed.map((x) => x.assistant), ['duet', 'dots']); assert.match(w.fake.executed[1].text, /함께 부른/); assert.equal(b.out.length, 1);
  w.fake.executed.length = 0; await b.say(ROOM, '모두, 안녕', G); assert.equal(w.fake.executed.length, 0);
  const r = await w.call('msg', 'POST', '/v1/assistant-calls', { kind: 'all', members: null, question: 'x', msg: '1' }, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': `telegram:default:${ROOM}`, 'x-ieon-sender': '1' }); assert.ok(r.status >= 400); assert.equal((await w.web('GET', '/v1/assistants')).body.talks.length, 0);
});
