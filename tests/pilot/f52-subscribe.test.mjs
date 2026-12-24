// F52-g: 비서가 끝낸 순간 잇마루가 알려 준다(A2A SubscribeToTask). 알림은 신호로만 쓰고 결과는 GetTask로 읽는다. 조회 간격을 5초로 두어 알림 없이는 통과할 수 없다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const still = (ms) => new Promise((r) => setTimeout(r, ms));
const SLOW = { pollMs: 5000, pollMaxMs: 5000, livePollMs: 60_000, subIdleMs: 2000, retryMs: 300, retryMaxMs: 300 };
async function setup(t, { timing, streaming = true, config } = {}) {
  const w = await world(t, { start: async () => Object.assign(await startFakeA2a(), { streaming }), timing: { ...SLOW, ...timing }, config });
  await w.adopt('itm_test.caller-1'); await w.connect('dots');
  const conv = (await w.assistant('dots')).link.conversationId; const n = (name) => w.fake.calls.filter((x) => x === name).length;
  const slow = async (word) => { const id = await w.send(conv, `느리게 ${word}`); await w.status(id, 'running'); return id; };
  const quick = async (id, word, ms = 1000) => { const at = Date.now(); w.fake.finish(word, `답 ${word}`); const r = await w.status(id, 'completed'); assert.equal(r.answer, `답 ${word}`); assert.ok(Date.now() - at < ms, `${Date.now() - at}ms`); };
  return { w, conv, n, slow, quick, open: () => until(() => w.fake.streams.size > 0), shut: () => until(() => w.fake.streams.size === 0) };
}

test('끝난 순간 답이 한 번 오고, 기다리는 동안 거의 묻지 않으며, 끝나면 알림을 닫는다', async (t) => {
  const s = await setup(t, { timing: { pollMs: 40, pollMaxMs: 40 } }); const b = s.w.bot('telegram', { waitMs: 20_000 }); await b.say(1, '/sessions'); await s.w.room('dots', 'telegram:default:1');
  const p = b.say(1, '느리게 하나'); await s.open(); await still(200); const n = s.n('GetTask'); await still(600); assert.ok(s.n('GetTask') - n <= 1, `예비 조회 ${s.n('GetTask') - n}`);
  const at = Date.now(); s.w.fake.finish('하나', '끝'); assert.deepEqual(await p, ['끝']); assert.ok(Date.now() - at < 1000); await s.shut(); await still(200);
  assert.deepEqual(b.out.filter((x) => x.text === '끝').length, 1); assert.equal(s.w.fake.subs, 1); assert.equal(s.w.fake.executed.filter((x) => /하나/.test(x.text)).length, 1);
});

test('카드가 지원을 밝히지 않으면 열지 않고, 카드가 바뀌면 따라간다', async (t) => {
  const s = await setup(t, { streaming: false, timing: { pollMs: 40, pollMaxMs: 40, healthMs: 100 } }); await s.quick(await s.slow('하나'), '하나'); assert.equal(s.w.fake.subs, 0);
  s.w.fake.streaming = true; await still(400); const two = await s.slow('둘'); await s.open(); await s.quick(two, '둘');
  s.w.fake.streaming = false; await still(400); const n = s.w.fake.subs; await s.quick(await s.slow('셋'), '셋'); assert.equal(s.w.fake.subs, n);
});

test('여는 사이에 끝난 일도 놓치지 않는다', async (t) => {
  const s = await setup(t); s.w.fake.gate = async (name) => { if (name === 'SubscribeToTask') s.w.fake.finish('하나', '답 하나'); };
  const at = Date.now(); const id = await s.w.send(s.conv, '느리게 하나'); assert.equal((await s.w.status(id, 'completed')).answer, '답 하나'); assert.ok(Date.now() - at < 1500);
});

test('비서 앱의 승인을 기다리는 것과 풀린 것도 바로 안다. 결과 모름은 그대로 결과 모름이다', async (t) => {
  const s = await setup(t); const id = await s.slow('하나'); await s.open(); const waiting = async () => (await s.w.web('GET', `/v1/requests/${id}`)).body.waiting ?? null;
  s.w.fake.move('하나', 'AUTH_REQUIRED'); await until(async () => await waiting() === 'approval', 1500); s.w.fake.move('하나', 'WORKING'); await until(async () => await waiting() === null, 1500); await s.quick(id, '하나');
  const two = await s.slow('둘'); await s.open(); s.w.fake.move('둘', 'UNSPECIFIED'); assert.equal((await s.w.status(two, 'unknown')).errorCode, 'assistant_outcome_unknown');
});

for (const [fault, name] of [[429, '한도'], [500, '오류'], [401, '거절'], [404, '없음'], ['silent', '아무것도 안 옴'], ['mute', '첫 이벤트 뒤 멈춤'], ['close', '바로 끊음']]) {
  test(`알림이 안 되면(${name}) 지금처럼 물어서 답을 받고, 몰아서 다시 열지 않으며, 열쇠를 끊지 않는다`, async (t) => {
    const s = await setup(t, { timing: { pollMs: 60, pollMaxMs: 60, subIdleMs: 150, livePollMs: 60_000 } }); s.w.fake.subFault = fault;
    const id = await s.slow('하나'); await still(900); assert.ok(s.w.fake.subs >= 1 && s.w.fake.subs <= 7, `다시 열기 ${s.w.fake.subs}`); assert.ok(s.n('GetTask') >= 3, `조회 ${s.n('GetTask')}`);
    await s.quick(id, '하나'); assert.equal((await s.w.web('GET', '/v1/assistants')).body.account.state, 'paired');
    s.w.fake.subFault = null; const two = await s.slow('둘'); await s.open(); await s.quick(two, '둘');
  });
}

test('잘 듣던 알림이 닫히면 확인한 뒤 바로 다시 연다', async (t) => {
  const s = await setup(t, { timing: { subGoodMs: 0 } }); const id = await s.slow('하나'); await s.open(); s.w.fake.cut(); await until(() => s.w.fake.subs === 2 && s.w.fake.streams.size === 1, 1500); await s.quick(id, '하나');
});

test('멈추기와 서버 끄기는 알림을 기다리지 않고, 다시 켜면 남은 일에 다시 연다', async (t) => {
  const s = await setup(t); const id = await s.slow('하나'); await s.open(); assert.equal((await s.w.web('POST', `/v1/requests/${id}/stop`, {})).status < 300, true); await s.w.status(id, 'cancelled'); await s.shut();
  const two = await s.slow('둘'); await s.open(); const at = Date.now(); await s.w.restart(); assert.ok(Date.now() - at < 3000, `${Date.now() - at}ms`); await until(() => s.w.fake.subs === 3 && s.w.fake.streams.size === 1); await s.quick(two, '둘');
});

test('열쇠 교체는 열린 알림을 기다리지 않고, 교체 뒤에도 답이 바로 온다', async (t) => {
  const s = await setup(t, { config: (dir) => { for (const d of ['', 'requests', 'results']) mkdirSync(join(dir, 'handover', d), { mode: 0o700 }); return { itmaruHandoverDir: join(dir, 'handover') }; } });
  const id = await s.slow('하나'); await s.open(); const key = randomUUID(); const at = (n) => join(s.w.dir, 'handover', 'requests', n); const from = Date.now();
  writeFileSync(at(`.${key}.partial`), JSON.stringify({ v: 1, kind: 'rotate', user: 'admin' }), { mode: 0o600 }); renameSync(at(`.${key}.partial`), at(`${key}.json`));
  await until(() => s.w.fake.prints.has(key)); assert.ok(Date.now() - from < 2000); s.w.fake.cut(); await s.quick(id, '하나', 2000);
  const two = await s.slow('둘'); await s.open(); await s.quick(two, '둘'); assert.equal((await s.w.web('GET', '/v1/assistants')).body.account.state, 'paired');
});

test('함께 부른 비서의 답도 끝난 순간 모은다', async (t) => {
  const s = await setup(t); await s.w.connect('duet'); const duet = (await s.w.assistant('duet')).link.conversationId; const at = Date.now();
  const r = await s.w.web('POST', `/v1/conversations/${s.conv}/requests`, { question: '느리게 함께', with: [duet] }, { 'idempotency-key': `k-${randomUUID()}` }); assert.equal(r.status, 202, JSON.stringify(r.body));
  await s.open(); s.w.fake.finish('함께', '듀엣 답'); await until(() => s.w.fake.executed.length === 2); await s.open(); s.w.fake.finish('함께', '모은 답');
  assert.match((await s.w.status(r.body.requestId, 'completed')).answer, /^모은 답/); assert.ok(Date.now() - at < 3000);
});
