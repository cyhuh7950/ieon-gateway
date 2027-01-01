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

// 정해 둔 시간의 횟수가 아니라 묻는 간격을 잰다. 횟수는 PC가 바쁘면 줄어 제품과 상관없이 실패했다(2027-01-02, 50ms 타이머가 164ms까지 밀림)
test('처음 몇 분은 같은 간격으로 묻고, 지나면 간격을 늘린다', async (t) => {
  const mid = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
  const gaps = async (quickMs, n) => {
    const { w, conv } = await setup(t, { pollMs: 50, pollMaxMs: 5000, quickMs }); const at = []; const { calls } = w.fake;
    calls.push = (...x) => { if (x[0] === 'GetTask') at.push(performance.now()); return Array.prototype.push.apply(calls, x); };
    await w.send(conv, '느리게 하나'); const late = []; // 같은 때에 이 PC의 50ms 타이머가 실제로 걸린 시간
    while (at.length <= n) { const from = performance.now(); await still(50); late.push(performance.now() - from); assert.ok(late.length < 600, `묻지 않음 ${at.length}`); }
    w.fake.finish('하나', '끝'); const list = at.slice(1, n + 1).map((x, i) => x - at[i]); const k = n >> 1;
    return { list: list.map(Math.round), least: Math.min(...list), late: mid(late), grew: mid(list.slice(-k)) / mid(list.slice(0, k)) };
  };
  const quick = await gaps(60_000, 12); assert.ok(quick.grew < 2, `늘어남 ${quick.list}`); assert.ok(quick.least < quick.late + 100, `드물게 ${quick.list}, 타이머 ${quick.late}`);
  const slow = await gaps(0, 8); assert.ok(slow.grew > 2.2, `늘지 않음 ${slow.list}`);
});

test('바쁘다고 하면 기다리라는 시간을 지키고 그 뒤에도 천천히 묻는다. 닿지 않으면 두 배씩 늘린다', async (t) => {
  const { w, conv, polls } = await setup(t, { pollMs: 40, pollMaxMs: 5000, misses: 9 }); const id = await w.send(conv, '느리게 하나'); await w.status(id, 'running');
  w.fake.fault = (name) => (name === 'GetTask' ? 429 : null); const from = polls(); await until(() => polls() > from); await still(20); w.fake.fault = null; const a = polls(); await still(700); assert.ok(polls() - a <= 1, `1초를 기다림 ${polls() - a}`);
  w.fake.down = true; const b = polls(); await still(1200); assert.ok(polls() - b <= 6, `늘어남 ${polls() - b}`); w.fake.down = false;
  w.fake.finish('하나', '끝'); assert.equal((await w.status(id, 'completed')).answer, '끝');
});

test('메신저는 다음 확인을 기다리지 않고 끝난 순간 답만 받는다', async (t) => {
  const { w } = await setup(t); const b = w.bot('telegram', { pollMs: 4000, waitMs: 20_000 }); await b.say(1, '/sessions'); await w.room('dots', 'telegram:default:1');
  const p = b.say(1, '느리게 하나'); await until(async () => (await w.web('GET', '/v1/tasks?filter=active')).body.tasks[0]?.status === 'running'); await still(300);
  const at = Date.now(); w.fake.finish('하나', '끝'); assert.deepEqual(await p, ['끝']); assert.ok(Date.now() - at < 1500, `${Date.now() - at}ms`);
});

test('붙든 요청은 정한 시간에 놓고, 서버를 끌 때 바로 끝난다. 끝난 일은 붙들지 않는다', async (t) => {
  const { w, conv } = await setup(t); const id = await w.send(conv, '느리게 하나'); await w.status(id, 'running'); await still(100); const get = (s) => w.call('web', 'GET', `/v1/requests/${id}`, undefined, { prefer: `wait=${s}` });
  let at = Date.now(); const r = await get(0.3); assert.deepEqual([r.body.status, r.body.waited], ['running', true]); assert.ok(Date.now() - at >= 280);
  const held = get(20).catch(() => null); await still(100); at = Date.now(); await w.restart(); await held; assert.ok(Date.now() - at < 3000, `${Date.now() - at}ms`);
  w.fake.finish('하나', '끝'); await w.status(id, 'completed'); at = Date.now(); assert.equal((await get(20)).body.waited, undefined); assert.ok(Date.now() - at < 2000);
});
