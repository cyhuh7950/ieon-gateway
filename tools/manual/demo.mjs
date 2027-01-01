// 사용 설명서 그림용 가짜 환경(모델 0, 실제 계정·대화·열쇠 없음). 127.0.0.1에만 PC형·허브·앱 화면을 띄우고, 가짜 PC가 미리 써 둔 답을 돌려준다.
// 사용: node tools/manual/demo.mjs [ko|en] [정보 파일]  → 정보 파일에 주소를 적는다. 끄려면 Ctrl+C.
// 엔진 폴더(CODEX_HOME·CLAUDE_CONFIG_DIR·사용자 폴더)를 임시 폴더로 바꾸고 시작하므로 이 PC의 실제 로그인·대화는 읽지 않는다.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const LANG = process.argv[2] === 'en' ? 'en' : 'ko'; const EN = LANG === 'en'; const T = (ko, en) => (EN ? en : ko);
const INFO = process.argv[3] ?? 'demo.json';
const home = mkdtempSync(join(tmpdir(), 'ieon-manual-'));
const dirs = { codex: join(home, 'codex'), claude: join(home, 'claude'), work: process.env.MANUAL_WORK ?? join(import.meta.dirname, '../../.local/manual-demo/work') }; // 작업 폴더는 임시 폴더로 등록할 수 없다
for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
Object.assign(process.env, { HOME: home, USERPROFILE: home, CODEX_HOME: dirs.codex, CLAUDE_CONFIG_DIR: dirs.claude });
writeFileSync(join(dirs.codex, 'auth.json'), '{}'); // 로그인된 것처럼 보이게(내용 없음)
const { world } = await import('../../tests/pilot/assistants-world.mjs');
const { createDeviceAdmin } = await import('../../src/pilot/device-admin.mjs');

const sha = (s) => createHash('sha256').update(s).digest('hex');
const off = []; const t = { after: (fn) => off.push(fn) };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (n) => `01a18790-0000-7000-8000-0000000000${n}`;
const S = { pay: id('a1'), blog: id('a2'), tax: id('a3'), trip: id('a4') };
const LABEL = { pay: T('결제 모듈 작업', 'Payment module work'), blog: T('블로그 글쓰기', 'Blog writing'), tax: T('세무 상담', 'Tax advice') };
const THREADS = [['pay', LABEL.pay, 'D:/work/payment', 1], ['blog', LABEL.blog, 'D:/work/blog', 5], ['tax', LABEL.tax, 'D:/work/tax', 26], ['trip', T('여행 준비 자료 정리', 'Trip planning notes'), 'D:/work/trip', 50]]
  .map(([k, title, workingDirectory, h]) => ({ threadId: S[k], title, workingDirectory, updatedAt: new Date(Date.now() - h * 3600_000).toISOString() }));
const STAFF = { pay: [T('코덱스', 'Codex'), '🛠'], blog: [T('작가', 'Writer'), '✍️'], tax: [T('세무봇', 'TaxBot'), '🧾'] };
const ANSWERS = [
  [S.pay, T('환불', 'refund'), T('환불 처리 테스트 2개를 고쳐서, 이제 12개 모두 통과해요.', 'I fixed the 2 refund tests, and now all 12 pass.')],
  [S.pay, '', T('어제는 결제 모듈 정리를 마쳤고, 테스트 12개 중 10개가 통과했어요. 남은 2개는 환불 처리 부분이에요.', 'Yesterday I finished cleaning up the payment module, and 10 of 12 tests passed. The other 2 are in refund handling.')],
  [S.tax, '', T('부가가치세는 1기분을 7월 25일까지 신고해요. 매출·매입 세금계산서를 먼저 모아 두세요. (참고용 답변)', 'File the first-half VAT return by July 25. Collect your sales and purchase invoices first. (For reference only)')],
  [S.blog, '', T('세무봇의 답을 쉬운 말로 풀어 소개 글 초안을 썼어요. 제목은 "7월 부가세, 이것만 챙기세요"예요.', 'I turned TaxBot\'s answer into a plain-language draft titled "July VAT: just remember these".')],
];
const answer = (ref, q) => ANSWERS.find(([s, k]) => s === ref && q.includes(k))?.[2] ?? T('네, 알겠습니다.', 'Sure, got it.');

// 가짜 PC: 질문을 가져가 예시 답을 돌려준다. 작업 모드 대화는 승인 카드를 올리고 사람이 정할 때까지 기다린다.
function pc(base, token, { admin = null } = {}) {
  let on = true; off.push(() => { on = false; });
  const h = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-ieon-health': JSON.stringify({ codexShared: 'false', claudeChannel: 'up', codexKind: 'subscription', codexDefaultId: 'pc_default' }) };
  const call = async (p, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: h, body: body && JSON.stringify(body) }); return { status: r.status, body: r.status === 200 || r.status === 201 ? await r.json() : null }; };
  const run = async (job) => {
    if (job.question.includes(T('천천히', 'slowly'))) return; // 처리 중 화면용
    await wait(500); let text = answer(job.sessionRef, job.question);
    if (job.workMode) {
      const a = await call('/v1/device/approvals', 'POST', { requestId: job.requestId, kind: 'command', summary: 'npm test -- refund', cwd: 'D:\\work\\payment' });
      for (let st = 'pending'; a.status === 201 && st === 'pending'; await wait(300)) { if (!on) return; st = (await call('/v1/device/approvals/' + a.body.approvalId)).body?.status; if (st === 'allowed') await call(`/v1/device/approvals/${a.body.approvalId}/result`, 'POST', { outcome: 'completed', exitCode: 0 }); }
    }
    await call(`/v1/device/jobs/${job.requestId}/result`, 'POST', { status: 'completed', answer: text, usage: { inputTokens: 5200, outputTokens: 900 } });
  };
  (async () => { while (on) { try { const j = await call('/v1/device/jobs'); if (j.status === 200) run(j.body).catch(() => {});
    if (admin) { const c = await call('/v1/device/admin'); if (c.status === 200) { const r = await admin.run(c.body.op, c.body.args ?? {}).catch((e) => ({ status: e.http ?? 500, body: { error: e.message } })); await call(`/v1/device/admin/${c.body.id}/result`, 'POST', r); } }
  } catch { /* 서버가 꺼지는 중 */ } await wait(admin ? 600 : 300); } })();
}
const connector = (dir, on = ['pay', 'blog', 'tax']) => {
  const p = join(dir, 'connector.json');
  writeFileSync(p, JSON.stringify({ live: true, codex: { allowlist: on.map((k) => S[k]) } })); return p;
};
const login = () => ({ start() {}, cancel() {}, view: () => ({ state: 'idle' }), logout: async () => {} });
const common = (dir, more = {}) => ({ connectorConfigPath: connector(dir), modePath: join(dir, 'mode.json'), secretsFile: join(dir, 'secrets.env'), schedulesOff: false, scheduleTickMs: 3600_000,
  listCodexThreads: async () => THREADS, localCodexStatus: async () => ({ loggedIn: true, method: 'chatgpt' }), accountLogin: login, codexLogin: login(), claudeAuthDir: null, appOrigins: ['http://127.0.0.1:28793'], ...more });
const bind = (hostId, list) => list.map((k) => ({ conversationId: `c_${k}`, ownerUserId: 'u_sinsan', appIds: ['app_web', 'app_messenger'], hostId, engine: 'codex_thread', sessionRef: S[k], label: LABEL[k] }));
const ok = async (p) => { const r = await p; if (r.status >= 300) throw new Error(JSON.stringify(r)); return r.body; };

async function fill(w) {
  await ok(w.web('PUT', '/v1/admin/settings/lang', { lang: LANG })).catch(() => {});
  for (const [k, [name, icon]] of Object.entries(STAFF)) await ok(w.web('PUT', `/v1/conversations/c_${k}/staff`, { name, icon }));
  for (const [k, q] of [['pay', T('어제 하던 작업 어디까지 했어?', "How far did you get with yesterday's work?")], ['tax', T('이번 부가세 신고는 언제까지야?', 'When is this VAT return due?')]]) await w.ask(`c_${k}`, q);
  await ok(w.web('POST', '/v1/rooms', { name: T('글 쓰는 방', 'Writing room'), guide: T('블로그에 올릴 세금 글을 만든다', 'Write tax posts for our blog'), members: ['c_tax', 'c_blog'], lead: 'c_tax' }));
  await ok(w.web('POST', '/v1/schedules', { conversationId: 'c_pay', kind: 'daily', time: '09:00', question: T('어제 바뀐 내용을 세 줄로 정리해 줘', 'Summarize yesterday\'s changes in three lines'), maxPerDay: 1 }));
  await ok(w.web('PUT', '/v1/admin/settings/new-sessions', { enabled: true }));
}
const folders = async (run) => { for (const [n, d] of [[T('세무자료', 'TaxFiles'), 'tax'], [T('공용자료', 'Shared'), 'shared']]) { const p = join(dirs.work, d); mkdirSync(p, { recursive: true }); const r = await run('workspace.folder.add', { name: n, path: p.replaceAll('\\', '/') }); if (r.status >= 300) console.error('folder', JSON.stringify(r).slice(0, 200)); } };
const info = { lang: LANG };

// 1) PC형
{
  const w = await world(t, { config: (dir) => common(dir, { devices: [{ tokenSha256: sha('dev'), hostId: 'h_pc' }], bindings: bind('h_pc', ['pay', 'blog', 'tax']) }) });
  writeFileSync(join(w.dir, 'mode.json'), JSON.stringify({ mode: 'pc' }));
  pc(w.base, 'dev'); await wait(400); await fill(w); await folders((op, args) => w.web('POST', '/v1/admin/local/run', { op, args })); await w.adopt('ika_demo'); await w.connect('dots').catch((e) => console.error(e.message));
  const dots = (await w.assistant('dots')).link; // 파일이 한 번 오간 비서로 보이게
  if (dots) w.app.store.assistants.addFiles({ requestId: 'demo', conversationId: dots.conversationId ?? 'demo' }, dots.linkId, [{ name: 'demo.txt', type: 'text/plain', size: 1, sha256: null, url: 'http://127.0.0.1/demo', reason: null }]);
  const bot = w.bot('telegram', { owners: ['100200300'], info: { name: 'my_ieon_bot' } }); await bot.say('55', '/status', { userId: '100200300', userName: T('김하나', 'Hana Kim'), isGroup: false });
  await fetch(w.base + '/v1/messenger/bots/status', { method: 'POST', headers: { authorization: 'Bearer msg', 'content-type': 'application/json' }, body: JSON.stringify({ bots: [{ platform: 'telegram', botId: 'default', state: 'connected', username: '@my_ieon_bot', canReadAll: true }] }) });
  await fetch(w.base + '/v1/messenger/denied', { method: 'POST', headers: { authorization: 'Bearer msg', 'content-type': 'application/json' }, body: JSON.stringify({ platform: 'telegram', botId: 'default', userId: '400500600', name: T('이두리', 'Duri Lee') }) });
  info.pc = w.base; info.pcFake = w.fake.url;
}
// 2) 처음 설정(대화 없음)
{ const w = await world(t, { config: (dir) => { const c = common(dir, { devices: [{ tokenSha256: sha('dev'), hostId: 'h_pc' }], bindings: [] }); writeFileSync(c.connectorConfigPath, JSON.stringify({ live: true, codex: { allowlist: [] } })); return c; } }); pc(w.base, 'dev'); info.setup = w.base; }
// 3) 허브: 관리자 비밀번호는 이 자리에서 만들고 정보 파일에만 적는다
const hub = async (setup) => {
  const w = await world(t, { config: (dir) => common(dir, { installKind: 'hub', publicUrl: 'https://hub.example.com', newSessionsConfigPath: null, webAccess: { modes: ['ip_allowlist'], ipAllowlist: ['127.0.0.1', '::1', '::ffff:127.0.0.1'] }, devices: [], bindings: [] }) });
  if (!setup) return w;
  const password = randomBytes(9).toString('hex');
  const go = (p, body, cookie) => fetch(w.base + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: w.base, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  await go('/v1/auth/setup', { password }); await ok(w.web('PUT', '/v1/admin/settings/multi-user', { enabled: true }));
  const d = await ok(w.web('POST', '/v1/admin/devices', { hostId: 'h_note', name: T('하나의 노트북', "Hana's laptop") }));
  await ok(w.web('POST', '/v1/admin/devices', { hostId: 'h_office', name: T('회사 PC', 'Office PC') }));
  for (const b of bind('h_note', ['pay', 'blog', 'tax'])) w.app.store.saveBinding('u_sinsan', b);
  const cdir = join(w.dir, 'pc'); mkdirSync(cdir); const admin = createDeviceAdmin({ connectorConfigPath: connector(cdir), accountLogin: login, claudeDir: null, claudeDesktop: dirs.claude, probeUrl: async () => true, listThreads: async () => THREADS });
  pc(w.base, d.token, { admin }); await wait(500); await fill(w);
  const members = []; for (const n of ['duri', 'sena']) { const pw = randomBytes(9).toString('hex'); await go('/v1/auth/signup', { email: `${n}@example.com`, password: pw, agree: true }); members.push({ email: `${n}@example.com`, password: pw }); }
  const users = (await ok(w.web('GET', '/v1/admin/users'))).users; await ok(w.web('POST', `/v1/admin/users/${users.find((u) => u.email.startsWith('duri')).userId}/approve`, {}));
  return Object.assign(w, { password, members });
};
{ const w = await hub(true); info.hub = w.base; info.password = w.password; info.members = w.members; info.code = (await ok(w.web('POST', '/v1/admin/app-devices/code', {}))).code; }
info.empty = (await hub(false)).base;
// 4) 앱 화면(app/out — npm run build 결과)
const OUT = process.env.APP_OUT ?? 'app/out';
if (existsSync(OUT)) {
  const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  const s = createServer((req, res) => { const p = new URL(req.url, 'http://x').pathname; const f = join(OUT, p === '/' ? 'index.html' : p); if (p.includes('..') || !existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPE[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f)); });
  await new Promise((r) => s.listen(28793, '127.0.0.1', r)); off.push(() => s.close()); info.app = 'http://127.0.0.1:28793';
}
writeFileSync(INFO, JSON.stringify(info)); console.log('ready', Object.keys(info).join(' '), randomUUID().slice(0, 4));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { for (const fn of off) await Promise.resolve(fn()).catch(() => {}); rmSync(home, { recursive: true, force: true }); process.exit(0); });
