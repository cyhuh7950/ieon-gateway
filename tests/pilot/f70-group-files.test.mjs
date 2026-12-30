// 단체방 파일 비공개(2026-12-31 신산님): 단체방에는 파일·파일 이름·받는 주소·미리보기·첨부 정보가 하나도 나가지 않고, 안내는 한 문장뿐이다. 1:1 방과 웹은 그대로다. 모델·외부 접속 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';
import { startFakeA2a } from './fake-a2a.mjs';
import { hideFiles } from '../../src/pilot/assistant-privacy.mjs';

const DM = 'telegram:default:1'; const GROUP = 'telegram:default:-100'; const NOTICE = '개인 파일은 이어온 웹에서 확인하세요';
const sha = (b) => createHash('sha256').update(b).digest('hex'); const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const FILES = [{ name: '홍길동_진단서 최종.pdf', type: 'application/pdf', bytes: randomBytes(4321) }, { name: '급여-2026.xlsx', type: 'text/csv', bytes: 'a,b' }];
const G = { isGroup: true, called: true, title: '가족' };
async function setup(t, { modes = null, made = { answer: '다 됐어요', files: FILES }, bot = {}, ...o } = {}) {
  const w = await world(t, { start: async () => Object.assign(await startFakeA2a(), { makes: () => made, ...(modes ? { modes } : {}) }), ...o });
  await w.adopt('itm_test.caller-1'); await w.connect('dots'); const b = w.bot('telegram', { files: true, ...bot });
  await b.say(1, '/sessions'); await b.say(-100, '/sessions', G); await w.room('dots', DM); await w.room('dots', GROUP);
  const sql = (q, how = 'all', ...a) => { const db = new DatabaseSync(join(w.dir, 'pilot.db')); try { return db.prepare(q)[how](...a); } finally { db.close(); } };
  const inGroup = () => b.out.filter((x) => x.chat === '-100').map((x) => x.text);
  const raw = (path, room = GROUP) => w.call('msg', 'GET', path, undefined, { 'x-ieon-bot': 'telegram:default', 'x-ieon-room': encodeURIComponent(room), 'x-ieon-sender': '1' });
  return { w, b, sql, inGroup, raw, group: (text, x = {}) => b.say(-100, text, { ...G, ...x }), dm: (text, x) => b.say(1, text, x) };
}
// 이름·확장자를 뗀 이름·주소·종류·크기·지문
const SECRET = /진단서|홍길동|급여|\.pdf|\.xlsx|\/files\/|127\.0\.0\.1|https?:|application\/|text\/csv|"size"|sha256|[0-9a-f]{64}|fileId/i;
const clean = (...x) => assert.doesNotMatch(JSON.stringify(x), SECRET);

test('단체방: 파일이 여러 개여도 답과 안내 한 문장만 간다. 웹에는 이름과 파일이 그대로 있다', async (t) => {
  const s = await setup(t); assert.deepEqual(await s.group('도츠, 해 줘'), ['다 됐어요', NOTICE]);
  await nap(150); await s.b.bridge.deliverAssistants(); await s.b.bridge.deliverAssistants();
  assert.deepEqual(s.inGroup().filter((x) => x === NOTICE), [NOTICE]); assert.equal(s.b.got.length, 0); assert.equal(s.w.fake.fileGets, 0); clean(s.inGroup());
  assert.deepEqual(s.sql('SELECT state, reason FROM assistant_files').map((x) => [x.state, x.reason]), [['held', 'room'], ['held', 'room']]);
  const conv = s.sql('SELECT conversation_id AS c FROM assistant_files')[0].c; const m = (await s.w.web('GET', `/v1/conversations/${conv}/messages`)).body.messages.at(-1); assert.deepEqual(m.files.map((f) => f.name), FILES.map((f) => f.name));
  for (const [i, f] of m.files.entries()) { const r = await fetch(`${s.w.base}/v1/assistant-files/${f.fileId}`, { headers: { authorization: 'Bearer web' } }); assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(FILES[i].bytes)); }
});

test('단체방의 답 본문: 이름을 어떻게 적었든, 주소·링크·그림이 섞여도 가린다. /last로 다시 받아도 같다', async (t) => {
  const answer = ['요약입니다.', '홍길동_진단서 최종.pdf', '홍길동\\_진단서  최종\\.pdf', '`급여-2026.XLSX`와 급여-2026', '[홍길동_진단서 최종.pdf](https://itmaru.example/a2a/t/files/f)', '![그림](http://127.0.0.1:9/files/x)', encodeURIComponent('홍길동_진단서 최종.pdf'), '홍길동_진단서 최종.pdf'.normalize('NFD'), '/tmp/out/다른이름.pdf', '끝.'].join('\n');
  const s = await setup(t, { made: { answer, files: FILES } }); const a = await s.group('도츠, 해 줘'); assert.equal(a.length, 2); assert.equal(a[1], NOTICE); clean(a); assert.match(a[0], /^요약입니다\.\n\(개인 파일\)[\s\S]*끝\.$/);
  clean(await s.group('/last')); clean(s.inGroup()); assert.equal(s.b.got.length, 0); assert.equal(s.inGroup().filter((x) => x === NOTICE).length, 1);
  assert.equal((await s.dm('나에게'))[0], answer); assert.equal(s.b.got.length, 2); // 1:1 방은 그대로
});

test('파일만 만든 답, 잇마루가 못 받은 파일, 다른 주소의 파일도 같은 한 문장이다', async (t) => {
  let made = { answer: '', files: FILES }; const s = await setup(t); s.w.fake.makes = () => made;
  assert.deepEqual(await s.group('도츠, 하나'), ['다 됐어요.', NOTICE]);
  made = { answer: '답', files: [], missing: [{ name: FILES[0].name, reason: 'too_large' }] }; assert.deepEqual(await s.group('도츠, 둘'), ['답', NOTICE]);
  made = { answer: '답', files: [{ ...FILES[0], url: 'https://other.example/x' }] }; assert.deepEqual(await s.group('도츠, 셋'), ['답', NOTICE]); clean(s.inGroup()); assert.equal(s.b.got.length, 0);
});

test('전에 오간 파일의 이름과, 1:1에서 받은 파일의 이름도 단체방의 답에 나오지 않는다', async (t) => {
  let made = { answer: '답', files: FILES }; const s = await setup(t); s.w.fake.makes = () => made; await s.dm('만들어 줘'); assert.equal(s.b.got.length, 2);
  made = { answer: '아까 만든 홍길동_진단서 최종.pdf는 두 쪽이에요. https://news.example/a' }; assert.deepEqual(await s.group('도츠, 아까 것'), ['아까 만든 (개인 파일)는 두 쪽이에요. https://news.example/a']); // 파일이 없는 답의 보통 주소는 둔다
});

test('전에 켜 둔 "단체방에 올리기"는 더 듣지 않고, 옛 화면의 체크는 방을 건드리지 않고 거절한다', async (t) => {
  const s = await setup(t); s.sql("UPDATE assistant_rooms SET files = '1'", 'run'); assert.deepEqual(await s.group('도츠, 해 줘'), ['다 됐어요', NOTICE]); assert.equal(s.b.got.length, 0);
  const l = (await s.w.assistant('dots')).link; const r = await s.w.web('PUT', `/v1/assistants/${l.linkId}/rooms`, { roomKey: GROUP, files: true }); assert.deepEqual([r.status, r.body.error], [400, 'group_files_private']);
  const after = (await s.w.assistant('dots')).link.rooms; assert.equal(after.length, 2); assert.ok(after.every((g) => !('files' in g)));
});

test('메신저가 단체방 이름으로 서버를 직접 읽어도 이름·번호·내용이 나오지 않는다. 방을 모르면 단체방으로 본다', async (t) => {
  const s = await setup(t); await s.group('도츠, 해 줘'); const { request_id: id, conversation_id: conv, file_id: f } = s.sql('SELECT * FROM assistant_files')[0]; const bot = (method, path, body) => s.w.call('msg', method, path, body, { 'x-ieon-bot': 'telegram:default' });
  for (const p of [`/v1/requests/${id}`, `/v1/conversations/${conv}/messages`, `/v1/conversations/${conv}/cards`, `/v1/conversations/${conv}/approvals`, `/v1/tasks/${id}`, '/v1/tasks', '/v1/approvals', '/v1/conversations', `/v1/assistant-deliveries/${id}/files`]) { const r = await s.raw(p); clean(r.body); }
  clean((await bot('GET', `/v1/requests/${id}`)).body); assert.ok((await s.raw(`/v1/requests/${id}`)).body.answer);
  assert.equal((await bot('POST', `/v1/assistant-files/${f}`, { state: 'sending' })).status, 409); assert.equal((await bot('GET', `/v1/assistant-files/${f}`)).status, 409);
  s.sql("UPDATE assistant_files SET state = 'sending'", 'run'); assert.equal((await bot('GET', `/v1/assistant-files/${f}`)).status, 409); assert.equal(s.w.fake.fileGets, 0);
});

test('안내를 못 보내면 다시 보내되 한 번만 간다. 늦은 답도, 서버를 다시 켠 뒤에도 같다', async (t) => {
  const s = await setup(t); s.b.fails.push(null, Object.assign(new Error('x'), { retryable: false })); assert.deepEqual(await s.group('도츠, 하나'), ['다 됐어요']);
  await until(async () => { await Promise.all([s.b.bridge.deliverAssistants(), s.b.bridge.deliverAssistants()]); return s.inGroup().includes(NOTICE); }); await s.b.bridge.deliverAssistants(); assert.deepEqual(s.inGroup().slice(1), ['다 됐어요', NOTICE]); /* 맨 앞은 준비할 때의 목록 */ clean(s.inGroup());
  let dead = false; const late = await setup(t, { made: { answer: '홍길동_진단서 최종.pdf 완성', files: FILES }, bot: { intercept: () => { if (dead) throw new Error('off'); return null; } } });
  late.w.fake.makes = () => ({ files: FILES }); late.group('도츠, 느리게 하나').catch(() => {}); await until(() => late.w.fake.executed.length); dead = true; await nap(100); late.w.fake.finish('하나', '홍길동_진단서 최종.pdf 완성');
  await until(() => late.sql("SELECT 1 AS x FROM requests WHERE status = 'completed'").length); await late.w.restart(); const b = late.w.bot('telegram', { files: true, roomStore: late.b.roomStore });
  await until(async () => { await Promise.all([b.bridge.deliverAssistants(), b.bridge.deliverAssistants()]); return b.out.some((x) => x.text === NOTICE); }); await b.bridge.deliverAssistants();
  assert.deepEqual(b.out.map((x) => x.text), ['[Dots] (개인 파일) 완성', NOTICE]); assert.equal(b.got.length + late.b.got.length, 0);
}, { timeout: 20_000 });

test('실패 이유와 승인 안내에 파일이 나오면 안내 문구로 바꾼다. 다른 이유는 그대로다', async (t) => {
  const s = await setup(t); await s.group('도츠, 해 줘'); const { request_id: id, conversation_id: conv } = s.sql('SELECT * FROM assistant_files')[0];
  const set = (reason) => { s.sql("UPDATE requests SET status = 'failed', error_code = 'assistant_failed', answer = NULL WHERE request_id = ?", 'run', id); s.sql('UPDATE assistant_tasks SET reason = ? WHERE request_id = ?', 'run', reason, id); };
  set('새 이름.docx를 열 수 없음'); assert.equal((await s.raw(`/v1/requests/${id}`)).body.reason, NOTICE); clean(await s.group('/last')); assert.ok(s.inGroup().at(-1).endsWith(NOTICE));
  set('홍길동_진단서 최종을 못 읽음'); assert.equal((await s.raw(`/v1/requests/${id}`)).body.reason, NOTICE); set('한도 초과'); assert.equal((await s.raw(`/v1/requests/${id}`)).body.reason, '한도 초과');
  s.sql("UPDATE requests SET status = 'running' WHERE request_id = ?", 'run', id); const host = `h_itm_${(await s.w.assistant('dots')).link.linkId}`; const ap = s.w.app.store.addApproval(host, { requestId: id, kind: 'other', summary: '파일 쓰기 · /tmp/새 이름.docx', cwd: null, itemId: 'a1' }); assert.equal(ap.http, 201);
  const cards = (await s.raw(`/v1/conversations/${conv}/cards`)).body.cards; assert.ok(cards.some((c) => c.summary === NOTICE), JSON.stringify(cards)); assert.doesNotMatch(JSON.stringify(cards), /docx|새 이름/); assert.match(JSON.stringify((await s.w.web('GET', `/v1/conversations/${conv}/cards`)).body), /새 이름\.docx/);
});

test('단체방에서 보낸 첨부를 받지 못했을 때도 이름을 적지 않는다', async (t) => {
  const s = await setup(t, { modes: { dots: ['application/pdf'] } }); const files = [{ name: FILES[0].name, type: 'application/pdf', size: 3, get: async () => { throw new Error('x'); } }];
  const a = await s.group('도츠, 봐 줘', { files }); assert.equal(a.length, 1); assert.match(a[0], /파일을 받아 오지 못해/); clean(a); assert.ok((await s.dm('봐 줘', { files }))[0].endsWith(`(${FILES[0].name})`)); // 1:1에서는 어느 파일인지 알린다
});

test('두 사람: 서로의 파일은 주소를 알아도 받을 수 없고, 연결을 풀고 다시 이어도 전 파일은 나오지 않는다', async (t) => {
  const s = await setup(t, { members: ['u_mem'] }); await s.group('도츠, 해 줘'); await s.dm('나에게'); assert.deepEqual(s.b.got.map((x) => [x.chat, x.name, sha(x.bytes)]), FILES.map((f) => ['1', f.name, sha(f.bytes)]));
  const ids = s.sql('SELECT file_id FROM assistant_files').map((x) => x.file_id); assert.equal(ids.length, 4); const get = (id, who) => fetch(`${s.w.base}/v1/assistant-files/${id}`, { headers: who ? { authorization: `Bearer ${who}` } : {} }).then((r) => r.status);
  for (const id of ids) assert.deepEqual([await get(id, 'web:u_mem'), await get(id, null), await get(id, 'web')], [404, 401, 200]);
  await s.w.web('DELETE', `/v1/assistants/${(await s.w.assistant('dots')).link.linkId}`); await until(() => !s.sql('SELECT 1 AS x FROM assistant_files').length); for (const id of ids) assert.equal(await get(id, 'web'), 404);
  await until(async () => !(await s.w.assistant('dots')).link); await s.w.connect('dots'); await s.w.room('dots', GROUP); await s.w.room('dots', DM); const n = s.b.got.length; assert.deepEqual(await s.group('도츠, 다시'), ['다 됐어요', NOTICE]); assert.equal(s.b.got.length, n); await s.dm('다시'); assert.equal(s.b.got.length, n + 2);
});

test('링크는 통째로 한 낱말로 가리고, 다른 주소의 보통 링크는 파일이 없을 때만 둔다', () => {
  const own = { word: 'X', own: ['a.pdf'] }; assert.equal(hideFiles('[a.pdf](https://h.example/f/1) 와 ![그림](/files/a(1).png), (https://h.example/f/2)', own), 'X 와 X, (X)');
  const o = { word: 'X', origins: ['https://itm.example'] }; assert.equal(hideFiles('[받기](https://itm.example/f/1) [뉴스](https://news.example/a)', o), 'X [뉴스](https://news.example/a)');
});

test('이름 가리기: 비슷한 보통 낱말은 두고, 긴 글도 빠르다', () => {
  const o = { word: 'X', own: ['a.txt'] }; assert.equal(hideFiles('a.txt, data.csv, banana', o), 'X, data.csv, banana'); assert.equal(hideFiles('see file', { word: 'X', own: ['file'] }), 'see file');
  assert.equal(hideFiles('메모를 읽음', { word: 'X', known: ['메모'] }), '메모를 읽음'); const at = Date.now(); hideFiles('가'.repeat(200_000), { ...o, known: Array.from({ length: 2000 }, (_, i) => `문서_${i}.txt`) }); assert.ok(Date.now() - at < 2000);
});
