// 개인비서 HTTP 경로. 웹(주인)은 /v1/assistants*, 메신저 봇은 /v1/assistant-rooms/seen · /v1/assistant-deliveries*.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { validBaseUrl } from './itmaru-client.mjs';
import { DEFAULT_BOT } from './bots.mjs';

const ROOM = /^[a-z]+:[\w-]+:[\w.@=+/-]{1,120}$/;
// 메신저 요청이 어느 방에서 왔는지(x-ieon-room). 그 요청의 봇 것이 아니면 받지 않는다.
export function roomOf(req, bot) {
  const raw = req.headers['x-ieon-room'];
  if (!raw || !bot) return null;
  let v; try { v = decodeURIComponent(String(raw)); } catch { return null; }
  return ROOM.test(v) && v.startsWith(`${bot.platform}:${bot.botId}:`) ? v : null;
}

// 받는 대로 넘기되 마지막 조각은 크기·지문을 확인한 뒤에 보낸다. 다르면 끊어, 받는 쪽이 완전한 파일로 알지 않게 한다
async function pass(res, body, f, ac) {
  const hash = createHash('sha256'); let n = 0; let held = null;
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`,
    'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...(f.size === null ? {} : { 'content-length': f.size }) });
  try {
    for await (const c of body) {
      n += c.length; if (f.size !== null && n > f.size) throw new Error('size'); hash.update(c);
      if (held && !res.write(held)) await once(res, 'drain', { signal: ac.signal });
      held = c;
    }
    if ((f.size !== null && n !== f.size) || (f.sha256 && hash.digest('hex') !== f.sha256)) throw new Error('mismatch');
    res.end(held ?? undefined);
  } catch { res.destroy(); }
}

export function createAssistantRoutes({ assistants, access, store, json, readJson }) {
  const A = store.assistants;
  const reply = (res, r, body) => json(res, r.http, r.http < 300 ? body ?? { ok: true } : { error: r.code });

  return async function handle(req, res, path, { principal, isAdmin, appDevice, fromMessenger }) {
    if (path === '/v1/assistant-rooms/seen' && req.method === 'POST') {
      if (!fromMessenger || !principal.bot || !principal.room) { json(res, 403, { error: 'messenger_only' }); return true; }
      const b = await readJson(req);
      A.sawRoom({ roomKey: principal.room, userId: principal.userId, platform: principal.bot.platform, botId: principal.bot.botId, kind: b.kind === 'group' ? 'group' : 'dm',
        title: typeof b.title === 'string' && b.title.trim() ? b.title.replace(/\s+/g, ' ').trim().slice(0, 60) : null, byOwner: access.isOwner(principal) }); // 주인인지는 메신저의 말이 아니라 서버가 판단(F52)
      if (access.isOwner(principal)) {
        const known = store.bot(principal.bot.platform, principal.bot.botId);
        const bot = b.kind === 'group' && known?.botId === DEFAULT_BOT ? null : known; // 여럿이 함께 쓰는 기본 봇은 단체방에 저절로 더하지 않는다
        if ((b.kind !== 'group' || b.called === true) && assistants.autoRoom(principal.userId, principal.room, bot)) { json(res, 200, { joined: true }); return true; }
        const names = b.kind === 'group' && b.called !== true ? assistants.autoNames(principal.userId, principal.room, bot) : [];
        if (names.length) { json(res, 200, { names }); return true; }
      }
      json(res, 204); return true;
    }
    // 텔레그램이 그 방의 번호를 바꿈(작은 그룹 → 큰 그룹). 같은 봇의 단체방끼리만 옮긴다
    if (path === '/v1/assistant-rooms/moved' && req.method === 'POST') {
      if (!fromMessenger || !principal.bot || !principal.room) { json(res, 403, { error: 'messenger_only' }); return true; }
      const prefix = `telegram:${principal.bot.botId}:`; const group = (k) => k.startsWith(prefix) && /^-\d+$/.test(k.slice(prefix.length)); const from = String((await readJson(req)).from ?? '');
      if (!group(from) || !group(principal.room) || from === principal.room) { json(res, 400, { error: 'bad_request' }); return true; }
      if (A.roomNow(from) !== principal.room && !A.moveRoom(from, principal.room)) { json(res, 400, { error: 'bad_request' }); return true; } // 이미 옮겼으면 그대로
      json(res, 200, { ok: true }); return true;
    }
    if (path === '/v1/assistant-rooms/reserved' && req.method === 'GET') {
      if (!fromMessenger || !principal.bot || !principal.room) { json(res, 403, { error: 'messenger_only' }); return true; }
      let name = null; try { name = decodeURIComponent(String(req.headers['x-ieon-sender-name'] ?? '')).replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60) || null; } catch { /* 이름 없이 */ }
      access.sawPerson(principal, name); json(res, 200, { assistants: assistants.reserved(principal.room) }); return true;
    }
    // 비서가 만든 파일(F52-h): 웹·앱은 볼 수 있는 의뢰의 것, 메신저는 지금 보내는 중인 것만
    const file = path.match(/^\/v1\/assistant-files\/([\w-]+)$/);
    if (file) {
      const f = A.file(file[1]); const prefix = fromMessenger && (principal.bot ? `${principal.bot.platform}:${principal.bot.botId}:` : null);
      if (req.method === 'POST' && prefix) { const b = await readJson(req); const r = A.markFile(file[1], prefix, String(b.state ?? ''), /^[a-z_]{1,30}$/.test(b.reason ?? '') ? b.reason : null); json(res, r.http, r.http === 200 ? { state: r.state } : { error: r.code }); return true; }
      if (req.method !== 'GET' || !f?.url || (fromMessenger ? !prefix : !store.getRequest(principal, f.requestId))) { json(res, 404, { error: 'not_found' }); return true; }
      if (fromMessenger && !A.mayFetch(f.fileId, prefix)) { json(res, 409, { error: 'not_deliverable' }); return true; }
      const ac = new AbortController(); res.on('close', () => ac.abort());
      const r = await assistants.openFile(f, ac.signal); if (res.destroyed) return true;
      if (r.http !== 200) { if (r.retryAfter) res.setHeader('retry-after', String(r.retryAfter)); json(res, r.http, { error: r.code }); return true; }
      await pass(res, r.body, f, ac); return true;
    }
    if (path === '/v1/assistant-deliveries' || path.startsWith('/v1/assistant-deliveries/')) {
      if (!fromMessenger || !principal.bot) { json(res, 403, { error: 'messenger_only' }); return true; }
      const prefix = `${principal.bot.platform}:${principal.bot.botId}:`;
      const g = path.match(/^\/v1\/assistant-deliveries\/([\w-]+)\/files$/);
      if (g) {
        if (req.method === 'GET') { const r = A.roomFiles(g[1], prefix); json(res, r ? 200 : 404, r ?? { error: 'not_found' }); return true; }
        if (req.method === 'POST') { if ((await readJson(req)).told === false) { A.untellFiles(g[1], prefix); json(res, 204); return true; } json(res, 200, { left: A.tellFiles(g[1], prefix) ?? [] }); return true; }
      }
      const m = path.match(/^\/v1\/assistant-deliveries\/([\w-]+)$/);
      if (req.method === 'GET' && !m) {
        const lease = Number(new URL(req.url, 'http://x').searchParams.get('lease'));
        const list = A.dueDeliveries(prefix, Number.isFinite(lease) && lease >= 0 ? lease : 60_000).map((d) => ({ ...d, name: A.linkOf(d.conversationId)?.name ?? null, reason: d.status === 'failed' ? A.task(d.requestId)?.reason ?? null : null })).map((d) => assistants.forRoom(d.roomKey, d));
        const notices = A.dueNotices(prefix, Number.isFinite(lease) && lease >= 0 ? lease : 60_000).map((d) => ({ ...d, names: A.waitingNames(d.requestId) }));
        json(res, 200, { deliveries: list, notices, files: A.dueFiles(prefix, Number.isFinite(lease) && lease >= 0 ? lease : 60_000) }); return true;
      }
      if (req.method === 'GET' && m[1] === 'last') { const last = principal.room && A.lastDelivery(principal.room); const d = last && store.getRequest(principal, last.requestId) ? last : null; json(res, d ? 200 : 404, d ? { requestId: d.requestId, name: A.linkOf(d.conversationId)?.name ?? null } : { error: 'not_found' }); return true; }
      if (req.method === 'POST' && m) { const r = A.markDelivery(m[1], prefix, String((await readJson(req)).state ?? '')); json(res, r.http, r.http === 200 ? { state: r.state } : { error: r.code, ...(r.state ? { state: r.state } : {}) }); return true; }
      json(res, 404, { error: 'not_found' }); return true;
    }
    if (path !== '/v1/assistants' && !path.startsWith('/v1/assistants/')) return false;
    // 연결·해제·방 더하기는 주인의 웹 화면에서만(메신저·앱·외부 프로그램 키로는 못 바꿈)
    if (principal.appId !== 'app_web' || principal.bot || principal.viaMessenger || appDevice) { json(res, 403, { error: 'admin_only' }); return true; }
    const u = principal.userId;
    if (path === '/v1/assistants') {
      if (req.method === 'GET') { await assistants.freshApps(u); json(res, 200, { ...assistants.view(u, { people: (roomKey) => access.people(u, roomKey) }), keyEntry: isAdmin, ...(isAdmin ? { itmaruUrl: assistants.baseUrl(), owners: access.view() } : {}) }); return true; }
      if (req.method === 'POST') { const b = await readJson(req); if (b.assistants !== undefined) { const all = await assistants.connectAll(u, b.assistants, b.skip); reply(res, all, { results: all.results }); return true; }
        const r = await assistants.connect(u, String(b.assistant ?? '')); reply(res, r, r.link && { linkId: r.link.linkId }); return true; }
    }
    // F61: 비서 앱과 잇기. 답의 주소는 누른 사람의 화면에서만 연다
    if (path === '/v1/assistants/start' && req.method === 'POST') { const r = await assistants.start(u, String((await readJson(req)).assistant ?? '')); reply(res, r, r.url ? { url: r.url } : { connected: true }); return true; }
    // F67: 잇마루와 직접 잇기. 시작한 로그인으로만 마무리한다. 주소는 누른 사람의 화면에만 답으로 준다
    if (path === '/v1/assistants/link' && req.method === 'POST') { const r = await assistants.linkStart(u, principal.login ?? null); reply(res, r, { url: r.url }); return true; }
    if (path === '/v1/assistants/link/done' && req.method === 'POST') { const r = await assistants.linkFinish(u, principal.login ?? null, await readJson(req)); reply(res, r, r.http === 202 ? { linking: true } : { count: r.count }); return true; }
    if (path === '/v1/assistants/account') {
      if (req.method === 'POST') { const a = await assistants.startAccount(u); assistants.tick(); json(res, 200, { state: a.state, approveUrl: a.approveUrl, userCode: a.userCode, error: a.error }); return true; }
      if (req.method === 'DELETE') { assistants.unpair(u); json(res, 204); return true; }
    }
    // A2A 표준 길: 잇마루에서 받은 호출 열쇠. 열쇠는 비밀 파일에만 두고 다시 보이지 않는다. 가입자의 열쇠는 관리자가 보호 폴더로 넣는다(F52)
    if (path === '/v1/assistants/account/key' && req.method === 'PUT') { if (!isAdmin) { json(res, 403, { error: 'admin_only' }); return true; } const r = await assistants.useKey(u, (await readJson(req)).token); reply(res, r, { count: r.count }); return true; }
    // 메신저마다 관리자 본인의 계정(비서는 이 계정으로만 부를 수 있다)
    if (path === '/v1/assistants/owner' && req.method === 'PUT') { if (!isAdmin) { json(res, 403, { error: 'admin_only' }); return true; } const b = await readJson(req); reply(res, access.chooseOwner(String(b.platform ?? ''), String(b.senderId ?? ''))); return true; }
    // 이 봇에서 누구와(비서 또는 빈 값 = 이어온 대화), 어느 내 계정으로 이야기하는지. 바꾸는 즉시 쓴다
    if (path === '/v1/assistants/bot' && req.method === 'PUT') {
      if (!isAdmin) { json(res, 403, { error: 'admin_only' }); return true; }
      const b = await readJson(req); const bot = store.bot(String(b.platform ?? ''), String(b.botId ?? '')); if (!bot) { json(res, 404, { error: 'unknown_bot' }); return true; }
      if (b.assistant !== undefined && !assistants.canTalk(u, String(b.assistant ?? ''))) { json(res, 404, { error: 'not_found' }); return true; }
      const who = b.assistant !== undefined ? String(b.assistant ?? '') : assistants.botAssistant(u, bot);
      const before = access.ownerSender(bot.platform, bot.botId);
      if (b.senderId !== undefined) { const r = access.chooseBotOwner(bot.platform, bot.botId, String(b.senderId)); if (r.http !== 200) { reply(res, r); return true; } }
      reply(res, who === '*' ? { http: 200 } : assistants.setBotAssistant(u, bot, who, before !== access.ownerSender(bot.platform, bot.botId))); return true;
    }
    if (path === '/v1/assistants/server' && req.method === 'PUT') {
      if (!isAdmin) { json(res, 403, { error: 'admin_only' }); return true; }
      const v = String((await readJson(req)).url ?? '').trim();
      if (v && !validBaseUrl(v)) { json(res, 400, { error: 'bad_url' }); return true; }
      if (v) store.setSetting('itmaru.url', validBaseUrl(v)); else store.deleteSetting('itmaru.url');
      json(res, 200, { itmaruUrl: assistants.baseUrl() }); return true;
    }
    const m = path.match(/^\/v1\/assistants\/([0-9a-f]{16})(?:\/(retry|rooms|guests))?$/);
    if (m) {
      if (req.method === 'POST' && m[2] === 'retry') { reply(res, await assistants.retry(u, m[1])); return true; }
      if (req.method === 'PUT' && m[2] === 'rooms') { const b = await readJson(req); if (typeof b.on !== 'boolean') { json(res, 400, { error: b.files === undefined ? 'bad_request' : 'group_files_private' }); return true; } /* 전에 열어 둔 화면의 파일 올리기 체크 */ reply(res, assistants.setRoom(u, m[1], String(b.roomKey ?? ''), b.on === true)); return true; }
      if (req.method === 'PUT' && m[2] === 'guests') { const b = await readJson(req); const room = String(b.roomKey ?? ''); const id = String(b.senderId ?? ''); reply(res, assistants.setGuest(u, m[1], room, id, b.on === true, () => access.canInvite(u, room, id))); return true; }
      if (req.method === 'PUT' && !m[2]) { reply(res, await assistants.saveSettings(u, m[1], await readJson(req))); return true; }
      if (req.method === 'DELETE' && !m[2]) { reply(res, assistants.disconnect(u, m[1])); return true; }
    }
    json(res, 404, { error: 'not_found' }); return true;
  };
}
