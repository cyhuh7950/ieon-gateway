// F52: 첫 열쇠 등록에서 요청이 겹치거나 순서가 뒤바뀌거나 이어온이 꺼졌다 켜져도, 이미 만든 열쇠를 잃지 않고
// 잇마루에 등록된 지문과 이어온이 실제로 쓰는 열쇠가 같은지 본다. 실제 이어온 서버 + 시험용 잇마루. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const digestOf = (token) => createHash('sha256').update(token.slice(41)).digest('hex');
async function setup(t) {
  const w = await world(t, { start: () => startFakeA2a(), members: ['u_mem'], config: (dir) => {
    for (const d of ['', 'requests', 'results']) mkdirSync(join(dir, 'handover', d), { mode: 0o700 });
    return { itmaruHandoverDir: join(dir, 'handover') };
  } });
  const at = (...p) => join(w.dir, 'handover', ...p);
  const file = (id, content, kind = 'json') => { writeFileSync(at('requests', `.${id}.partial`), JSON.stringify({ v: 1, ...content }), { mode: 0o600 }); renameSync(at('requests', `.${id}.partial`), at('requests', `${id}.${kind}`)); };
  // 잇마루 명령처럼 결과를 읽으면 지운다(같은 번호를 다시 보내 볼 수 있게)
  const answer = async (id) => { const raw = await until(() => existsSync(at('results', `${id}.json`)) && !readdirSync(at('requests')).some((f) => f.startsWith(id)) && readFileSync(at('results', `${id}.json`), 'utf8')); rmSync(at('results', `${id}.json`)); return JSON.parse(raw); };
  const send = (content, id = randomUUID()) => { file(id, content); return answer(id); };
  const create = (id = randomUUID()) => send({ kind: 'create', user: 'u_mem' }, id);
  const activate = (credentialId) => send({ kind: 'activate', user: 'u_mem', credentialId });
  const check = () => send({ kind: 'check', user: 'u_mem' });
  // 잇마루는 호출자의 첫 지문을 한 번만 받는다. 같은 번호·지문을 다시 보내는 것만 같은 등록으로 본다
  const register = ({ credentialId, digest }) => { const [had] = w.fake.prints; if (had) return had[0] === credentialId && had[1] === digest; w.fake.prints.set(credentialId, digest); return true; };
  const as = w.as('u_mem');
  // 등록된 지문 = 저장된 열쇠의 지문 = 실제 요청에 실린 열쇠의 지문
  const matches = async (id) => {
    const from = w.fake.used.length; assert.equal((await as('GET', '/v1/assistants')).body.account.state, 'paired');
    assert.equal((await as('POST', '/v1/assistants', { assistant: 'dots' })).status, 201);
    const conv = await until(async () => { const l = (await as('GET', '/v1/assistants')).body.assistants.find((a) => a.assistant === 'dots').link; return l?.state === 'ready' && l.conversationId; });
    const sent = await as('POST', `/v1/conversations/${conv}/requests`, { question: '안녕' }, { 'idempotency-key': randomUUID() }); assert.equal(sent.status, 202); // 실제 의뢰에도 같은 열쇠가 실린다
    await until(async () => (await as('GET', `/v1/requests/${sent.body.requestId}`)).body.status === 'completed');
    const used = w.fake.used.slice(from).filter((x) => x.token.startsWith('itm_')); assert.ok(used.some((x) => x.name === 'SendMessage'));
    for (const x of used) { assert.equal(x.token.slice(4, 40), id); assert.equal(digestOf(x.token), w.fake.prints.get(id)); }
    const saved = JSON.parse(readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8'));
    assert.equal(digestOf(saved['acct:u_mem'].token), w.fake.prints.get(id)); assert.equal(saved['made:u_mem'], undefined);
    assert.deepEqual(await check(), { v: 1, ok: true, userId: 'u_mem', credentialId: id, pendingId: null });
  };
  return { w, fake: w.fake, as, at, file, answer, send, create, activate, check, register, matches };
}

test('늦게 처리된 앞 요청이 뒤에 만든 대기 열쇠를 지우지 않는다(지문 등록 뒤 도착)', async (t) => {
  const s = await setup(t); const late = randomUUID(); const b = await s.create(); assert.ok(s.register(b));
  const a = await s.create(late); assert.equal(a.ok, true); assert.notEqual(a.digest, b.digest); assert.equal(s.register(a), false);
  assert.equal((await s.check()).pendingId, b.credentialId); // 다시 실행한 명령이 등록된 쪽을 이어서 한다
  assert.equal((await s.activate(a.credentialId)).error, 'key_rejected'); assert.equal((await s.activate(b.credentialId)).ok, true); await s.matches(b.credentialId);
});

test('늦은 요청이 지문을 등록하기 전에 끼어들어도 두 번호 모두 같은 지문을 지킨다', async (t) => {
  const s = await setup(t); const b = await s.create(); const a = await s.create(); const again = await s.create(b.credentialId); assert.deepEqual(again, b);
  assert.ok(s.register(b)); assert.equal((await s.activate(b.credentialId)).ok, true); await s.matches(b.credentialId); assert.notEqual(a.credentialId, b.credentialId);
});

test('잃은 등록 요청이 나중에 잇마루에 닿아도, 그 지문의 열쇠가 남아 있다', async (t) => {
  const s = await setup(t); const first = await s.create(); await s.create(); assert.ok(s.register(first)); // 앞 명령의 등록이 뒤 명령의 만들기보다 늦게 닿음
  assert.equal((await s.check()).pendingId, first.credentialId); assert.equal((await s.activate(first.credentialId)).ok, true); await s.matches(first.credentialId);
});

test('같은 번호의 만들기가 겹치거나 쓰기 시작한 뒤 또 와도 같은 지문이고 열쇠가 바뀌지 않는다', async (t) => {
  const s = await setup(t); const id = randomUUID(); const one = await s.create(id); assert.deepEqual(await s.create(id), one); assert.ok(s.register(one));
  assert.equal((await s.activate(id)).ok, true); assert.deepEqual(await s.create(id), one); assert.equal((await s.activate(id)).ok, true);
  assert.equal((await s.create()).error, 'already_paired'); await s.matches(id);
});

test('쓰기 시작한 뒤 도착한 앞 요청은 거절되고 지금 열쇠가 남는다', async (t) => {
  const s = await setup(t); const b = await s.create(); s.register(b); assert.equal((await s.activate(b.credentialId)).ok, true);
  assert.equal((await s.create()).error, 'already_paired'); await s.matches(b.credentialId);
});

test('앞 요청이 잇마루에 닿지 못해 밀린 사이 뒤 요청이 끝나도 뒤의 열쇠가 남는다', async (t) => {
  const s = await setup(t); const old = await s.create(); s.register(old); await s.activate(old.credentialId);
  let down = true; s.fake.fault = () => (down ? 'before' : null); const late = '00000000-0000-4000-8000-000000000001'; const next = 'ffffffff-ffff-4fff-bfff-fffffffffff1'; s.file(late, { kind: 'create', user: 'u_mem' }); await until(() => existsSync(s.at('requests', `${late}.working`))); await rest(60);
  assert.equal(existsSync(s.at('results', `${late}.json`)), false); s.fake.prints.clear(); s.file(next, { kind: 'create', user: 'u_mem' }); await rest(60); down = false; const b = await s.answer(next); await s.answer(late); // 복구한 새 호출자
  assert.ok(s.register(b)); assert.equal((await s.check()).pendingId, b.credentialId); assert.equal((await s.activate(b.credentialId)).ok, true); await s.matches(b.credentialId);
});

// 꺼진 사이 남은 파일의 처리 순서는 번호 순이라 만든 순서와 상관없다 → 앞뒤 번호를 모두 본다
for (const [name, lateId] of [['먼저', 'ffffffff-ffff-4fff-bfff-ffffffffffff'], ['나중에', '00000000-0000-4000-8000-000000000000']]) test(`꺼졌다 켜진 뒤 남은 앞 요청이 ${name} 처리돼도 등록된 열쇠를 쓴다`, async (t) => {
  const s = await setup(t); const b = await s.create(); s.register(b); const act = randomUUID();
  await s.w.restart(() => { s.file(lateId, { kind: 'create', user: 'u_mem' }, 'working'); s.file(act, { kind: 'activate', user: 'u_mem', credentialId: b.credentialId }); });
  assert.equal((await s.answer(act)).ok, true); await s.answer(lateId); await s.matches(b.credentialId);
  await s.w.restart(); assert.equal((await s.check()).credentialId, b.credentialId);
});

test('만들기·등록·쓰기 사이마다 꺼졌다 켜도 같은 열쇠다', async (t) => {
  const s = await setup(t); const id = randomUUID(); const one = await s.create(id); await s.w.restart(); assert.deepEqual(await s.create(id), one); await s.create(); s.register(one); await s.w.restart();
  assert.equal((await s.check()).pendingId, id); assert.equal((await s.activate(id)).ok, true); await s.w.restart(); assert.deepEqual(await s.create(id), one); await s.matches(id);
});

test('대기 열쇠가 여럿인데 잇마루에 닿지 않으면 추측해 답하지 않고, 닿은 뒤 등록된 쪽을 알린다', async (t) => {
  const s = await setup(t); const b = await s.create(); await s.create(); s.register(b); s.fake.down = true; const id = randomUUID(); s.file(id, { kind: 'check', user: 'u_mem' }); await rest(150);
  assert.equal(existsSync(s.at('results', `${id}.json`)), false); s.fake.down = false; assert.equal((await s.answer(id)).pendingId, b.credentialId);
});

test('등록에 못 쓰게 된 대기 열쇠가 있어도 복구한 호출자에는 새 열쇠로 짝을 맺는다', async (t) => {
  const s = await setup(t); const old = await s.create(); s.register(old); s.fake.prints.clear();
  const b = await s.create(); assert.notEqual(b.credentialId, old.credentialId); assert.ok(s.register(b)); assert.equal((await s.activate(b.credentialId)).ok, true); await s.matches(b.credentialId);
});

test('만들기가 몰려 와도 답한 지문은 모두 지키고, 연결을 끊으면 하나도 남기지 않는다', async (t) => {
  const s = await setup(t); const ids = Array.from({ length: 6 }, () => randomUUID()); for (const id of ids) s.file(id, { kind: 'create', user: 'u_mem' });
  const made = await Promise.all(ids.map((id) => s.answer(id))); for (const [i, m] of made.entries()) assert.deepEqual(await s.create(ids[i]), m);
  assert.equal((await s.as('DELETE', '/v1/assistants/account')).status, 204); assert.ok(!readFileSync(join(s.w.dir, 'itmaru-credentials.json'), 'utf8').includes('itm_'));
  assert.equal((await s.activate(ids[0])).error, 'no_pending_key');
});
