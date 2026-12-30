// F67 잇마루와 직접 잇기: [잇마루 연결] 한 번과 허용 한 번. 시험용 잇마루(요청 문서대로 답함)와 가짜 메신저. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { koView } from './web-page.mjs';

const HUB = 'https://ieon.example'; const MEM = 'u_0123456789abcdef'; const DAY = 86_400_000;
const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100'; const TOKEN = /^itm_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[\w-]{43}$/;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const introOf = async (w) => (await fetch(`${w.base}/itmaru-client.json`, { redirect: 'manual' })).json();
async function setup(t, { agents = { dots: 'Dots', duet: '듀엣 비서' }, origins = Object.keys(agents), service = true, config, timing, ...o } = {}) {
  const log = []; const write = process.stderr.write; process.stderr.write = function (s, ...a) { log.push(String(s)); return write.call(this, s, ...a); }; t.after(() => { process.stderr.write = write; });
  const w = await world(t, { start: async () => { const f = await startFakeA2a({ agents }); f.origins = new Set(origins); return f; }, members: [MEM], timing, ...o,
    config: (dir) => ({ publicUrl: HUB, webAccess: { modes: ['ip_allowlist'], ipAllowlist: ['198.51.100.9'], trustedProxies: ['127.0.0.1'] }, ...config?.(dir) }) });
  if (service) w.fake.service = await introOf(w);
  const file = () => { try { return readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8'); } catch { return '{}'; } };
  const saved = () => JSON.parse(file()); const held = (u = 'u_sinsan') => saved()[`acct:${u}`]?.token ?? null;
  const start = (who = w.web) => who('POST', '/v1/assistants/link', {});
  const done = (body, who = w.web) => who('POST', '/v1/assistants/link/done', body);
  const joinNow = async (who = w.web) => { const r = await start(who); assert.equal(r.status, 200, JSON.stringify(r.body)); return done(w.fake.decide(r.body.url), who); };
  const acc = async (who = w.web) => (await who('GET', '/v1/assistants')).body.account;
  const last = () => w.fake.executed.at(-1);
  return { w, log, saved, held, start, done, join: joinNow, acc, last };
}

test('소개 문서: 로그인과 접속 제한 없이 읽히고, 공개 주소가 없거나 PC형이면 없다', async (t) => {
  const { w } = await setup(t); const r = await fetch(`${w.base}/itmaru-client.json`, { redirect: 'manual', headers: { 'x-forwarded-for': '203.0.113.9' } });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^application\/json/);
  assert.deepEqual(await r.json(), { client_id: `${HUB}/itmaru-client.json`, client_name: '이어온', client_uri: `${HUB}/assistants`, redirect_uris: [`${HUB}/assistants`], token_endpoint_auth_method: 'none' });
  assert.equal((await fetch(`${w.base}/assistants?code=x&state=y`, { headers: { 'x-forwarded-for': '203.0.113.9' } })).status, 403); // 화면은 제한 그대로
  const page = await fetch(`${w.base}/assistants?code=x&state=y`); assert.equal(page.status, 200); assert.equal(page.headers.get('referrer-policy'), 'no-referrer'); assert.match(await page.text(), /id="asSection"/);
  for (const config of [() => ({ publicUrl: undefined }), () => ({ publicUrl: 'http://ieon.example' }), () => ({ webAccess: undefined })]) {
    const x = await setup(t, { service: false, config }); assert.equal((await fetch(`${x.w.base}/itmaru-client.json`)).status, 404);
    assert.equal((await x.acc()).link.can, false); assert.equal((await x.start()).status, 409);
  }
});

test('버튼 한 번과 허용 한 번: 비서가 모두 연결되고 열쇠는 밖으로 나가지 않는다', async (t) => {
  const s = await setup(t); const { w } = s; assert.deepEqual((await s.acc()).link, { can: true, on: false, busy: false, origin: HUB, manage: `${w.fake.url}/my/assistants` });
  const r = await s.start(); assert.equal(r.status, 200); assert.equal(s.held(), null);
  const back = w.fake.decide(r.body.url); const d = await s.done(back); assert.deepEqual([d.status, d.body], [200, { count: 2 }]);
  assert.match(s.held(), TOKEN); const conv = await w.ready('dots'); await w.ready('duet'); assert.equal(w.fake.executed.length, 0); // 확인용 의뢰 없음
  const a = await s.acc(); assert.deepEqual([a.state, a.link.on, a.link.can, a.error], ['paired', true, false, null]);
  assert.equal((await w.ask(conv, '안녕')).status, 'completed');
  const token = s.held(); const secret = token.slice(41); const out = JSON.stringify([d.body, (await w.web('GET', '/v1/assistants')).body]) + s.log.join('');
  for (const x of [secret, back.code, back.state]) assert.ok(!out.includes(x)); assert.ok(!r.body.url.includes(secret));
  assert.ok(!JSON.stringify(w.fake.used.map((u) => u.body)).includes(secret)); assert.ok(JSON.stringify(w.fake.used).includes(createHash('sha256').update(secret).digest('hex'))); // 잇마루에는 지문만
  assert.equal((await s.done(back)).status, 400); // 한 번만
  assert.equal(s.held(), token);
});

test('비서가 없어도 이어지고, 잇마루에서 새로 연결한 비서는 화면을 열면 저절로 연결된다', async (t) => {
  const s = await setup(t, { agents: {}, timing: { catalogMs: 20 } }); assert.deepEqual((await s.join()).body, { count: 0 }); assert.equal((await s.acc()).state, 'paired');
  s.w.fake.origins.add('dots'); s.w.fake.agents.set('00000000-0000-4000-8000-000000000001', { id: 'dots', name: 'Dots' });
  await until(async () => (await s.w.assistant('dots')).link?.state === 'ready');
  // 사람이 해제한 것은 다시 더하지 않는다
  await s.w.web('DELETE', `/v1/assistants/${(await s.w.assistant('dots')).link.linkId}`); await until(async () => !(await s.w.assistant('dots')).link); await nap(120);
  assert.equal((await s.w.assistant('dots')).link, null);
  // 직접 다시 연결할 수 있다
  await s.w.connect('dots');
});

test('돌아온 답이 시작한 것과 다르면 버리고 앞 연결을 그대로 둔다', async (t) => {
  const s = await setup(t); const { w } = s; const member = w.as(MEM);
  const go = async (who) => w.fake.decide((await s.start(who)).body.url);
  const other = await go(member); assert.equal((await s.done(other)).status, 400); // 남이 시작한 것을 내가 마무리
  assert.equal((await s.done(other, member)).status, 200); assert.ok(s.held(MEM)); assert.equal(s.held(), null);
  let b = await go(); assert.equal((await s.done({ ...b, state: 'x'.repeat(43) })).status, 400); assert.equal((await s.done(b)).status, 200); // 틀린 답이 와도 진짜 답은 산다
  const before = s.held();
  b = await go(); assert.equal((await s.done({ ...b, iss: 'https://evil.example' })).status, 400); assert.equal((await s.done(b)).status, 400);
  b = w.fake.decide((await s.start()).body.url, { deny: true }); const no = await s.done(b); assert.deepEqual([no.status, no.body.error], [400, 'itmaru_pair_denied']);
  b = await go(); w.fake.codes.clear(); assert.equal((await s.done(b)).body.error, 'itmaru_link_failed');
  b = await go(); w.fake.tokenFault = 503; assert.equal((await s.done(b)).body.error, 'itmaru_link_off'); w.fake.tokenFault = null;
  assert.equal(s.held(), before); const a = await s.acc(); assert.deepEqual([a.state, a.error, a.link.busy], ['paired', null, false]);
  for (const bad of [{}, { state: null }, { state: ['a'] }]) assert.equal((await s.done(bad)).status, 400);
});

test('시작한 로그인으로만 마무리하고, 오래된 것은 받지 않는다', async (t) => {
  const s = await setup(t, { timing: { linkMs: 1000 } }); const { w } = s;
  const http = (cookie, method, path, body) => fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const login = async (path) => (await http('', 'POST', path, { password: 'long-enough-pw' })).headers.get('set-cookie').split(';')[0];
  const one = await login('/v1/auth/setup'); const two = await login('/v1/auth/login');
  const url = async (c) => (await (await http(c, 'POST', '/v1/assistants/link', {})).json()).url;
  const b = w.fake.decide(await url(one)); assert.equal((await http(two, 'POST', '/v1/assistants/link/done', b)).status, 400); assert.equal((await http(one, 'POST', '/v1/assistants/link/done', b)).status, 200);
  const late = w.fake.decide(await url(one)); await nap(1100); assert.equal((await http(one, 'POST', '/v1/assistants/link/done', late)).status, 400);
  // 앱·메신저·외부 키로는 못 한다
  assert.equal((await w.call('msg', 'POST', '/v1/assistants/link', {})).status, 403);
});

test('등록의 답을 잃어도, 카드가 잠시 안 읽혀도, 서버가 다시 켜져도 같은 열쇠로 마무리한다', async (t) => {
  const s = await setup(t); const { w } = s; let lost = 2; w.fake.fault = (n) => (n === 'POST /a2a/key' && lost-- > 0 ? 'after' : null);
  const r = await s.join(); assert.deepEqual([r.status, r.body], [202, { linking: true }]); assert.equal((await s.acc()).link.busy, true); await until(async () => (await s.acc()).state === 'paired'); await w.ready('dots');
  const ids = w.fake.used.filter((u) => u.name === 'POST /a2a/key').map((u) => JSON.stringify(u.body)); assert.equal(ids.length, 3); assert.equal(new Set(ids).size, 1);
  assert.equal(s.held().slice(4, 40), w.fake.linked);
  // 새로 잇는 중 카드가 안 읽힘 → 다시 켜도 이어 간다
  const old = s.held(); w.fake.fault = null; let off = true; w.fake.lose = (n) => off && n === 'GET /a2a/cards';
  assert.equal((await s.join()).status, 202); await w.restart(() => { off = false; }); await until(() => s.held() && s.held() !== old); assert.equal(s.held().slice(4, 40), w.fake.linked);
  await until(async () => { const a = await s.acc(); return a.state === 'paired' && !a.link.busy; }); await w.ready('dots');
});

test('기한 30일 전부터 스스로 열쇠를 바꾸고 대화는 이어진다', async (t) => {
  const s = await setup(t, { timing: { renewRetryMs: 50 } }); const { fake } = s.w; fake.keyUntil = new Date(Date.now() + 29 * DAY).toISOString(); fake.refuseKey = 409;
  await s.join(); const conv = await s.w.ready('dots'); await s.w.ask(conv, '하나'); const first = s.held(); await nap(80); assert.equal(s.held(), first); // 거절되면 앞 열쇠로 계속
  fake.refuseKey = null; await until(() => s.held() !== first); const second = s.held(); await until(() => second.slice(4, 40) === fake.linked);
  await nap(120); assert.equal(s.held(), second); // 새 기한을 적어 다시 바꾸지 않는다
  assert.equal((await s.w.ask(conv, '둘')).answer, 'Dots#2: 둘'); assert.equal(s.last().origin.authorRef, fake.executed[0].origin.authorRef);
});

test('끊으면 잇마루의 열쇠도 없애고, 닿지 않으면 닿을 때까지 다시 한다', async (t) => {
  const s = await setup(t); await s.join(); await s.w.ready('dots'); s.w.fake.down = true;
  assert.equal((await s.w.web('DELETE', '/v1/assistants/account')).status, 204); assert.equal(s.held(), null); assert.equal((await s.acc()).state, 'none'); await nap(60); assert.ok(s.w.fake.linked);
  await s.w.restart(); s.w.fake.down = false; await until(() => s.w.fake.linked === null); await until(() => !s.saved().orphans);
  assert.deepEqual((await s.join()).body, { count: 2 }); // 다시 이을 수 있다
  // 잇는 중에 끊어도 등록된 열쇠를 남기지 않는다
  s.w.fake.lose = (n) => n === 'GET /a2a/cards'; assert.equal((await s.join()).status, 202); await s.w.web('DELETE', '/v1/assistants/account'); s.w.fake.lose = null;
  await until(() => s.w.fake.linked === null); await nap(60); assert.equal((await s.acc()).state, 'none');
});

test('잇마루에서 끊겼으면(401) 버튼을 다시 보이고, 503이면 열쇠를 버리지 않는다', async (t) => {
  const s = await setup(t); await s.join(); const conv = await s.w.ready('dots'); const token = s.held(); const { linkId } = (await s.w.assistant('dots')).link;
  s.w.fake.stopped = true; const id = await s.w.send(conv, '중지 중'); await s.w.status(id, 'unknown'); assert.equal(s.held(), token); assert.equal((await s.acc()).state, 'paired');
  s.w.fake.stopped = false; const r = await s.w.status(id, 'completed'); assert.match(r.answer, /중지 중/); assert.equal(s.w.fake.executed.length, 1);
  s.w.fake.prints.clear(); s.w.fake.linked = null; assert.equal((await s.w.ask(conv, '끊긴 뒤')).status, 'failed');
  const a = await s.acc(); assert.deepEqual([a.state, a.error, a.link.can], ['revoked', 'itmaru_link_lost', true]);
  assert.equal((await s.w.web('POST', `/v1/conversations/${conv}/requests`, { question: '또' }, { 'idempotency-key': 'k-again-1' })).body.error, 'itmaru_link_lost');
  await s.join(); await s.w.ready('dots'); assert.equal((await s.w.assistant('dots')).link.linkId, linkId); assert.equal((await s.w.ask(conv, '새로')).answer, 'Dots#1: 새로');
});

test('모든 의뢰에 사람과 방의 번호가 붙고 메신저의 번호는 나가지 않는다', async (t) => {
  const s = await setup(t); const { w } = s; await s.join(); const conv = await w.ready('dots'); await w.ready('duet'); const b = w.bot(); await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true });
  await w.room('dots', DM); await w.room('dots', GROUP); await w.room('duet', GROUP);
  await w.ask(conv, '웹'); const web = s.last().origin; await b.say(1, '일대일'); const dm = s.last(); await b.say(-100, 'Dots, 단체', { isGroup: true }); const g = s.last(); await b.say(-100, 'Dots, 단체 둘', { isGroup: true }); const g2 = s.last();
  assert.deepEqual([web.room, dm.origin.room, g.origin.room], ['web', 'direct', 'group']); assert.equal(new Set([web, dm.origin, g.origin].map((o) => o.authorRef)).size, 1);
  for (const o of [web, dm.origin, g.origin]) { assert.match(o.authorRef, /^[\w-]{1,64}$/); assert.match(o.roomRef, /^[\w-]{1,64}$/); assert.deepEqual([o.owner, o.authority], [true, 'instruct']); }
  assert.equal(g2.origin.roomRef, g.origin.roomRef); assert.equal(g2.contextId, g.contextId); assert.notEqual(g.origin.roomRef, dm.origin.roomRef); assert.match(dm.text, /일대일/);
  // 단체방 대화를 웹에서 이어 써도 같은 방이다
  const { linkId } = (await w.assistant('dots')).link; const gc = w.app.store.assistants.roomsOf(linkId).find((x) => x.roomKey === GROUP).conversationId;
  assert.match((await w.ask(gc, '웹에서 단체방')).answer, /웹에서 단체방/); assert.deepEqual([s.last().origin.room, s.last().origin.roomRef, s.last().contextId], ['group', g.origin.roomRef, g.contextId]);
  // 함께 부르기: 두 비서 모두 같은 방 번호
  const n = w.fake.executed.length; await b.say(-100, 'Dots Duet, 같이', { isGroup: true }); await until(() => w.fake.executed.length === n + 2); assert.deepEqual([...new Set(w.fake.executed.slice(n).map((e) => e.origin.roomRef))], [g.origin.roomRef]);
  const all = JSON.stringify(w.fake.requests); assert.doesNotMatch(all, /-100|telegram|u_sinsan/);
  // 이을 때마다 번호가 달라진다
  await s.join(); await w.ready('dots'); await w.ask(conv, '다시'); assert.notEqual(s.last().origin.authorRef, web.authorRef);
});

test('참고 글에는 쓴 비서의 번호가 붙고, 함께 부른 답과 방에서 넘긴 답이 같은 번호다', async (t) => {
  const s = await setup(t); const { w } = s; await s.join(); const dots = await w.ready('dots'); const duet = await w.ready('duet'); let k = 0; const once = () => ({ 'idempotency-key': `k-ref-000${++k}` });
  const r = await w.web('POST', `/v1/conversations/${dots}/requests`, { question: '여행 계획', with: [duet] }, once()); await w.status(r.body.requestId, 'completed');
  const [ref] = s.last().origin.references; assert.deepEqual([s.last().assistant, ref.author, s.last().origin.references.length], ['dots', 'agent', 1]); assert.match(ref.authorRef, /^[\w-]{1,64}$/); assert.notEqual(ref.authorRef, s.last().origin.authorRef);
  const room = (await w.web('POST', '/v1/rooms', { name: '방', members: [duet, dots], lead: duet })).body; const at = `/v1/rooms/${room.roomId}`; await w.web('POST', `${at}/posts`, { text: '설계해 줘' }, once());
  const post = await until(async () => (await w.web('GET', at)).body.posts.find((p) => p.kind === 'ask' && p.status === 'completed')); const n = w.fake.executed.length;
  await w.web('POST', `${at}/handoff`, { requestId: post.requestId, to: dots, note: '검토해 줘' }, once()); await until(() => w.fake.executed.length === n + 1);
  assert.deepEqual(s.last().origin.references, [{ author: 'agent', text: post.answer, authorRef: ref.authorRef }]);
  const { linkId } = (await w.assistant('duet')).link; const sent = JSON.stringify(w.fake.requests); for (const id of [linkId, duet]) assert.ok(!sent.includes(id));
});

test('예약은 주인의 번호로 간다', async (t) => {
  const s = await setup(t, { config: () => ({ schedulesOff: false, scheduleTickMs: 20 }) }); await s.join(); const conv = await s.w.ready('dots'); await s.w.ask(conv, '먼저'); const me = s.last().origin.authorRef;
  const S = s.w.app.store; const real = S.dueSchedules.bind(S); let first = true;
  S.dueSchedules = (now) => { if (!first) return real(now); first = false; return [{ scheduleId: 's1', ownerUserId: 'u_sinsan', conversationId: conv, question: '날씨', kind: 'once', nextRunAt: new Date(Date.now() - 1000).toISOString(), maxPerDay: 5, tz: 'Asia/Seoul' }]; };
  await until(() => s.last()?.text === '날씨'); assert.deepEqual([s.last().origin.author, s.last().origin.authorRef], ['automatic', me]);
});

test('이은 계정에는 1:1과 이어서·다른 사람 허용이 없고, 전에 정한 것도 되돌린다', async (t) => {
  const s = await setup(t, { service: false }); const { w } = s; w.fake.grades.dots = { grade: 'realtime', features: [{ id: 'others', name: '다른 사람', state: 'confirmed' }] };
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const b = w.bot('telegram', { allowed: ['1', '2'] }); await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); const { linkId } = (await w.assistant('dots')).link;
  w.app.store.assistants.setGuest(GROUP, linkId, '2', true); await w.web('PUT', `/v1/assistants/${linkId}`, { groupContext: 'shared' });
  const room = () => w.app.store.assistants.roomsOf(linkId).find((x) => x.roomKey === GROUP).conversationId; const shared = room();
  // 쓰던 열쇠가 끊긴 뒤 직접 이음
  assert.equal((await s.acc()).link.can, false); w.fake.service = await introOf(w); assert.equal((await s.start()).status, 409); w.fake.tokens.clear(); await w.ask(shared, '끊김'); await until(async () => (await s.acc()).link.can); await s.join(); await w.ready('dots');
  const l = (await w.assistant('dots')).link; assert.deepEqual([l.linkId, l.groupContext, l.rooms[0].guests, l.rooms[0].people], [linkId, 'separate', [], []]); assert.notEqual(room(), shared);
  assert.equal((await w.web('PUT', `/v1/assistants/${linkId}`, { groupContext: 'shared' })).status, 409); assert.equal((await w.web('PUT', `/v1/assistants/${linkId}/guests`, { roomKey: GROUP, senderId: '2', on: true })).status, 409);
});

test('단체방에 처음 더하면 한 번만 알린다', async (t) => {
  const s = await setup(t); const { w } = s; await s.join(); await w.ready('dots'); const b = w.bot(); await b.say(1, '안녕'); await w.room('dots', DM); const link = async () => (await w.assistant('dots')).link;
  assert.equal((await link()).groupNote, false); await b.say(-100, '안녕', { isGroup: true }); await w.room('dots', GROUP); assert.equal((await link()).groupNote, true);
  assert.equal((await w.web('PUT', `/v1/assistants/${(await link()).linkId}`, { groupTold: true })).status, 200); assert.equal((await link()).groupNote, false);
  await w.room('dots', GROUP, false); await w.room('dots', GROUP); assert.equal((await link()).groupNote, false); assert.ok(!b.out.some((x) => /기억/.test(x.text)));
});

test('같은 비서가 다른 주소로 돌아오면 방 설정을 두고 새 대화로 잇는다', async (t) => {
  const s = await setup(t, { timing: { catalogMs: 20, healthMs: 30 } }); const { w } = s; await s.join(); const conv = await w.ready('dots'); const b = w.bot(); await b.say(1, '안녕'); await w.room('dots', DM); await w.ask(conv, '하나'); const { linkId } = (await w.assistant('dots')).link;
  const [[old, v]] = [...w.fake.agents].filter(([, x]) => x.id === 'dots'); w.fake.agents.delete(old); await until(async () => (await w.assistant('dots')).link.state === 'failed');
  w.fake.agents.set('00000000-0000-4000-8000-000000000002', v); await w.ready('dots'); const l = (await w.assistant('dots')).link; assert.deepEqual([l.linkId, l.rooms.map((r) => r.roomKey)], [linkId, [DM]]); assert.equal((await w.ask(conv, '둘')).answer, 'Dots#1: 둘');
});

test('잇마루가 직접 잇기를 지원하지 않거나 이미 열쇠로 이은 계정은 전과 같다', async (t) => {
  const s = await setup(t, { service: false }); assert.equal((await s.acc()).link.can, false); const r = await s.start(); assert.deepEqual([r.status, r.body.error], [409, 'itmaru_not_supported']);
  await s.w.adopt('itm_test.caller-1'); const conv = await s.w.connect('dots'); assert.equal((await s.acc()).link.on, false);
  await s.w.ask(conv, '질문'); assert.deepEqual(Object.keys(s.last().origin).sort(), ['author', 'authority', 'owner', 'room']);
  await s.w.web('DELETE', '/v1/assistants/account'); await nap(60); assert.ok(!s.w.fake.calls.includes('DELETE /a2a/key')); assert.ok(s.w.fake.tokens.has('itm_test.caller-1'));
});

test('화면: 돌아온 값은 주소에서 바로 지우고, 버튼 하나로 시작하며, 이은 계정에 없는 설정은 보이지 않는다', () => {
  const page = koView('settings.html'); const at = (x) => { const i = page.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(at("history.replaceState(null, '', '/settings#asst')") < at('const jm = location.hash.match('));
  for (const part of ["asDo('/link', { method: 'POST', body: {} })", "asDo('/link/done'", 'location.assign(url)', "asData.account.link.on ? null : row('ctx'", 'if (asData.account.link.on || !g', "acc.state === 'paired' && !acc.link.on ? asData", 'groupTold: true', 'acc.link.manage)']) at(part);
});
