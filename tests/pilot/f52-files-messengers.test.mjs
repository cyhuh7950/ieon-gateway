// F52-i: 비서가 만든 파일을 디스코드·슬랙에 첨부로 보내기. 실제 메신저에는 닿지 않는다(가짜 fetch·WebSocket)
import test from 'node:test';
import assert from 'node:assert/strict';
import { runDiscord, runSlack } from '../../src/pilot/messenger/platforms.mjs';

const FILE = { name: '여행 계획.txt', type: 'text/plain', bytes: Buffer.from('제주') };
const flags = (e) => [Boolean(e.retryable), Boolean(e.unsure), Boolean(e.tooLarge), e.retryAfter ?? null];
const RETRY = (s = null) => [true, false, false, s]; const UNSURE = [false, true, false, null]; const LARGE = [false, false, true, null]; const NO = [false, false, false, null];
const net = (code) => Object.assign(new Error('https://x/SECRET'), code ? { cause: { code } } : {});

function world(t, answer) {
  const real = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket }; const calls = []; const sockets = []; const stop = new AbortController(); const got = [];
  globalThis.fetch = async (url, o) => { const u = String(url); const r = answer(u, o, calls.length); if (!/connections\.open|auth\.test/.test(u)) calls.push([u, o]); if (r instanceof Error) throw r; return r; };
  globalThis.WebSocket = class { constructor() { sockets.push(this); } send() {} close() {} };
  t.after(() => { stop.abort(); Object.assign(globalThis, real); });
  return { calls, sockets, got, opt: { token: 'SECRET', appToken: 'SECRET', botToken: 'SECRET', log() {}, signal: stop.signal, onMessage: async (m, send) => { got.push([m, send]); } } };
}
const fail = async (push, addr) => { const e = await push(addr, FILE).then(() => null, (x) => x); assert.ok(e, '실패해야 함'); assert.doesNotMatch(String(e.message), /SECRET/); return flags(e); };

test('디스코드: 받은 방과 저장한 방에 첨부로 보내고, 실패의 뜻을 가린다', async (t) => {
  let next = () => Response.json({ id: '1' }); const w = world(t, () => next()); const { pushFile } = runDiscord(w.opt);
  await pushFile({ chatId: '77' }, FILE); const [u, o] = w.calls[0];
  assert.match(u, /\/channels\/77\/messages$/); assert.equal(o.headers.authorization, 'Bot SECRET'); assert.equal(o.headers['content-type'], undefined); // 경계 글자는 fetch가 붙인다
  assert.deepEqual([o.body.get('files[0]').name, await o.body.get('files[0]').text(), JSON.parse(o.body.get('payload_json')).attachments], ['여행 계획.txt', '제주', [{ id: 0, filename: '여행 계획.txt' }]]);
  w.sockets[0].onmessage({ data: JSON.stringify({ op: 0, t: 'MESSAGE_CREATE', d: { id: '5', channel_id: '88', content: '안녕', author: { id: '9' } } }) });
  await w.got[0][1].file(FILE); assert.match(w.calls[1][0], /\/channels\/88\/messages$/); assert.equal(w.got[0][1].file.max, pushFile.max);
  const e = (r) => { next = () => r; return fail(pushFile, { chatId: '77' }); };
  assert.deepEqual(await e(Response.json({ retry_after: 1.5 }, { status: 429 })), RETRY(1.5)); assert.deepEqual(await e(new Response('', { status: 413 })), LARGE); assert.deepEqual(await e(Response.json({ code: 40005 }, { status: 400 })), LARGE);
  assert.deepEqual(await e(Response.json({ code: 50013 }, { status: 403 })), NO); assert.deepEqual(await e(new Response('', { status: 502 })), UNSURE); assert.deepEqual(await e(net()), UNSURE); assert.deepEqual(await e(net('ECONNREFUSED')), RETRY());
});

test('슬랙: 올릴 곳을 받아 올린 뒤 방(과 스레드)에 붙인다. 붙이기 전의 끊김은 다시, 붙이는 중의 끊김은 모름', async (t) => {
  let bad = {}; const good = { getUploadURLExternal: () => Response.json({ ok: true, upload_url: 'https://files.slack.com/up/1', file_id: 'F1' }), 'files.slack.com': () => new Response('OK'), completeUploadExternal: () => Response.json({ ok: true }) };
  const w = world(t, (u) => { const k = Object.keys(good).find((x) => u.includes(x)); return k ? (bad[k] ?? good[k])() : Response.json({ ok: true, url: 'wss://x' }); });
  const { pushFile } = runSlack(w.opt); await pushFile({ chatId: 'C1', threadKey: '1.2' }, FILE);
  const [a, b, c] = w.calls; const q = new URLSearchParams(a[1].body); assert.deepEqual([q.get('filename'), q.get('length')], ['여행 계획.txt', String(FILE.bytes.length)]);
  assert.equal(b[0], 'https://files.slack.com/up/1'); assert.equal(Buffer.from(b[1].body).toString(), '제주'); assert.equal(b[1].headers?.authorization, undefined); // 토큰은 슬랙 API에만
  assert.deepEqual(JSON.parse(c[1].body), { files: [{ id: 'F1', title: '여행 계획.txt' }], channel_id: 'C1', thread_ts: '1.2' });
  while (!w.sockets.length) await new Promise((r) => setTimeout(r, 2));
  w.sockets[0].onmessage({ data: JSON.stringify({ type: 'events_api', payload: { event: { type: 'message', channel: 'D9', channel_type: 'im', user: 'U1', text: '안녕', ts: '3.4' } } }) });
  await w.got[0][1].file(FILE); assert.equal(JSON.parse(w.calls.at(-1)[1].body).channel_id, 'D9'); assert.equal('thread_ts' in JSON.parse(w.calls.at(-1)[1].body), false);
  const e = (k, r) => { bad = { [k]: () => r }; return fail(pushFile, { chatId: 'C1' }); }; const [G, U, C] = Object.keys(good);
  assert.deepEqual(await e(G, net()), RETRY()); assert.deepEqual(await e(G, Response.json({ ok: false, error: 'ratelimited' }, { status: 429, headers: { 'retry-after': '3' } })), RETRY(3)); assert.deepEqual(await e(G, Response.json({ ok: false, error: 'missing_scope' })), NO);
  assert.deepEqual(await e(U, net()), RETRY()); assert.deepEqual(await e(U, new Response('', { status: 500 })), RETRY()); assert.deepEqual(await e(U, new Response('', { status: 413 })), LARGE);
  assert.deepEqual(await e(C, net()), UNSURE); assert.deepEqual(await e(C, new Response('x', { status: 502 })), UNSURE); assert.deepEqual(await e(C, Response.json({ ok: false, error: 'not_in_channel' })), NO); assert.deepEqual(await e(C, net('ENOTFOUND')), RETRY());
});
