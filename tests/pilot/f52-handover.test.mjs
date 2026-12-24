// F52: 잇마루 운영자 명령이 보호 폴더로 이어온에 시키는 일. 열쇠는 이어온이 만들고 원문은 폴더·결과·기록을 지나지 않는다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const HAND = 'itm_test.caller-1';
const bounded = (p) => Promise.race([p, new Promise((_, no) => setTimeout(no, 6000, new Error('timeout')).unref())]);
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { members = ['u_mem'], timing } = {}) {
  const log = []; const write = process.stderr.write; process.stderr.write = function (s, ...a) { log.push(String(s)); return write.call(this, s, ...a); }; t.after(() => { process.stderr.write = write; });
  const w = await world(t, { start: () => startFakeA2a(), members, timing, config: (dir) => {
    for (const d of ['', 'requests', 'results']) mkdirSync(join(dir, 'handover', d), { mode: 0o700 });
    return { itmaruHandoverDir: join(dir, 'handover') };
  } });
  const at = (...p) => join(w.dir, 'handover', ...p); const answers = [];
  const put = (id, content, name = `${id}.json`) => { writeFileSync(at('requests', `.${id}.partial`), typeof content === 'string' ? content : JSON.stringify({ v: 1, ...content }), { mode: 0o600 }); renameSync(at('requests', `.${id}.partial`), at('requests', name)); };
  const answer = async (id) => { const raw = await until(() => existsSync(at('results', `${id}.json`)) && !readdirSync(at('requests')).some((f) => f.startsWith(id)) && readFileSync(at('results', `${id}.json`), 'utf8')); answers.push(raw); return JSON.parse(raw); };
  const send = (content, id = randomUUID()) => { put(id, content); return answer(id); };
  const check = (user) => send({ kind: 'check', user });
  // 운영자 명령이 하는 차례: 만들게 하고, 지문을 잇마루에 등록하고, 쓰게 한다
  const create = (user, id = randomUUID()) => send({ kind: 'create', user }, id);
  const activate = (user, credentialId) => send({ kind: 'activate', user, credentialId });
  const pair = async (user) => { const made = await create(user); assert.equal(made.ok, true, made.error); w.fake.prints.set(made.credentialId, made.digest); assert.equal((await activate(user, made.credentialId)).ok, true); return made.credentialId; };
  const rotate = (user, id = randomUUID()) => { put(id, { kind: 'rotate', user }); return id; };
  const account = async (who = w.web) => (await who('GET', '/v1/assistants')).body.account;
  const kept = () => readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8');
  return { ...w, w, at, put, answer, send, check, create, activate, pair, rotate, account, kept, log, answers, fake: w.fake };
}
const convOf = async (w) => (await w.assistant('dots')).link.conversationId;
const tokenIn = (s, id) => new RegExp(`itm_${id}\\.[\\w-]{43}`).exec(s.kept())?.[0] ?? null;

test('첫 짝맺기: 이어온이 열쇠를 만들어 지문만 알리고, 등록된 뒤에 쓰기 시작한다', async (t) => {
  const s = await setup(t); const { w } = s;
  assert.deepEqual(await s.check('u_mem'), { v: 1, ok: true, userId: 'u_mem', credentialId: null, pendingId: null });
  const id = randomUUID(); const made = await s.create('u_mem', id);
  assert.deepEqual(Object.keys(made).sort(), ['credentialId', 'digest', 'ok', 'userId', 'v']); assert.equal(made.credentialId, id); assert.match(made.digest, /^[0-9a-f]{64}$/);
  assert.equal((await s.check('u_mem')).pendingId, id); assert.equal((await s.account(w.as('u_mem'))).state, 'none');
  // 등록 전에 쓰라고 하면 거절하되 만들어 둔 열쇠는 그대로다
  assert.equal((await s.activate('u_mem', id)).error, 'key_rejected'); s.fake.prints.set(id, made.digest);
  assert.deepEqual(await s.activate('u_mem', id), { v: 1, ok: true, userId: 'u_mem', cards: 3 }); assert.deepEqual(await s.activate('u_mem', id), { v: 1, ok: true, userId: 'u_mem', cards: 3 });
  assert.deepEqual(await s.check('u_mem'), { v: 1, ok: true, userId: 'u_mem', credentialId: id, pendingId: null });
  const a = await s.account(w.as('u_mem')); assert.equal(a.state, 'paired'); assert.equal(a.keyEvent.kind, 'registered'); assert.equal((await s.account()).state, 'none');
  assert.equal((await s.activate('u_mem', randomUUID())).error, 'no_pending_key');
});

test('같은 번호로 다시 시키면 같은 지문이고, 살아 있는 열쇠가 있으면 새로 만들지 않는다', async (t) => {
  const s = await setup(t); const id = randomUUID(); const one = await s.create('u_mem', id); const two = await s.create('u_mem', id); assert.deepEqual(one, two);
  const first = await s.pair('u_mem'); assert.equal((await s.create('u_mem')).error, 'already_paired'); assert.equal((await s.check('u_mem')).credentialId, first);
  await s.w.adopt(HAND); assert.equal((await s.create('admin')).error, 'already_paired');
});

test('교체: 이어온이 지금 열쇠로 스스로 바꾸고, 대화가 이어지며 옛 열쇠는 더 쓰지 않는다', async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('admin'); const conv = (await w.connect('dots')) && await convOf(w); await w.ask(conv, '하나'); const old = tokenIn(s, first);
  s.fake.moved = 2; const id = s.rotate('admin'); assert.deepEqual(await s.answer(id), { v: 1, ok: true, userId: 'u_sinsan', movedTasks: 2 });
  assert.equal(s.fake.prints.has(first), false); assert.ok(!s.kept().includes(old)); assert.ok(tokenIn(s, id)); assert.equal((await s.check('admin')).credentialId, id);
  const n = s.fake.used.length; assert.equal((await w.ask(conv, '둘')).answer, 'Dots#2: 둘'); assert.ok(s.fake.used.slice(n).every((x) => x.token === tokenIn(s, id)));
  const a = await s.account(); assert.equal(a.state, 'paired'); assert.equal(a.keyEvent.kind, 'replaced');
  assert.equal((await s.answer(s.rotate('u_mem'))).error, 'not_paired');
});

test('교체는 나가 있던 요청이 끝난 뒤에 하고, 그사이 새 요청은 기다렸다가 새 열쇠로 간다', async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('admin'); await w.connect('dots'); await w.connect('duet'); const old = tokenIn(s, first);
  let hit; const reached = new Promise((r) => { hit = r; }); let held = true;
  s.fake.gate = async (n, b) => { if (held && n === 'SendMessage' && /천천히/.test(b.params.message.parts[0].text)) { hit(); await until(() => !held); } };
  const slow = await w.send(await convOf(w), '천천히'); await bounded(reached); const id = s.rotate('admin'); await until(() => tokenIn(s, id)); await rest(80);
  const next = await w.send((await w.assistant('duet')).link.conversationId, '다음'); await rest(120);
  assert.ok(!s.fake.calls.includes('POST /a2a/key')); assert.ok(!s.fake.executed.some((e) => e.text === '다음')); held = false; assert.equal((await s.answer(id)).ok, true);
  assert.equal((await w.status(slow, 'completed')).answer, 'Dots#1: 천천히'); await w.status(next, 'completed');
  const sent = s.fake.used.filter((x) => x.name === 'SendMessage'); assert.equal(sent.find((x) => /천천히/.test(JSON.stringify(x.body))).token, old); assert.deepEqual(sent.filter((x) => /다음/.test(JSON.stringify(x.body))).map((x) => x.token), [tokenIn(s, id)]);
});

for (const [name, when] of [['잇마루가 바꾸기 전에', 'before'], ['잇마루가 바꾼 뒤 답이 사라지고', 'after']]) test(`교체 도중 ${name} 끊기고 이어온까지 껐다 켜도 끝까지 간다`, async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('admin'); await w.connect('dots'); const conv = await convOf(w); await w.ask(conv, '하나');
  let cut = true; s.fake.fault = (n) => (cut && n === 'POST /a2a/key' ? when : null); s.fake.lose = () => cut && s.fake.calls.includes('POST /a2a/key');
  const id = s.rotate('admin'); await until(() => s.fake.calls.includes('POST /a2a/key')); await rest(80); assert.equal(s.fake.prints.has(first), when === 'before');
  await w.restart(); await rest(80); assert.equal((await s.account()).state, 'paired'); cut = false;
  assert.equal((await s.answer(id)).ok, true); assert.equal((await s.check('admin')).credentialId, id); assert.equal((await w.ask(conv, '둘')).answer, 'Dots#2: 둘');
  assert.equal((await s.account()).keyEvent.kind, 'replaced'); assert.equal([...s.fake.prints.keys()].join(), id);
});

test('교체를 시킨 파일이 없어져도 시작한 교체는 스스로 마친다', async (t) => {
  const s = await setup(t); const { w } = s; await s.pair('admin'); s.fake.fault = (n) => (n === 'POST /a2a/key' ? 'after' : null); s.fake.lose = () => s.fake.calls.includes('POST /a2a/key');
  const id = s.rotate('admin'); await until(() => s.fake.calls.includes('POST /a2a/key')); await w.restart(() => { for (const f of readdirSync(s.at('requests'))) renameSync(s.at('requests', f), join(w.dir, 'gone')); });
  s.fake.fault = null; s.fake.lose = null; await until(async () => (await s.check('admin')).credentialId === id); assert.equal((await s.account()).state, 'paired');
});

test('잇마루가 분명히 거절하면 지금 열쇠를 그대로 쓰고, 둘 다 못 쓰면 끊긴 것으로 알린다', async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('admin'); await w.connect('dots'); s.fake.refuseKey = 409;
  assert.equal((await s.answer(s.rotate('admin'))).error, 'itmaru_rejected'); assert.equal((await s.check('admin')).credentialId, first); assert.equal((await w.ask(await convOf(w), '하나')).status, 'completed');
  s.fake.refuseKey = null; s.fake.prints.delete(first); assert.equal((await s.answer(s.rotate('admin'))).error, 'key_lost');
  const a = await s.account(); assert.deepEqual([a.state, a.error], ['revoked', 'itmaru_key_revoked']); assert.equal((await s.check('admin')).credentialId, null);
});

// 중간 서버가 잠깐 낸 답(404·403·408)은 열쇠가 못 쓰게 됐다는 증거가 아니다
for (const status of [404, 403, 408]) test(`교체가 잇마루에 닿았는데 ${status}가 돌아오고 한동안 그래도 새 열쇠를 버리지 않는다`, async (t) => {
  const s = await setup(t); await s.pair('u_mem'); let odd = true; s.fake.fault = (n) => (odd && (n === 'POST /a2a/key' || (n === 'GET /a2a/cards' && s.fake.calls.includes('POST /a2a/key'))) ? status : null);
  const id = s.rotate('u_mem'); await until(() => s.fake.prints.has(id)); await rest(200); assert.ok(tokenIn(s, id)); odd = false;
  assert.equal((await s.answer(id)).ok, true); assert.equal((await s.check('u_mem')).credentialId, id); assert.equal((await s.account(s.w.as('u_mem'))).state, 'paired');
});

const hold = (s, name) => { let hit = false; let held = true; s.fake.gate = async (n) => { if (held && n === name) { hit = true; await until(() => !held); } }; return { reached: () => until(() => hit), let: () => { held = false; } }; };
test('바꾸는 도중에 본인이 연결을 끊으면 되살리지 않는다', async (t) => {
  const s = await setup(t); const who = s.w.as('u_mem'); await s.pair('u_mem'); const gate = hold(s, 'POST /a2a/key');
  const id = s.rotate('u_mem'); await gate.reached(); assert.equal((await who('DELETE', '/v1/assistants/account')).status, 204); gate.let();
  assert.equal((await s.answer(id)).error, 'key_changed'); await rest(80); assert.equal((await s.account(who)).state, 'none'); assert.ok(!s.kept().includes('itm_'));
});

test('쓰기 시작하는 도중에 본인이 연결을 끊으면 되살리지 않는다', async (t) => {
  const s = await setup(t); const who = s.w.as('u_mem'); const made = await s.create('u_mem'); s.fake.prints.set(made.credentialId, made.digest); const gate = hold(s, 'GET /a2a/cards');
  const id = randomUUID(); s.put(id, { kind: 'activate', user: 'u_mem', credentialId: made.credentialId }); await gate.reached(); await who('DELETE', '/v1/assistants/account'); gate.let();
  assert.equal((await s.answer(id)).error, 'no_pending_key'); await rest(80); assert.equal((await s.account(who)).state, 'none'); assert.ok(!s.kept().includes('itm_'));
});

test('바꾸는 도중에 관리자가 다른 열쇠를 넣으면 그 열쇠가 남는다', async (t) => {
  const s = await setup(t); await s.pair('admin'); const gate = hold(s, 'POST /a2a/key'); const id = s.rotate('admin'); await gate.reached();
  assert.equal((await s.w.adopt(HAND)).status, 200); gate.let(); assert.equal((await s.answer(id)).error, 'key_changed'); await rest(80); assert.ok(s.kept().includes(HAND)); assert.equal(tokenIn(s, id), null);
});

test('짝을 먼저 맺고 비서가 나중에 등록돼도 전에 쓰던 연결이 확인 의뢰 없이 살아난다', async (t) => {
  const s = await setup(t, { timing: { catalogMs: 60 } }); const { w } = s; const first = await s.pair('admin'); await w.connect('dots'); const conv = await convOf(w);
  s.fake.prints.delete(first); await until(async () => (await s.account(w.web)).state === 'revoked'); const agents = [...s.fake.agents]; s.fake.agents.clear(); s.fake.contexts.clear(); s.fake.tasks.clear(); const n = s.fake.executed.length;
  await s.pair('admin'); assert.deepEqual([(await w.assistant('dots')).link.state, (await w.assistant('dots')).link.error], ['failed', 'assistant_not_registered']);
  for (const [id, a] of agents) s.fake.agents.set(id, a); await until(async () => (await w.assistant('dots')).link.state === 'ready'); assert.equal(s.fake.executed.length, n); assert.equal((await w.ask(conv, '새로')).answer, 'Dots#1: 새로');
});

test('짝을 맺은 직후 등록된 비서도 바로 연결된다(짝맺을 때 읽은 빈 목록을 믿지 않는다)', async (t) => {
  const s = await setup(t); const agents = [...s.fake.agents]; s.fake.agents.clear(); await s.pair('admin'); for (const [id, a] of agents) s.fake.agents.set(id, a);
  await s.w.connect('dots'); assert.equal((await s.w.assistant('dots')).link.state, 'ready');
});

test('복구 뒤 새 호출자로 짝맺으면 연결은 남고 지난 대화를 잇지 않는다', async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('admin'); await w.connect('dots'); const conv = await convOf(w); await w.ask(conv, '하나');
  s.fake.prints.delete(first); assert.equal((await w.ask(conv, '끊김')).status, 'failed'); s.fake.contexts.clear(); s.fake.tasks.clear(); // 새 호출자에게는 지난 업무가 없다
  const n = s.fake.executed.length; await s.pair('admin'); assert.equal((await s.account()).keyEvent.kind, 'recovered'); assert.equal((await w.assistant('dots')).link.state, 'ready'); assert.equal(s.fake.executed.length, n);
  assert.equal((await w.ask(conv, '새로')).answer, 'Dots#1: 새로');
});

test('열쇠가 등록·교체되면 그 사람의 메신저 개인 방에 한 번 알리고, 다시 켜도 두 번 보내지 않는다', async (t) => {
  const s = await setup(t); const { w } = s; let b = w.bot(); await b.say(1, '/sessions'); await b.say(-100, '안녕', { isGroup: true });
  const told = () => b.out.filter((x) => /열쇠/.test(x.text)); await s.pair('admin'); await s.pair('u_mem'); await b.bridge.deliverAssistants(); await b.bridge.deliverAssistants();
  assert.deepEqual(told().map((x) => x.chat), ['1']); assert.match(told()[0].text, /본인이 부탁한 일이 아니면/);
  await s.answer(s.rotate('admin')); await w.restart(); b = w.bot('telegram', { roomStore: b.roomStore }); await b.bridge.deliverAssistants(); await b.bridge.deliverAssistants(); assert.equal(told().length, 1); assert.match(told()[0].text, /바꿨습니다/);
});

test('열쇠를 등록할 때 아는 개인 방이 없었으면, 본인이 봇의 개인 방에 처음 글을 쓴 뒤 마지막 일만 한 번 알린다', async (t) => {
  const s = await setup(t); const { w } = s; await s.pair('u_mem'); await s.pair('admin'); await s.answer(s.rotate('admin')); let b = w.bot();
  const told = () => b.out.filter((x) => /열쇠/.test(x.text)); const deliver = async () => { await b.bridge.deliverAssistants(); await b.bridge.deliverAssistants(); };
  await deliver(); await b.say(-100, '안녕', { isGroup: true }); await deliver(); assert.deepEqual(told(), []); // 단체방에는 알리지 않는다
  await b.say(1, '/sessions'); await deliver(); assert.deepEqual(told().map((x) => x.chat), ['1']); assert.match(told()[0].text, /바꿨습니다/);
  await b.say(1, '/sessions'); await deliver(); assert.equal(told().length, 1);
  await w.restart(); b = w.bot('telegram', { roomStore: b.roomStore }); await b.say(1, '/sessions'); await deliver(); assert.deepEqual(told(), []);
  b = w.bot('slack'); await b.say(1, '/sessions'); await deliver(); assert.equal(told().length, 1); // 나중에 쓰기 시작한 다른 봇에도 한 번
});

test('늦은 열쇠 알림: 7일이 지난 일, 다른 사람의 방, 같은 봇의 두 번째 방에는 보내지 않는다', async (t) => {
  const s = await setup(t); const A = s.w.app.store.assistants; const see = (roomKey, userId, byOwner = true) => { const [platform, botId] = roomKey.split(':'); A.sawRoom({ roomKey, userId, platform, botId, kind: 'dm', title: null, byOwner }); };
  const due = (bot) => A.dueKeyNotices(`${bot}:`).map((x) => `${x.roomKey} ${x.keyEvent}`); await s.pair('admin');
  see('telegram:a:1', 'u_mem'); see('telegram:a:2', 'u_sinsan', false); assert.deepEqual(due('telegram:a'), []);
  see('telegram:a:3', 'u_sinsan'); see('telegram:a:4', 'u_sinsan'); see('telegram:a:3', 'u_sinsan'); assert.deepEqual(due('telegram:a'), ['telegram:a:3 registered']);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * 86_400_000 }); see('telegram:b:3', 'u_sinsan'); assert.deepEqual(due('telegram:b'), []); assert.deepEqual(due('telegram:a'), []);
});

test('없는 가입자·승인 전 가입자는 아무것도 만들지 않는다', async (t) => {
  const s = await setup(t); s.w.app.store.addUser('u_wait', 'wait@example.com', 'x');
  for (const user of ['u_none', 'u_wait', 'u_sinsan']) for (const kind of ['check', 'create', 'rotate']) assert.deepEqual(await s.send({ kind, user }), { v: 1, ok: false, error: 'user_not_found' });
  assert.equal(existsSync(join(s.w.dir, 'itmaru-credentials.json')), false);
});

test('잇마루에 잠깐 닿지 않으면 기다렸다가 끝내고, 가져간 직후 꺼졌다 켜져도 결과가 하나다', async (t) => {
  const s = await setup(t); const made = await s.create('u_mem'); s.fake.prints.set(made.credentialId, made.digest); s.fake.down = true; const id = randomUUID(); s.put(id, { kind: 'activate', user: 'u_mem', credentialId: made.credentialId }); await rest(200);
  assert.deepEqual(readdirSync(s.at('requests')), [`${id}.working`]); await s.w.restart(); s.fake.down = false; assert.equal((await s.answer(id)).ok, true); assert.ok(readdirSync(s.at('results')).includes(`${id}.json`));
});

test('틀린 파일은 아무것도 바꾸지 않고, 결과·기록·화면에 열쇠 원문이 없다', async (t) => {
  const s = await setup(t); const { w } = s; const first = await s.pair('u_mem'); const old = tokenIn(s, first);
  const bad = async (content, id = randomUUID()) => { s.put(id, content); assert.deepEqual(await s.answer(id), { v: 1, ok: false, error: 'bad_request' }); };
  await bad('{"v":1,'); await bad('null'); await bad({ kind: 'other', user: 'u_mem' }); await bad({ v: 2, kind: 'check', user: 'u_mem' });
  await bad({ kind: 'activate', user: 'u_mem' }); await bad({ kind: 'check', user: 'u_mem', pad: 'x'.repeat(70_000) });
  { const id = randomUUID(); await bad({ kind: 'key', user: 'u_mem', credentialId: id, token: HAND }, id); } // 남이 만든 열쇠는 받지 않는다
  s.put(randomUUID(), { kind: 'rotate', user: 'u_mem' }, 'wrong-name.json'); await rest(100);
  assert.deepEqual(readdirSync(s.at('requests')), ['wrong-name.json']); assert.equal(tokenIn(s, first), old);
  const id = s.rotate('u_mem'); assert.equal((await s.answer(id)).ok, true); const now = tokenIn(s, id);
  const out = s.log.join('') + s.answers.join('') + JSON.stringify((await w.as('u_mem')('GET', '/v1/assistants')).body); assert.ok(out.includes('itmaru_handover'));
  for (const token of [old, now]) assert.ok(!out.includes(token.slice(41)));
});

test('심볼릭 링크와 남이 볼 수 있는 폴더는 처리하지 않는다', { skip: process.platform === 'win32' && 'Windows에는 권한 비트가 없다' }, async (t) => {
  const s = await setup(t); const id = randomUUID(); const real = join(s.w.dir, 'elsewhere.json');
  writeFileSync(real, JSON.stringify({ v: 1, kind: 'create', user: 'u_mem' }), { mode: 0o600 }); symlinkSync(real, s.at('requests', `${id}.json`));
  assert.equal((await s.answer(id)).error, 'bad_request'); assert.ok(existsSync(real)); assert.equal((await s.check('u_mem')).pendingId, null);
  chmodSync(s.at('requests'), 0o750); const next = randomUUID(); s.put(next, { kind: 'create', user: 'u_mem' }); await rest(200);
  assert.deepEqual(readdirSync(s.at('requests')), [`${next}.json`]); assert.equal(s.log.filter((l) => l.includes('handover_folder')).length, 1);
  chmodSync(s.at('requests'), 0o700); assert.equal((await s.answer(next)).ok, true);
});
