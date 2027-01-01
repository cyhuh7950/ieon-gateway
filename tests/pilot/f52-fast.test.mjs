// 답이 끝난 순간 전한다(2026-12-24 신산님 "답변 속도가 너무 늦어"). 잇마루에는 처음 몇 분 자주 묻고, 바쁘거나 닿지 않으면 늘린다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const still = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup(t, timing) {
  const w = await world(t, { start: () => startFakeA2a(), timing }); await w.adopt('itm_test.caller-1'); await w.connect('dots');
  const conv = (await w.assistant('dots')).link.conversationId; const polls = () => w.fake.calls.filter((x) => x === 'GetTask').length;
  return { w, conv, polls };
}

// 흐른 시간이나 횟수가 아니라 제품이 타이머에 건 기다림을 본다. 시간을 재면 PC가 바쁠 때 제품과 상관없이 실패했다(2027-01-02, 50ms 타이머가 348ms까지 밀림)
test('처음 몇 분은 같은 간격으로 묻고, 지나면 간격을 늘린다', async (t) => {
  const real = globalThis.setTimeout; t.after(() => { globalThis.setTimeout = real; });
  const waits = async (quickMs, n) => { // 53은 다른 타이머와 겹치지 않는 값이다. 늘리면 1.5배씩: 79.5, 119.25, …
    const { w, conv, polls } = await setup(t, { pollMs: 53, pollMaxMs: 5000, quickMs }); const list = []; const steps = Array.from({ length: 6 }, (_, i) => 53 * 1.5 ** i);
    globalThis.setTimeout = (fn, ms, ...x) => { if (steps.includes(ms)) list.push(ms); return real(fn, ms, ...x); };
    const id = await w.send(conv, '느리게 하나'); await w.status(id, 'running'); const from = polls();
    for (let i = 0; polls() - from < n; i++) { assert.ok(i < 1000, `묻지 않음 ${polls() - from}`); await new Promise((r) => real(r, 30)); }
    globalThis.setTimeout = real; w.fake.finish('하나', '끝'); await w.status(id, 'completed'); return { list, steps };
  };
  const quick = await waits(60_000, 10); assert.ok(quick.list.length >= 9 && quick.list.every((ms) => ms === 53), `같은 간격이 아님 ${quick.list}`);
  const slow = await waits(0, 5); assert.deepEqual([...new Set(slow.list)].filter((ms) => ms > 53).slice(0, 4), slow.steps.slice(1, 5), `늘지 않음 ${slow.list}`);
});

test('바쁘다고 하면 기다리라는 시간을 지키고 그 뒤에도 천천히 묻는다. 닿지 않으면 두 배씩 늘린다', async (t) => {
  const { w, conv, polls } = await setup(t, { pollMs: 40, pollMaxMs: 5000, misses: 9 }); const id = await w.send(conv, '느리게 하나'); await w.status(id, 'running');
  w.fake.fault = (name) => (name === 'GetTask' ? 429 : null); const from = polls(); await until(() => polls() > from); await still(20); w.fake.fault = null; const a = polls(); await still(700); assert.ok(polls() - a <= 1, `1초를 기다림 ${polls() - a}`);
  w.fake.down = true; const b = polls(); await still(1200); assert.ok(polls() - b <= 6, `늘어남 ${polls() - b}`); w.fake.down = false;
  w.fake.finish('하나', '끝'); assert.equal((await w.status(id, 'completed')).answer, '끝');
});

test('메신저는 다음 확인을 기다리지 않고 끝난 순간 답만 받는다', async (t) => {
  const { w } = await setup(t); const b = w.bot('telegram', { pollMs: 12_000, waitMs: 20_000 }); await b.say(1, '/sessions'); await w.room('dots', 'telegram:default:1');
  const p = b.say(1, '느리게 하나'); await until(async () => (await w.web('GET', '/v1/tasks?filter=active')).body.tasks[0]?.status === 'running'); await still(300);
  const at = Date.now(); w.fake.finish('하나', '끝'); assert.deepEqual(await p, ['끝']); assert.ok(Date.now() - at < 4500, `${Date.now() - at}ms`); // 다음 확인은 12초 뒤다. 바쁜 PC에서는 바로 전한 답도 2초 가까이 걸린다
});

test('붙든 요청은 정한 시간에 놓고, 서버를 끌 때 바로 끝난다. 끝난 일은 붙들지 않는다', async (t) => {
  const { w, conv } = await setup(t); const id = await w.send(conv, '느리게 하나'); await w.status(id, 'running'); await still(100); const get = (s) => w.call('web', 'GET', `/v1/requests/${id}`, undefined, { prefer: `wait=${s}` });
  let at = Date.now(); const r = await get(0.3); assert.deepEqual([r.body.status, r.body.waited], ['running', true]); assert.ok(Date.now() - at >= 280);
  const held = get(20).catch(() => null); await still(100); at = Date.now(); await w.restart(); await held; assert.ok(Date.now() - at < 3000, `${Date.now() - at}ms`);
  w.fake.finish('하나', '끝'); await w.status(id, 'completed'); at = Date.now(); assert.equal((await get(20)).body.waited, undefined); assert.ok(Date.now() - at < 2000);
});
