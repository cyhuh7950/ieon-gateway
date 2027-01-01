// F52-k: 비서에게 파일·음성·영상 보내기. 메신저와 웹에서 받은 파일이 A2A raw 파트로 한 번만 간다. 시험용 A2A 서버와 가짜 메신저. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { runDiscord, runSlack, runTelegram } from '../../src/pilot/messenger/platforms.mjs';
import { runLine } from '../../src/pilot/messenger/line.mjs';
import { accepts, fileModes, typeOf, UPLOAD } from '../../src/pilot/upload-types.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100';
const MODES = ['text/plain', 'image/png', 'image/jpeg', 'audio/ogg', 'application/pdf', 'video/mp4'];
const file = (name, type, text, o = {}) => ({ name, type, size: Buffer.byteLength(text), get: async () => Buffer.from(text), ...o });
const PDF = () => file('계획.pdf', 'application/pdf', '%PDF 제주'); const VOICE = () => file('voice_1.ogg', 'audio/ogg', 'OggS');
async function setup(t, { modes = { dots: MODES }, room = DM, ...o } = {}) {
  const w = await world(t, { start: async () => Object.assign(await startFakeA2a(), { modes }), ...o });
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const b = w.bot('telegram'); const chat = room.split(':')[2]; const group = room === GROUP;
  const say = (text, files, x = {}) => b.say(chat, text, { ...(group ? { isGroup: true, called: true, title: '가족' } : {}), ...(files ? { files, fileOnly: true } : {}), ...x });
  await say('/sessions'); await w.room('dots', room);
  const conv = (await w.assistant('dots')).link.conversationId;
  const sql = (q, ...a) => { const db = new DatabaseSync(join(w.dir, 'pilot.db')); try { return db.prepare(q).all(...a); } finally { db.close(); } };
  const ran = () => w.fake.executed.map((x) => [x.assistant, x.text, x.files.map(([n, ty, by]) => [n, ty, by.toString()])]).filter((x) => !/IEON-/.test(x[1]));
  const left = () => sql('SELECT COUNT(*) AS n FROM assistant_uploads WHERE bytes IS NOT NULL')[0].n;
  const up = async (name, bytes, { type = 'application/pdf', token = 'web', to = conv } = {}) => { const r = await fetch(`${w.base}/v1/conversations/${to}/files`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': type, ...(name === null ? {} : { 'x-ieon-file': encodeURIComponent(name) }) }, body: bytes }); return { status: r.status, body: await r.json() }; };
  const post = (body, key = `k-${randomUUID()}`) => w.web('POST', `/v1/conversations/${conv}/requests`, body, { 'idempotency-key': key });
  return { w, b, say, conv, sql, ran, left, up, post };
}

test('1:1 방: 글과 파일이 함께 한 번 가고, 비서가 받은 뒤에는 내용을 지운다', async (t) => {
  const s = await setup(t); const a = await s.say('요약해 줘', [PDF(), VOICE()]);
  assert.deepEqual(s.ran(), [['dots', '요약해 줘', [['계획.pdf', 'application/pdf', '%PDF 제주'], ['voice_1.ogg', 'audio/ogg', 'OggS']]]]); assert.equal(a.length, 1);
  assert.equal(s.left(), 0); const m = (await s.w.web('GET', `/v1/conversations/${s.conv}/messages`)).body.messages.at(-1); assert.deepEqual([m.question, m.attached], ['요약해 줘', ['계획.pdf', 'voice_1.ogg']]);
  assert.equal((await s.w.web('DELETE', `/v1/conversations/${s.conv}/messages`)).status, 204); assert.equal(s.sql('SELECT * FROM assistant_uploads').length, 0);
});

test('기능 표시: 파일을 붙인 의뢰가 끝나면 "확인됨", 거절되면 그대로 "아직 확인 못 함"', async (t) => {
  const s = await setup(t); const files = async () => (await s.w.assistant('dots')).capabilities.files; assert.equal(await files(), 'unverified');
  await s.say('글만'); assert.equal(await files(), 'unverified');
  s.w.fake.fault = (name) => (name === 'SendMessage' ? 413 : null); await s.say('거절', [PDF()]); s.w.fake.fault = null; assert.equal(await files(), 'unverified');
  await s.say('요약해 줘', [PDF()]); assert.equal(await files(), 'verified');
});

test('글 없이 음성만 보내도 되고, 비서에게는 파일만 간다', async (t) => {
  const s = await setup(t); await s.say('', [VOICE()]); assert.deepEqual(s.ran(), [['dots', '', [['voice_1.ogg', 'audio/ogg', 'OggS']]]]); assert.equal(s.w.fake.executed.at(-1).parts, 1);
  const m = (await s.w.web('GET', `/v1/conversations/${s.conv}/messages`)).body.messages.at(-1); assert.equal(m.question, '보낸 파일: voice_1.ogg'); assert.equal(m.attached, undefined);
});

test('보낼 수 없으면 아무것도 맡기지 않고 까닭 한 줄: 종류·크기·개수·받아 오기 실패·슬랙 권한', async (t) => {
  const s = await setup(t); const no = (code) => async () => { throw Object.assign(new Error('x'), { code }); };
  const one = async (files, re, x) => { const a = await s.say('봐 줘', files, x); assert.equal(a.length, 1); assert.match(a[0], re); };
  await one([PDF(), file('a.zip', 'application/zip', 'z')], /종류.*a\.zip/); await one([file('큰.pdf', 'application/pdf', 'x', { size: UPLOAD.bytes + 1 })], /20MB/); await one([{ ...PDF(), size: null, get: no('too_large') }], /20MB/);
  await one(Array.from({ length: 11 }, PDF), /10개/); await one([{ ...PDF(), get: no('failed') }], /받아 오지 못해.*계획\.pdf/); await one([file('빈.pdf', 'application/pdf', '')], /빈 파일/);
  assert.deepEqual(s.ran(), []); await s.say('이제', [PDF()]); assert.equal(s.ran().length, 1);
});

test('아직 파일을 받지 않는 비서: 받아 오지도 않고 알린다. 카드가 받는다고 바뀌면 된다', async (t) => {
  const s = await setup(t, { modes: {}, timing: { healthMs: 40 } }); let got = 0; const f = { ...PDF(), get: async () => { got += 1; return Buffer.from('p'); } };
  assert.match((await s.say('봐 줘', [f]))[0], /아직 파일을 받지 못해요/); assert.equal(got, 0); assert.equal((await s.up('a.txt', 'x', { type: 'text/plain' })).body.error, 'assistant_no_files');
  const view = async () => (await s.w.web('GET', '/v1/conversations')).body.conversations.find((c) => c.conversationId === s.conv).takesFiles; assert.equal(await view(), false);
  s.w.fake.modes = { dots: MODES }; await until(view); await s.say('봐 줘', [f]); assert.equal(s.ran().length, 1);
});

test('비서가 아닌 대화의 파일: 1:1은 한 줄, 부르지 않은 단체방은 조용히', async (t) => {
  const s = await setup(t); const b = s.w.bot('telegram', { botId: 'b2' });
  assert.match((await b.say('5', '', { files: [PDF()], fileOnly: true }))[0], /비서에게만/); assert.deepEqual(await b.say('-7', '', { isGroup: true, files: [PDF()], fileOnly: true }), []);
});

test('단체방: 부르지 않은 사진에는 답하지 않고, 이름만 적은 사진은 비서에게 간다', async (t) => {
  const s = await setup(t, { room: GROUP }); assert.deepEqual(await s.say('', [PDF()], { called: false }), []); assert.deepEqual(s.ran(), []);
  await s.say('도츠', [PDF()], { called: false }); assert.deepEqual(s.ran().map((x) => [x[1], x[2].length]), [['', 1]]);
});

test('함께 부른 비서에게도 같은 파일이 가고, 하나라도 받지 못하면 보내지 않는다', async (t) => {
  const s = await setup(t); await s.w.connect('duet'); await s.w.room('duet', DM);
  assert.match((await s.say('도츠 듀엣, 비교해', [PDF()]))[0], /아직 파일을 받지 못해요/); assert.deepEqual(s.ran(), []);
});
test('함께 부른 비서도 받는 종류면 모두에게 간다', async (t) => {
  const s = await setup(t, { modes: { dots: MODES, duet: MODES } }); await s.w.connect('duet'); await s.w.room('duet', DM); await s.say('도츠 듀엣, 비교해', [PDF()]);
  assert.deepEqual(s.ran().map((x) => [x[0], x[2].length]).sort(), [['dots', 1], ['duet', 1]]); assert.equal(s.left(), 0);
});

test('응답을 잃으면 같은 번호·같은 파일로 되묻고 한 번만 실행한다. 다시 켜도 같다', async (t) => {
  const s = await setup(t); let n = 0; s.w.fake.fault = (name, b) => (name === 'SendMessage' && b.params.message.parts.some((p) => p.raw) && n++ < 2 ? 'after' : null);
  await s.say('요약', [PDF()]); await until(() => s.left() === 0); assert.equal(s.ran().length, 1);
  const sent = s.w.fake.requests.filter((r) => r.method === 'SendMessage' && r.params.message.parts.some((p) => p.raw)); assert.ok(sent.length >= 2); assert.equal(new Set(sent.map((r) => JSON.stringify(r.params.message))).size, 1);
  s.w.fake.fault = (name) => (name === 'SendMessage' ? 'before' : null); const { fileId } = (await s.up('b.pdf', 'B')).body; const id = (await s.post({ question: '둘', files: [fileId] })).body.requestId;
  await until(() => s.sql('SELECT sent FROM assistant_tasks WHERE request_id = ?', id)[0]?.sent); await s.w.restart(() => { s.w.fake.fault = null; });
  await s.w.status(id, 'completed'); assert.deepEqual(s.ran().at(-1), ['dots', '둘', [['b.pdf', 'application/pdf', 'B']]]); assert.equal(s.ran().length, 2);
});

test('잇마루의 거절(413·종류)은 실행 안 됨으로 끝나고 다시 보내지 않으며 내용도 지운다', async (t) => {
  const s = await setup(t); s.w.fake.fault = (name) => (name === 'SendMessage' ? 413 : null); assert.match((await s.say('a', [PDF()]))[0], /20MB/); await until(async () => { s.w.app.store.assistants.sweepUploads(0); return s.left() === 0; });
  s.w.fake.fault = (name) => (name === 'SendMessage' ? 'limit' : null); assert.match((await s.say('a2', [PDF()]))[0], /너무 크거나 많아/); assert.deepEqual(s.ran(), []);
  s.w.fake.fault = null; s.w.fake.modes = { dots: ['text/plain'] }; assert.match((await s.say('b', [PDF()]))[0], /종류/); assert.deepEqual(s.ran(), []);
});

test('잇마루가 바쁘다고 하면(429) 파일을 버리지 않고 기다렸다 한 번만 맡긴다. 글만 보낼 때는 전처럼 바로 알린다', async (t) => {
  const s = await setup(t, { timing: { fileBusyMs: 20_000 } }); let n = 0; s.w.fake.fault = (name) => (name === 'SendMessage' && n++ < 1 ? 429 : null);
  await s.say('요약', [PDF()]); assert.equal(s.w.fake.used.filter((x) => x.name === 'SendMessage' && x.body.params.message.parts.some((p) => p.raw)).length, 2); assert.equal(s.ran().length, 1); assert.equal(s.left(), 0);
  n = 0; await s.say('글만'); assert.equal(n, 1); assert.equal(s.ran().length, 1);
});
test('계속 바쁘면 정한 시간 뒤 실행 안 됨으로 끝낸다', async (t) => {
  const s = await setup(t, { timing: { fileBusyMs: 50 } }); s.w.fake.fault = (name) => (name === 'SendMessage' ? 429 : null); await s.say('요약', [PDF()]); assert.deepEqual(s.ran(), []);
  assert.equal(s.sql("SELECT status FROM requests ORDER BY rowid DESC LIMIT 1")[0].status, 'failed');
});

test('웹: 올린 사람·대화가 다르거나 이미 쓴 파일은 쓸 수 없고, 같은 메시지가 다시 와도 한 번만', async (t) => {
  const s = await setup(t, { members: ['u_mem'] }); const f = (await s.up('../a/계획.pdf', 'P')).body; assert.equal(f.name, '_a_계획.pdf');
  assert.equal((await s.up('a.pdf', 'P', { token: 'web:u_mem' })).status, 404); assert.equal((await s.up('a.pdf', 'P', { to: 'c_codex' })).body.error, 'files_not_here'); assert.equal((await s.up(null, 'P')).status, 400); assert.equal((await s.up('a.exe', 'P', { type: 'application/x-msdownload' })).status, 415);
  assert.equal((await s.up('a.pdf', Buffer.alloc(UPLOAD.bytes + 1))).status, 413);
  const msg = (body, key) => s.w.call('msg', 'POST', `/v1/conversations/${s.conv}/requests`, body, { 'idempotency-key': key, 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(DM), 'x-ieon-sender': '1' });
  assert.equal((await msg({ question: 'x', files: [f.fileId] }, 'k-msg-000001')).body.error, 'files_gone'); assert.equal((await s.post({ question: '', files: [] })).status, 400); assert.equal((await s.post({ question: 'x', files: [f.fileId, f.fileId] })).status, 400);
  const r = await s.post({ question: '', files: [f.fileId] }, 'k-same-00001'); assert.equal(r.status, 202); await s.w.status(r.body.requestId, 'completed'); assert.equal((await s.post({ question: 'x', files: [f.fileId] })).body.error, 'files_gone');
  const again = (await s.up('../a/계획.pdf', 'P')).body; const r2 = await s.post({ question: '', files: [again.fileId] }, 'k-same-00001'); assert.equal(r2.body.requestId, r.body.requestId); assert.equal(s.ran().length, 1); assert.equal(s.left(), 0);
  for (let i = 0; i < 12; i++) await s.up(`${i}.pdf`, 'P'); assert.equal(s.left(), UPLOAD.count); s.w.app.store.assistants.sweepUploads(Date.now() + 1000); assert.equal(s.left(), 0);
});

test('종류 정하기: 밝힌 종류, 없으면 확장자. 글과 JSON만 받는 카드는 파일을 받지 않는다', () => {
  assert.deepEqual([typeOf('a.PDF', ''), typeOf('a.txt', 'text/plain; charset=utf-8'), typeOf('a.mp3', 'audio/mp3'), typeOf('a', null), typeOf('a.docx', 'application/octet-stream').slice(-8)], ['application/pdf', 'text/plain', 'audio/mpeg', 'application/octet-stream', 'document']);
  assert.deepEqual(fileModes(['text/plain', 'application/json']), []); assert.deepEqual(fileModes(null), []); assert.deepEqual(fileModes(['text/plain', 'image/png', 3, 'x']), ['text/plain', 'image/png']); assert.equal(accepts(['image/*'], 'image/png'), true); assert.equal(accepts(['image/png'], 'image/jpeg'), false);
});

// --- 메신저마다 받은 파일을 읽는 일(가짜 fetch·WebSocket) ---
function net(t, answer) {
  const real = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket }; const calls = []; const sockets = []; const stop = new AbortController(); const got = [];
  globalThis.fetch = async (url, o = {}) => { calls.push([String(url), o]); const r = await answer(String(url), o); if (r instanceof Error) throw r; return r; };
  globalThis.WebSocket = class { constructor() { sockets.push(this); } send() {} close() {} };
  t.after(() => { stop.abort(); Object.assign(globalThis, real); });
  return { calls, sockets, got, opt: { token: 'SECRET', appToken: 'SECRET', botToken: 'SECRET', log() {}, signal: stop.signal, onMessage: async (m, send) => { got.push(m); void send; } }, stop };
}
const code = async (f) => { const e = await f.get().then(() => null, (x) => x); assert.doesNotMatch(String(e.message) + JSON.stringify(e), /SECRET|https/); return e.code; };

test('텔레그램: 사진·음성·문서와 설명을 읽고, 묶음 사진은 한 번에 모은다', async (t) => {
  let batch; let info = { ok: true, result: { file_path: 'photos/1.jpg' } }; let body = () => new Response('JPG');
  const w = net(t, (u) => { if (/getMe/.test(u)) return Response.json({ ok: true, result: { username: 'b' } }); if (/getUpdates/.test(u)) { if (!batch) return new Promise((_, no) => w.stop.signal.addEventListener('abort', () => no(new Error('off')))); const r = batch; batch = null; return Response.json({ ok: true, result: r }); } return /getFile/.test(u) ? Response.json(info) : body(); });
  const chat = { id: 1, type: 'private' }; const from = { id: 1, first_name: 'S' }; const photo = [{ file_id: 's', file_size: 1 }, { file_id: 'L', file_size: 3 }];
  batch = [{ message_id: 1, photo, caption: '@b 이거', media_group_id: 'g' }, { message_id: 2, photo, media_group_id: 'g' }, { message_id: 3, voice: { file_id: 'v', mime_type: 'audio/ogg', file_size: 9 } }, { message_id: 4, document: { file_id: 'd', file_name: '표.pdf', mime_type: 'application/pdf', file_size: 5 } }, { message_id: 5, sticker: {} }].map((m, i) => ({ update_id: i, message: { chat, from, ...m } }));
  runTelegram({ ...w.opt, retryMs: 5, albumMs: 30 }); await until(() => w.got.length === 3); const [v, d, g] = w.got;
  assert.deepEqual([v, d, g].map((m) => [m.text, m.fileOnly, m.files.map((f) => [f.name, f.type, f.size])]), [['', true, [['voice_3.ogg', 'audio/ogg', 9]]], ['', true, [['표.pdf', 'application/pdf', 5]]], ['이거', true, [['photo_1.jpg', 'image/jpeg', 3], ['photo_2.jpg', 'image/jpeg', 3]]]]);
  assert.equal((await g.files[0].get()).toString(), 'JPG'); assert.equal(JSON.parse(w.calls.at(-2)[1].body).file_id, 'L'); assert.match(w.calls.at(-1)[0], /\/file\/botSECRET\/photos\/1\.jpg$/);
  body = () => new Response('x', { status: 500 }); assert.equal(await code(d.files[0]), 'failed'); body = () => new Error('https://SECRET'); assert.equal(await code(d.files[0]), 'failed'); body = () => new Response('x', { headers: { 'content-length': String(UPLOAD.bytes + 1) } }); assert.equal(await code(d.files[0]), 'too_large'); info = { ok: false, description: 'Bad Request: file is too big' }; assert.equal(await code(d.files[0]), 'too_large');
});

test('디스코드: 글 없는 첨부도 받고, 글이 있으면 전처럼 글로도 쓴다', async (t) => {
  const w = net(t, () => new Response('PNG')); runDiscord(w.opt); const put = (d) => w.sockets[0].onmessage({ data: JSON.stringify({ op: 0, t: 'MESSAGE_CREATE', d: { id: '5', channel_id: '8', author: { id: '9' }, content: '', ...d } }) });
  const a = { filename: 'a.png', content_type: 'image/png', size: 3, url: 'https://cdn.discordapp.com/a' }; put({ attachments: [a, a] }); put({ content: '봐', attachments: [a] }); put({}); put({ content: '글' });
  assert.deepEqual(w.got.map((m) => [m.text, m.files?.length, m.fileOnly]), [['', 2, true], ['봐', 1, false], ['글', undefined, undefined]]); assert.equal((await w.got[0].files[0].get()).toString(), 'PNG'); assert.equal(w.calls.at(-1)[1].headers, undefined);
});

test('슬랙: 파일을 봇 토큰으로 받고, 권한이 없어 로그인 화면이 오면 가린다. 토큰은 슬랙 주소에만', async (t) => {
  let body = () => new Response('PDF', { headers: { 'content-type': 'application/pdf' } }); const w = net(t, (u) => (/files\.slack/.test(u) ? body() : Response.json({ ok: true, url: 'wss://x' }))); runSlack(w.opt); await until(() => w.sockets.length);
  const put = (ev) => w.sockets[0].onmessage({ data: JSON.stringify({ type: 'events_api', payload: { event: { type: 'message', channel: 'D1', channel_type: 'im', user: 'U', ts: '1', ...ev } } }) }); const f = { name: 'a.pdf', mimetype: 'application/pdf', size: 3, url_private_download: 'https://files.slack.com/a' };
  put({ subtype: 'file_share', text: '봐', files: [f, { mode: 'tombstone' }] }); put({ subtype: 'message_changed', text: 'x' }); put({ subtype: 'file_share', files: [{ ...f, url_private_download: 'https://evil.example/a' }] });
  assert.deepEqual(w.got.map((m) => [m.text, m.files.length]), [['봐', 1], ['', 1]]); assert.equal((await w.got[0].files[0].get()).toString(), 'PDF'); assert.equal(w.calls.at(-1)[1].headers.authorization, 'Bearer SECRET');
  body = () => new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }); assert.equal(await code(w.got[0].files[0]), 'scope'); const n = w.calls.length; assert.equal(await code(w.got[1].files[0]), 'scope'); assert.equal(w.calls.length, n);
});

test('라인: 사진 묶음을 모으고, 준비 중인 영상은 기다려 받는다. 단체방 파일은 조용히 넘긴다', async (t) => {
  const got = []; const stop = new AbortController(); t.after(() => stop.abort()); let items; let wait = 2; const calls = [];
  const ev = (id, message, source = { type: 'user', userId: 'U1' }) => ({ type: 'message', webhookEventId: id, replyToken: 'r', source, message }); const set = { id: 's', total: 2 };
  const raw = JSON.stringify({ events: [ev('1', { type: 'image', id: 'i1', imageSet: set }), ev('2', { type: 'image', id: 'i2', imageSet: set }), ev('3', { type: 'video', id: 'v', contentProvider: { type: 'line' } }), ev('4', { type: 'file', id: 'f', fileName: '표.pdf', fileSize: 4 }), ev('5', { type: 'image', id: 'g' }, { type: 'group', groupId: 'G', userId: 'U1' }), ev('6', { type: 'sticker', id: 'x' })] });
  items = [{ raw, signature: createHmac('sha256', 'CH').update(raw).digest('base64') }];
  const fetchImpl = async (u, o) => { calls.push([String(u), o]); if (/poll/.test(u)) { const x = items; items = null; return x ? Response.json({ items: x }) : new Promise((_, no) => stop.signal.addEventListener('abort', () => no(new Error('off')))); } if (/content/.test(u)) return wait-- > 0 ? new Response(null, { status: 202 }) : new Response('MP4'); return Response.json({ displayName: 'b' }); };
  runLine({ relayUrl: 'http://r', relayToken: 'R', accessToken: 'SECRET', channelSecret: 'CH', log() {}, signal: stop.signal, fetchImpl, contentRetryMs: 1, albumMs: 500, onMessage: async (m) => { got.push(m); } });
  await until(() => got.length === 3); const by = (n) => got.find((m) => m.files[0].name === n);
  assert.deepEqual(by('photo_i1.jpg').files.map((f) => f.name), ['photo_i1.jpg', 'photo_i2.jpg']); assert.deepEqual([by('표.pdf').files[0].type, by('표.pdf').files[0].size], ['application/pdf', 4]);
  assert.equal((await by('video_v.mp4').files[0].get()).toString(), 'MP4'); assert.equal(calls.at(-1)[0], 'https://api-data.line.me/v2/bot/message/v/content'); assert.equal(calls.filter(([u]) => /reply|push/.test(u)).length, 0);
});
