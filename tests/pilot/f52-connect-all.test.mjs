// F52: 잇마루에서 읽어 온 비서를 모두 골라 둔 채 보여 주고, 확인 한 번으로 모두 연결한다. 연결하면서 비서에게 일을 시키지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';

const KEY = 'itm_test.caller-1';
const agents = { dots: 'Dots', duet: 'Duet', pickle: '피클', bird: '버드' };
const setup = async (t) => { const w = await world(t, { start: () => startFakeA2a({ agents }), members: ['u_mem'] }); await w.adopt(KEY); return w; };
const picked = async (w) => (await w.web('GET', '/v1/assistants')).body.assistants.filter((a) => a.picked).map((a) => a.assistant).sort();
const connected = async (w) => (await w.web('GET', '/v1/assistants')).body.assistants.filter((a) => a.link?.state === 'ready').map((a) => a.assistant).sort();

test('확인 한 번으로 읽어 온 비서가 모두 연결되고, 의뢰는 나가지 않는다', async (t) => {
  const w = await setup(t); assert.deepEqual(await picked(w), ['bird', 'dots', 'duet', 'pickle']);
  await w.connect('dots'); assert.deepEqual(await picked(w), ['bird', 'duet', 'pickle']); // 이미 연결한 것은 빠진다
  const r = await w.web('POST', '/v1/assistants', { assistants: ['dots', 'duet', 'pickle', 'bird'], skip: [] });
  assert.equal(r.status, 200); assert.ok(r.body.results.every((x) => x.ok));
  await until(async () => (await connected(w)).length === 4); assert.equal(w.fake.executed.length, 0); assert.deepEqual(await picked(w), []);
  assert.equal((await w.ask((await w.assistant('pickle')).link.conversationId, '안녕')).answer, '피클#1: 안녕');
});

test('뺀 비서와 해제한 비서는 다시 켜도 미리 골라 두지 않고, 직접 고르면 다시 연결된다', async (t) => {
  const w = await setup(t); await w.web('POST', '/v1/assistants', { assistants: ['dots', 'duet'], skip: ['bird'] });
  await until(async () => (await connected(w)).length === 2); assert.deepEqual(await picked(w), ['pickle']);
  await w.web('DELETE', `/v1/assistants/${(await w.assistant('duet')).link.linkId}`); await until(async () => !(await w.assistant('duet')).link);
  await w.restart(); await until(async () => (await picked(w)).join() === 'pickle');
  await w.web('POST', '/v1/assistants', { assistants: ['duet'] }); await w.ready('duet'); assert.deepEqual(await picked(w), ['pickle']);
});

test('모르는 비서는 그것만 안 되고, 빈 목록·앱 열쇠는 거절, 남의 선택과 섞이지 않는다', async (t) => {
  const w = await setup(t); await w.web('GET', '/v1/assistants');
  const r = await w.web('POST', '/v1/assistants', { assistants: ['nope', 'dots'], skip: ['duet'] }); assert.deepEqual(r.body.results.map((x) => [x.assistant, x.ok, x.error]), [['nope', false, 'not_found'], ['dots', true, null]]);
  assert.equal((await w.web('POST', '/v1/assistants', { assistants: [] })).status, 400);
  assert.equal((await w.call('msg', 'POST', '/v1/assistants', { assistants: ['duet'] })).status, 403);
  await w.as('u_mem')('PUT', '/v1/assistants/account/key', { token: KEY });
  assert.ok((await w.as('u_mem')('GET', '/v1/assistants')).body.assistants.every((a) => !a.link));
});
