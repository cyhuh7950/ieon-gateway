// F52-h: 비서가 만든 파일을 메신저 첨부와 이어온 웹으로 받는다. 주소는 어디에도 글로 나가지 않고, 같은 파일은 한 번만 간다. 시험용 A2A 서버. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { runTelegram } from '../../src/pilot/messenger/platforms.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100';
const PLAN = { name: '여행 계획.txt', bytes: '제주 2박 3일' };
async function setup(t, { made = { files: [PLAN] }, room = DM, bot = {}, ...o } = {}) {
  const w = await world(t, { start: async () => Object.assign(await startFakeA2a(), { makes: () => made }), ...o });
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const b = w.bot('telegram', { files: true, ...bot }); const chat = room.split(':')[2]; const group = room === GROUP;
  const say = (text) => b.say(chat, text, group ? { isGroup: true, called: true, title: '가족' } : {});
  await say('/sessions'); await w.room('dots', room);
  const conv = (await w.assistant('dots')).link.conversationId;
  const sql = (q, how = 'all', ...a) => { const db = new DatabaseSync(join(w.dir, 'pilot.db')); try { return db.prepare(q)[how](...a); } finally { db.close(); } };
  const states = () => sql('SELECT name, state, reason FROM assistant_files ORDER BY rowid').map((x) => [x.name, x.state, x.reason]);
  const get = async (id, token = 'web') => { const r = await fetch(`${w.base}/v1/assistant-files/${id}`, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, headers: r.headers, text: await r.text().catch(() => null) }; };
  const last = async () => (await w.web('GET', `/v1/conversations/${conv}/messages`)).body.messages.at(-1);
  return { w, b, sql, say, conv, states, get, last };
}
const noUrl = (...x) => assert.doesNotMatch(JSON.stringify(x), /\/files\/|127\.0\.0\.1/);

test('1:1 방: 답 다음에 파일이 첨부로 한 번 온다. 주소와 참고 글은 없고, 웹에서도 받는다', async (t) => {
  const s = await setup(t, { made: { answer: '다 됐어요', files: [PLAN, { name: '../a/표\u202e.csv', type: 'text/csv', bytes: 'a,b' }] } });
  assert.deepEqual(await s.say('계획 짜 줘'), ['다 됐어요']);
  assert.deepEqual(s.b.got.map((x) => [x.name, x.type, x.text]), [['여행 계획.txt', 'text/plain', '제주 2박 3일'], ['_a_표.csv', 'text/csv', 'a,b']]);
  await new Promise((r) => setTimeout(r, 150)); await s.b.bridge.deliverAssistants(); assert.equal(s.b.got.length, 2); assert.equal(s.b.out.filter((x) => x.text === '다 됐어요').length, 1);
  const m = await s.last(); assert.equal(m.answer, '다 됐어요'); assert.deepEqual(m.files.map((x) => [x.name, x.size, x.ready]), [['여행 계획.txt', 16, true], ['_a_표.csv', 3, true]]); noUrl(m, s.b.out);
  const g = await s.get(m.files[0].fileId); assert.deepEqual([g.status, g.text, g.headers.get('content-length'), g.headers.get('x-content-type-options')], [200, '제주 2박 3일', '16', 'nosniff']);
  assert.equal(g.headers.get('content-disposition'), `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent('여행 계획.txt')}`);
  noUrl((await s.w.web('GET', `/v1/requests/${m.requestId}`)).body);
  assert.equal((await s.w.web('DELETE', `/v1/conversations/${s.conv}/messages`)).status, 204); assert.deepEqual(s.states(), []); // 대화를 지우면 파일 기록도
});

test('글 없이 파일만 만들면 답은 파일 이름이다', async (t) => {
  const s = await setup(t, { made: { answer: '', files: [PLAN] } }); assert.deepEqual(await s.say('파일만'), ['파일: 여행 계획.txt']); assert.equal(s.b.got.length, 1);
});

test('다른 사람이 있는 방에는 올리지 않고 받을 곳을 한 줄로 알린다. 방에서 허락하면 올린다', async (t) => {
  const s = await setup(t, { room: GROUP }); const a = await s.say('도츠, 계획'); assert.equal(s.b.got.length, 0); assert.equal(a.length, 2);
  assert.equal(a[1], '보내지 못한 파일 — 이어온 웹에서 받으세요: 여행 계획.txt'); assert.equal(s.w.fake.fileGets, 0); assert.deepEqual(s.states(), [['여행 계획.txt', 'held', 'room']]);
  const l = (await s.w.assistant('dots')).link; assert.equal(l.rooms[0].files, false);
  assert.equal((await s.w.web('PUT', `/v1/assistants/${l.linkId}/rooms`, { roomKey: GROUP, files: true })).status, 200); assert.equal((await s.w.assistant('dots')).link.rooms[0].files, true);
  assert.equal((await s.say('도츠, 다시')).length, 1); assert.equal(s.b.got.length, 1);
  await s.w.web('PUT', `/v1/assistants/${l.linkId}/rooms`, { roomKey: GROUP, files: false }); assert.equal((await s.say('도츠, 또')).length, 2); assert.equal(s.b.got.length, 1);
});

test('첨부를 못 보내는 메신저·한도 초과·잇마루가 못 받은 파일은 한 줄로 알리고 답은 그대로 간다', async (t) => {
  const s = await setup(t, { made: { answer: '답', files: [PLAN], missing: [{ name: '영상.mp4', reason: 'too_large' }] }, bot: { fileMax: 5 } });
  assert.deepEqual(await s.say('해 줘'), ['답', '보내지 못한 파일 — 이어온 웹에서 받으세요: 여행 계획.txt / Dots 앱에서 받으세요: 영상.mp4']);
  const m = await s.last(); assert.deepEqual(m.files.map((x) => x.ready), [true, false]); assert.equal((await s.get(m.files[1].fileId)).status, 404);
  const none = await setup(t, { bot: { files: false } }); assert.match((await none.say('해 줘'))[1], /이어온 웹에서 받으세요: 여행/);
});

test('다른 주소의 파일에는 열쇠를 보내지 않고, 넘기는 응답도 따라가지 않는다', async (t) => {
  const seen = []; const other = createServer((q, r) => { seen.push(q.headers.authorization ?? null); r.end('x'); }); await new Promise((r) => other.listen(0, '127.0.0.1', r)); t.after(() => other.close());
  const url = `http://127.0.0.1:${other.address().port}/a`; const s = await setup(t, { made: { answer: '답', files: [{ ...PLAN, url }] }, bot: {} });
  assert.match((await s.say('해 줘'))[1], /Dots 앱에서 받으세요: 여행 계획\.txt/); noUrl(s.b.out);
  const two = await setup(t); two.w.fake.fileFault = 'moved'; two.w.fake.elsewhere = url; assert.equal((await two.say('해 줘')).length, 2); assert.deepEqual(seen, []);
});

for (const [fault, where] of [['corrupt', '이어온 웹'], ['cut', '이어온 웹'], [503, '이어온 웹'], [404, 'Dots 앱']]) {
  test(`받기에 실패하면(${fault}) 깨진 파일을 보내지 않고 한 줄로 알린다`, async (t) => {
    const s = await setup(t); s.w.fake.fileFault = fault; await s.say('해 줘');
    await until(async () => { await s.b.bridge.deliverAssistants(); return s.b.out.some((x) => x.text.includes('보내지 못한 파일')); });
    assert.equal(s.b.got.length, 0); const notes = s.b.out.filter((x) => /보내지 못한/.test(x.text)); assert.equal(notes.length, 1); assert.ok(notes[0].text.includes(`${where}에서`), notes[0].text);
    assert.equal((await s.w.web('GET', '/v1/assistants')).body.account.state, 'paired'); const g = await s.get((await s.last()).files[0].fileId).catch(() => ({ status: 0 })); assert.ok(g.text == null || g.status !== 200 || g.status === 0, `${g.status}`);
    s.w.fake.fileFault = null; if (fault !== 404) assert.equal((await s.get((await s.last()).files[0].fileId)).text, PLAN.bytes);
  });
}

test('메신저가 바쁘다고 하면 기다려 한 번 보내고, 응답을 잃으면 다시 보내지 않고 알린다', async (t) => {
  const s = await setup(t); s.b.fileFails.push(Object.assign(new Error('x'), { retryable: true, retryAfter: 0.01 })); assert.equal((await s.say('하나')).length, 1); assert.equal(s.b.got.length, 1);
  s.b.fileFails.push(Object.assign(new Error('x'), { unsure: true, after: true })); const a = await s.say('둘'); assert.match(a[1], /^도착을 확인하지 못한 파일 — 오지 않았으면 이어온 웹에서 받으세요: 여행/);
  await new Promise((r) => setTimeout(r, 150)); await s.b.bridge.deliverAssistants(); assert.equal(s.b.got.length, 2); assert.equal(s.b.out.length, 4);
});

test('메신저가 꺼져 있던 동안 끝난 일은 답과 파일이 늦게라도 한 번 간다. 보내던 중 꺼진 파일은 다시 보내지 않는다', async (t) => {
  let dead = false; const s = await setup(t, { bot: { intercept: () => { if (dead) throw new Error('off'); return null; } } });
  s.say('느리게 하나').catch(() => {}); await until(() => s.w.fake.executed.length); dead = true; await new Promise((r) => setTimeout(r, 100)); // 기다리던 메신저가 꺼짐
  s.w.fake.finish('하나', '늦은 답'); const id = (await until(async () => (await s.last())?.answer === '늦은 답' && s.last())).requestId; await s.w.restart();
  const b = s.w.bot('telegram', { files: true, roomStore: s.b.roomStore }); await until(async () => { await b.bridge.deliverAssistants(); return s.b.got.length + b.got.length; }); await Promise.all([b.bridge.deliverAssistants(), b.bridge.deliverAssistants()]);
  assert.equal(s.b.got.length + b.got.length, 1); assert.equal([...s.b.out, ...b.out].filter((x) => /늦은 답/.test(x.text)).length, 1);
  s.sql("UPDATE assistant_files SET state = 'sending', touched_at = 1 WHERE request_id = ?", 'run', id); await b.bridge.deliverAssistants(); assert.equal(s.b.got.length + b.got.length, 1); assert.match(b.out.at(-1).text, /^도착을 확인하지 못한/);
}, { timeout: 20_000 });

test('답을 보낸 직후 메신저가 꺼지면 다시 켠 뒤 파일만 보낸다', async (t) => {
  let off = true; const s = await setup(t, { bot: { intercept: (p) => (off && /\/files$/.test(p) ? { status: 0 } : null) } }); assert.equal((await s.say('해 줘')).length, 1); assert.equal(s.b.got.length, 0); off = false;
  await until(async () => { await s.b.bridge.deliverAssistants(); return s.b.got.length; }); assert.equal(s.b.out.filter((x) => /Dots#/.test(x.text)).length, 1);
});

test('남의 파일·다른 방·방에서 뺀 비서의 파일은 받을 수 없고, 연결을 풀거나 대화를 지우면 기록도 사라진다', async (t) => {
  const s = await setup(t, { members: ['u_mem'], room: GROUP }); await s.say('도츠, 해 줘'); const f = (await s.w.web('GET', '/v1/assistants')).body.assistants.find((a) => a.link).link; const id = s.sql('SELECT file_id FROM assistant_files')[0].file_id;
  assert.equal((await s.get(id, 'web:u_mem')).status, 404); assert.equal((await s.get(id, 'nope')).status, 401); assert.equal((await s.get('nope')).status, 404);
  const bot = (b, m, p, body) => s.w.call('msg', m, p, body, { 'x-ieon-bot': b });
  assert.equal((await bot('telegram:default', 'GET', `/v1/assistant-files/${id}`)).status, 409); assert.equal((await bot('telegram:default', 'POST', `/v1/assistant-files/${id}`, { state: 'sending' })).status, 409); assert.equal((await bot('discord:default', 'POST', `/v1/assistant-files/${id}`, { state: 'sending' })).status, 404);
  await s.w.web('DELETE', `/v1/assistants/${f.linkId}`); await until(() => s.states().length === 0);
});

test('함께 부른 비서가 만든 파일도 온다', async (t) => {
  const s = await setup(t); await s.w.connect('duet'); await s.w.room('duet', DM); s.w.fake.makes = (who) => (who === 'duet' ? { files: [{ name: '듀엣.txt', bytes: 'd' }] } : null);
  await s.say('도츠 듀엣, 함께 해 줘'); assert.deepEqual(s.b.got.map((x) => x.name), ['듀엣.txt']);
  const duet = (await s.w.web('GET', '/v1/assistants')).body.assistants.find((x) => x.link && x.name === 'Duet').link; // 그 비서를 풀면 파일 기록도 사라진다
  await s.w.web('DELETE', `/v1/assistants/${duet.linkId}`); await until(() => s.states().length === 0);
});

test('텔레그램: 원본 그대로 문서로 보내고, 응답을 잃은 것과 분명한 거절을 가린다', async (t) => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; }); const stop = new AbortController(); t.after(() => stop.abort()); const sent = []; let next = { ok: true };
  globalThis.fetch = async (url, o) => { if (!/sendDocument/.test(url)) return new Promise((_, no) => stop.signal.addEventListener('abort', () => no(new Error('off')))); sent.push([url, o.body]); if (next instanceof Error) throw next; return Response.json(next); };
  const { pushFile } = runTelegram({ token: 'T', onMessage: async () => {}, log() {}, signal: stop.signal, retryMs: 5 }); assert.equal(pushFile.max, 50 * 1024 * 1024);
  const f = { name: '여행 계획.txt', type: 'text/plain', bytes: Buffer.from('제주') }; await pushFile({ chatId: '7', threadKey: '3' }, f);
  const d = sent[0][1]; assert.deepEqual([d.get('chat_id'), d.get('message_thread_id'), d.get('disable_content_type_detection'), d.get('document').name, await d.get('document').text()], ['7', '3', 'true', '여행 계획.txt', '제주']);
  const err = async (v) => { next = v; const e = await pushFile({ chatId: '7' }, f).then(() => null, (x) => x); assert.doesNotMatch(String(e.message), /botT/); return [Boolean(e.retryable), Boolean(e.unsure), Boolean(e.tooLarge), e.retryAfter ?? null]; };
  assert.deepEqual(await err({ ok: false, error_code: 429, parameters: { retry_after: 2 } }), [true, false, false, 2]); assert.deepEqual(await err({ ok: false, error_code: 413 }), [false, false, true, null]);
  assert.deepEqual(await err({ ok: false, error_code: 502 }), [false, true, false, null]); assert.deepEqual(await err(Object.assign(new Error('https://api.telegram.org/botT/'), {})), [false, true, false, null]);
  assert.deepEqual(await err(Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } })), [true, false, false, null]);
});
