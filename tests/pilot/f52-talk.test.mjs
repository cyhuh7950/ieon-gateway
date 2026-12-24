// F52: 메신저(봇)마다 누구와 이야기할지·어느 내 계정인지 고르고 바꾼다. 실제 서버 + 실제 봇 실행기 + 실제 브리지, 메신저·잇마루는 대역.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, until } from './assistants-world.mjs';
import { createBotRunner } from '../../src/pilot/messenger/runner.mjs';
import { serverApi } from '../../src/pilot/messenger/bridge.mjs';

const ONE = '7253'; const TWO = '8264';
// 봇 둘(one·two), 비서 둘. seenMs는 실제처럼 길게 두어, 바꾼 뒤 기다리지 않고 바로 되는지 본다
async function setup(t) {
  const w = await world(t, { members: ['u_mem'] }); const S = w.app.store; await w.connect('dots'); await w.connect('duet');
  S.saveBot({ platform: 'telegram', botId: 'default', name: '기본 봇', callNames: [], extraUsers: [ONE], enabled: true });
  for (const id of ['one', 'two']) assert.equal((await w.web('PUT', `/v1/admin/bots/telegram/${id}`, { name: id })).status, 200);
  writeFileSync(join(w.dir, 'msg.token'), 'msg'); const started = new Map();
  const runner = createBotRunner({ api: serverApi(w.base, join(w.dir, 'msg.token')), apiFor: (p, b) => serverApi(w.base, join(w.dir, 'msg.token'), `${p}:${b}`),
    env: { TELEGRAM_BOT_TOKEN: 'T0', TELEGRAM_BOT_ONE_TOKEN: 'one', TELEGRAM_BOT_TWO_TOKEN: 'two' }, allowedUsers: {}, roomsPath: join(w.dir, 'rooms.json'), allowRefreshMs: 0,
    runners: { telegram: (o) => { started.set(o.token, o); o.log({ platform: 'telegram', event: 'started', bot: '@' + o.token }); return { push: async () => {} }; } }, bridgeOpts: { pollMs: 5, slowPollMs: 5, waitMs: 5000 } });
  t.after(() => runner.stopAll()); await runner.sync(); let n = 0;
  const say = async (text, { user = ONE, bot = 'one', name = '신산' } = {}) => { const out = []; await started.get(bot).onMessage({ platform: 'telegram', userId: Number(user), userName: name, chatId: Number(user), text, msgId: `m${++n}`, isGroup: false }, async (s) => { out.push(s); }); return out.join('\n'); };
  const set = async (body, who = w.web, botId = 'one') => { const r = await who('PUT', '/v1/assistants/bot', { platform: 'telegram', botId, ...body }); await runner.sync(); return r.status; };
  const bot = async (id = 'one') => (await w.web('GET', '/v1/admin/bots')).body.bots.find((b) => b.platform === 'telegram' && b.botId === id);
  return { w, S, say, set, bot, runner };
}

test('봇 이름과 상관없이 고른 비서가 답하고, 바꾸면 다음 글부터 바뀐 비서가 답한다', async (t) => {
  const s = await setup(t); assert.equal((await s.bot()).assistant, '');
  assert.equal(await s.set({ assistant: 'dots' }), 200); assert.match(await s.say('안녕'), /Dots#1: 안녕/); assert.equal((await s.bot()).assistant, 'dots');
  assert.equal(await s.set({ assistant: 'duet' }), 200); assert.match(await s.say('안녕'), /Duet#1: 안녕/);
  assert.equal(await s.set({ assistant: '' }), 200); const n = s.w.fake.executed.length; await s.say('안녕'); assert.equal(s.w.fake.executed.length, n); assert.equal((await s.bot()).assistant, '');
});

test('같은 메신저의 봇 둘에서 서로 다른 비서와, 서로 다른 내 계정으로 이야기한다', async (t) => {
  const s = await setup(t); await s.set({ assistant: 'dots' }); await s.set({ assistant: 'duet' }, s.w.web, 'two');
  assert.equal(await s.say('둘째 계정', { user: TWO, bot: 'two', name: '회사' }), ''); // 아직 허용하지 않은 사람
  const seen = (await s.bot('two')).me; assert.deepEqual(seen.accounts.find((a) => a.senderId === TWO), { senderId: TWO, name: '회사', fresh: true });
  assert.ok(!(await s.bot('one')).me.accounts.some((a) => a.senderId === TWO));
  assert.equal(await s.set({ senderId: TWO }, s.w.web, 'two'), 200);
  assert.match(await s.say('안녕', { user: TWO, bot: 'two' }), /Duet#1: 안녕/); assert.match(await s.say('안녕'), /Dots#1: 안녕/);
});

test('1번 계정에서 2번으로 바꾸면 2번만, 다시 1번으로 바꾸면 1번만 비서와 이야기한다', async (t) => {
  const s = await setup(t); await s.set({ assistant: 'dots' }); assert.match(await s.say('하나'), /Dots#1: 하나/);
  await s.say('나야', { user: TWO }); assert.equal(await s.set({ senderId: TWO }), 200); assert.equal((await s.bot()).me.senderId, TWO);
  const n = s.w.fake.executed.length; await s.say('아직?'); assert.equal(s.w.fake.executed.length, n);
  assert.match(await s.say('둘', { user: TWO }), /둘/); assert.equal(s.w.fake.executed.length, n + 1);
  assert.deepEqual((await s.w.assistant('dots')).link.rooms.map((r) => r.roomKey), [`telegram:one:${TWO}`]); // 전 계정의 방으로는 답이 가지 않는다
  assert.equal(await s.set({ senderId: ONE }), 200); assert.match(await s.say('셋'), /셋/); assert.equal(s.w.fake.executed.length, n + 2);
  await s.say('나도', { user: TWO }); assert.equal(s.w.fake.executed.length, n + 2);
});

test('정하지 않은 사람·봇·비서는 거절하고, 관리자의 웹에서만 바꾼다. 봇을 지우면 정한 것도 지워진다', async (t) => {
  const s = await setup(t); const wait = s.w.fake.executed.length;
  assert.equal(await s.set({ senderId: '999' }), 400); assert.equal(await s.set({ assistant: 'muse' }), 404); assert.equal(await s.set({ assistant: 'dots' }, s.w.web, 'none'), 404);
  assert.equal(await s.set({ assistant: 'dots' }, s.w.as('u_mem')), 403); assert.equal(await s.set({ assistant: 'dots' }, (...a) => s.w.call('msg', ...a)), 403);
  await s.say('나야', { user: TWO }); await s.set({ assistant: 'dots' }); await s.set({ senderId: TWO });
  await s.w.web('DELETE', '/v1/admin/bots/telegram/one'); await s.w.web('PUT', '/v1/admin/bots/telegram/one', { name: 'one' });
  const b = await s.bot(); assert.equal(b.assistant, ''); assert.equal(b.me.senderId, ONE); assert.equal(s.w.fake.executed.length, wait);
  await until(async () => (await s.w.assistant('dots')).link.rooms.length === 0);
});
