// F52: 잇마루 운영자 명령이 보호 폴더로 넘긴 열쇠를 실행 중인 이어온이 받는다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const OLD = 'itm_test.caller-1'; const NEW = 'itm_test.caller-2';
const bounded = (p) => Promise.race([p, new Promise((_, no) => setTimeout(no, 6000, new Error('timeout')).unref())]);
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, { members = ['u_mem'] } = {}) {
  const log = []; const write = process.stderr.write; process.stderr.write = function (s, ...a) { log.push(String(s)); return write.call(this, s, ...a); }; t.after(() => { process.stderr.write = write; });
  const w = await world(t, { start: () => startFakeA2a(), members, config: (dir) => {
    for (const d of ['', 'requests', 'results']) mkdirSync(join(dir, 'handover', d), { mode: 0o700 });
    return { itmaruHandoverDir: join(dir, 'handover') };
  } });
  const at = (...p) => join(w.dir, 'handover', ...p);
  const put = (id, content, name = `${id}.json`) => { writeFileSync(at('requests', `.${id}.partial`), typeof content === 'string' ? content : JSON.stringify({ v: 1, ...content }), { mode: 0o600 }); renameSync(at('requests', `.${id}.partial`), at('requests', name)); };
  const answer = (id) => until(() => existsSync(at('results', `${id}.json`)) && !readdirSync(at('requests')).length && JSON.parse(readFileSync(at('results', `${id}.json`), 'utf8')));
  const send = (content, id = randomUUID()) => { put(id, content); return answer(id); };
  const give = (user, token, credentialId = randomUUID()) => { put(credentialId, { kind: 'key', user, credentialId, token }); return credentialId; };
  const account = async (who = w.web) => (await who('GET', '/v1/assistants')).body.account;
  return { ...w, w, at, put, answer, send, give, account, log, fake: w.fake };
}

test('확인·처음 짝맺기·교체: 약속한 결과를 쓰고 요청 파일을 지운다', async (t) => {
  const s = await setup(t); const { w } = s;
  assert.deepEqual(await s.send({ kind: 'check', user: 'u_mem', credentialIds: [] }), { v: 1, ok: true, userId: 'u_mem', credentialId: null });
  const first = s.give('u_mem', OLD); assert.deepEqual(await s.answer(first), { v: 1, ok: true, userId: 'u_mem', cards: 3 });
  assert.equal((await s.account(w.as('u_mem'))).state, 'paired'); assert.equal((await s.account()).state, 'none');
  assert.equal((await s.send({ kind: 'check', user: 'u_mem', credentialIds: [first] })).credentialId, first);
  s.fake.tokens.add(NEW); const second = s.give('u_mem', NEW); assert.equal((await s.answer(second)).ok, true); s.fake.tokens.delete(OLD);
  assert.equal((await s.send({ kind: 'check', user: 'u_mem', credentialIds: [first, second] })).credentialId, second);
  const admin = s.give('admin', NEW); assert.deepEqual([(await s.answer(admin)).userId, (await s.account()).state], ['u_sinsan', 'paired']);
});

test('같은 호출자의 열쇠를 다른 사람이 쓰고 있으면 알린다', async (t) => {
  const s = await setup(t); const mine = s.give('u_mem', OLD); await s.answer(mine);
  assert.deepEqual(await s.send({ kind: 'check', user: 'admin', credentialIds: [mine] }), { v: 1, ok: false, error: 'caller_in_use' });
  assert.equal((await s.send({ kind: 'check', user: 'admin', credentialIds: [randomUUID()] })).ok, true);
});

test('끊긴 가입자가 쓰던 호출자도 다른 사람에게 주지 않는다', async (t) => {
  const s = await setup(t); const mine = s.give('u_mem', OLD); await s.answer(mine); s.w.app.store.assistants.saveAccount('u_mem', { state: 'revoked' });
  assert.equal((await s.send({ kind: 'check', user: 'admin', credentialIds: [mine] })).error, 'caller_in_use');
  assert.deepEqual(await s.send({ kind: 'check', user: 'u_mem', credentialIds: [mine] }), { v: 1, ok: true, userId: 'u_mem', credentialId: null });
});

test('없는 가입자·승인 전 가입자·거절된 열쇠는 실패 결과를 쓰고 옛 열쇠가 그대로다', async (t) => {
  const s = await setup(t); const { w } = s; w.app.store.addUser('u_wait', 'wait@example.com', 'x');
  for (const user of ['u_none', 'u_wait', 'u_sinsan']) {
    assert.deepEqual(await s.send({ kind: 'check', user, credentialIds: [] }), { v: 1, ok: false, error: 'user_not_found' });
    assert.equal((await s.answer(s.give(user, OLD))).error, 'user_not_found');
  }
  const first = s.give('u_mem', OLD); await s.answer(first);
  assert.deepEqual(await s.answer(s.give('u_mem', 'itm_wrong.token-000')), { v: 1, ok: false, error: 'key_rejected' });
  assert.equal((await s.send({ kind: 'check', user: 'u_mem', credentialIds: [first] })).credentialId, first); assert.equal((await s.account(w.as('u_mem'))).state, 'paired');
});

test('잇마루에 잠깐 닿지 않으면 기다렸다가 끝낸다', async (t) => {
  const s = await setup(t); s.fake.down = true; const id = s.give('u_mem', OLD); await rest(200);
  assert.equal(existsSync(s.at('results', `${id}.json`)), false); s.fake.down = false; assert.equal((await s.answer(id)).ok, true);
});

test('가져간 직후에 꺼졌다 켜져도 결과가 하나 나오고 파일이 남지 않는다', async (t) => {
  const s = await setup(t); let hit; const reached = new Promise((r) => { hit = r; }); let held = true;
  s.fake.gate = async (n) => { if (held && n === 'GET /a2a/cards') { hit(); await until(() => !held); } };
  const id = s.give('u_mem', OLD); await bounded(reached); assert.deepEqual(readdirSync(s.at('requests')), [`${id}.working`]);
  await s.w.restart(); held = false;
  assert.equal((await s.answer(id)).ok, true); assert.deepEqual(readdirSync(s.at('results')), [`${id}.json`]);
});

test('저장한 직후, 옛 열쇠의 요청을 기다리다 꺼졌다 켜져도 이어서 끝낸다', async (t) => {
  const s = await setup(t); const { w } = s; await s.answer(s.give('admin', OLD)); await w.connect('dots'); s.fake.tokens.add(NEW);
  let hit; const reached = new Promise((r) => { hit = r; }); let held = true;
  s.fake.gate = async (n, b, token) => { if (held && n === 'SendMessage' && token === OLD) { hit(); await until(() => !held); } };
  const ask = await w.send((await w.assistant('dots')).link.conversationId, '천천히'); await bounded(reached);
  const id = s.give('admin', NEW); await until(() => readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8').includes(NEW)); await rest(100);
  assert.equal(existsSync(s.at('results', `${id}.json`)), false); assert.deepEqual(readdirSync(s.at('requests')), [`${id}.working`]);
  await w.restart(); held = false; assert.equal((await s.answer(id)).ok, true);
  assert.equal((await w.status(ask, 'completed')).answer, 'Dots#1: 천천히'); assert.equal(s.fake.executed.filter((e) => e.text === '천천히').length, 1);
});

test('틀린 파일은 열쇠를 바꾸지 않고, 기록과 결과에 열쇠 원문이 없다', async (t) => {
  const s = await setup(t); const { w } = s; const first = s.give('u_mem', OLD); await s.answer(first); s.fake.tokens.add(NEW);
  const bad = async (content, id = randomUUID()) => { s.put(id, content); assert.deepEqual(await s.answer(id), { v: 1, ok: false, error: 'bad_request' }); };
  await bad('{"v":1,'); await bad('null'); await bad({ kind: 'other', user: 'u_mem' }); await bad({ v: 2, kind: 'check', user: 'u_mem', credentialIds: [] });
  await bad({ kind: 'key', user: 'u_mem', credentialId: randomUUID(), token: NEW }); // 파일 이름과 번호가 다름
  await bad({ kind: 'check', user: 'u_mem', credentialIds: [], pad: 'x'.repeat(70_000) });
  s.put(randomUUID(), { kind: 'key', user: 'u_mem', credentialId: first, token: NEW }, 'wrong-name.json'); await rest(100);
  assert.deepEqual(readdirSync(s.at('requests')), ['wrong-name.json']);
  const db = readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8'); assert.ok(db.includes(OLD) && !db.includes(NEW));
  const out = s.log.join('') + readdirSync(s.at('results')).map((f) => readFileSync(s.at('results', f), 'utf8')).join('');
  assert.ok(out.includes('itmaru_handover')); assert.ok(!out.includes(OLD) && !out.includes(NEW));
});

test('심볼릭 링크와 남이 볼 수 있는 폴더는 처리하지 않는다', { skip: process.platform === 'win32' && 'Windows에는 권한 비트가 없다' }, async (t) => {
  const s = await setup(t); const id = randomUUID(); const real = join(s.w.dir, 'elsewhere.json');
  writeFileSync(real, JSON.stringify({ v: 1, kind: 'key', user: 'u_mem', credentialId: id, token: OLD }), { mode: 0o600 }); symlinkSync(real, s.at('requests', `${id}.json`));
  assert.equal((await s.answer(id)).error, 'bad_request'); assert.ok(existsSync(real)); assert.equal((await s.account(s.w.as('u_mem'))).state, 'none');
  chmodSync(s.at('requests'), 0o750); const next = s.give('u_mem', OLD); await rest(200);
  assert.deepEqual(readdirSync(s.at('requests')), [`${next}.json`]); assert.equal(s.log.filter((l) => l.includes('handover_folder')).length, 1);
  chmodSync(s.at('requests'), 0o700); assert.equal((await s.answer(next)).ok, true);
});
