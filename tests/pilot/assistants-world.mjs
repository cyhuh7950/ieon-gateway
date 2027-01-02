// 개인비서 시험의 공통 준비: 시험용 잇마루 + 실제 이어온 서버(임시 DB) + 실제 메신저 브리지.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createApp } from '../../src/pilot/server.mjs';
import { createBridge, serverApi } from '../../src/pilot/messenger/bridge.mjs';
import { startFakeItmaru } from './fake-itmaru.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + fn.toString().slice(0, 160)); await new Promise((r) => setTimeout(r, 15)); }
}
const TIMING = { tickMs: 20, pairMs: 20, stepMs: 20, pollMs: 20, pollMaxMs: 60, retryMs: 20, retryMaxMs: 100, healthMs: 60_000, misses: 3, handoverMs: 20 };

export async function world(t, { fake: fakeOpts, timing, members = [], config: more = () => ({}), start = () => startFakeItmaru(fakeOpts) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ieon-pa-'));
  const fake = await start();
  const config = { dbPath: join(dir, 'pilot.db'), itmaruUrl: fake.url, assistantTiming: { ...TIMING, ...timing }, schedulesOff: true,
    users: [{ tokenSha256: sha('web'), userId: 'u_sinsan', appId: 'app_web' }, { tokenSha256: sha('msg'), userId: 'u_sinsan', appId: 'app_messenger' },
      ...members.map((u) => ({ tokenSha256: sha(`web:${u}`), userId: u, appId: 'app_web' }))],
    devices: [{ tokenSha256: sha('dev'), hostId: 'h_sinsan' }],
    bindings: [{ conversationId: 'c_codex', ownerUserId: 'u_sinsan', appIds: ['app_web', 'app_messenger'], hostId: 'h_sinsan', engine: 'codex_thread', sessionRef: 'ref-codex' }], ...more(dir) };
  let app; let base;
  const boot = async () => { app = createApp(config); base = `http://127.0.0.1:${await app.listen(0)}`; };
  await boot();
  for (const u of members) { app.store.addUser(u, `${u}@example.com`, 'x'); app.store.setUserStatus(u, 'approved'); } // 승인된 가입자
  t.after(async () => { await app.close(); await fake.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = async (token, method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  const w = {
    dir, fake, call, web: (...a) => call('web', ...a), as: (u) => (...a) => call(`web:${u}`, ...a),
    adopt: (token) => w.web('PUT', '/v1/assistants/account/key', { token }),
    get app() { return app; }, get base() { return base; },
    restart: async (off) => { await app.close(); off?.(); await boot(); },
    assistant: async (id) => (await w.web('GET', '/v1/assistants')).body.assistants.find((a) => a.assistant === id),
    ready: (id) => until(async () => { const a = await w.assistant(id); return a.link?.state === 'ready' && a.link.conversationId; }),
    connect: async (id) => { const r = await w.web('POST', '/v1/assistants', { assistant: id }); if (r.status !== 201) throw new Error(JSON.stringify(r)); return w.ready(id); },
    send: async (conv, question) => { const r = await w.web('POST', `/v1/conversations/${conv}/requests`, { question }, { 'idempotency-key': `k-${randomUUID()}` }); if (r.status !== 202) throw new Error(JSON.stringify(r)); return r.body.requestId; },
    status: (requestId, want) => until(async () => { const r = (await w.web('GET', `/v1/requests/${requestId}`)).body; return r.status === want && r; }),
    ask: async (conv, question) => { const id = await w.send(conv, question); return until(async () => { const r = (await w.web('GET', `/v1/requests/${id}`)).body; return ['completed', 'failed', 'cancelled', 'unknown'].includes(r.status) && r; }); },
    // 메신저 봇 하나: 실제 브리지를 실제 서버 API에 붙인다. 보낸 글은 out[방]에 쌓인다.
    bot(platform = 'telegram', { owners = ['1'], allowed = owners, botId = 'default', canPush = true, waitMs = 5000, pollMs = 15, roomStore = { rooms: {}, routes: {}, save() {} }, info = {}, intercept = null, onPush = null, files = false, fileMax = 50 * 1024 * 1024 } = {}) {
      const out = []; const got = []; const fileFails = []; let n = 0; const fails = [];
      if (owners.length) app.store.setSetting('messenger_owners', { ...(app.store.getSetting('messenger_owners')?.value ?? {}), [platform]: owners }); // 숫자로 주인 등록한 사람
      const push = async (to, text) => { const chat = await onPush?.(String(to)) ?? to; if (fails.length) { const e = fails.shift(); if (e) throw e; } out.push({ chat: String(chat), text }); };
      const fileTo = async (chat, x) => { const e = fileFails.shift(); if (e && !e.after) throw e; got.push({ chat: String(chat), name: x.name, type: x.type, text: Buffer.from(x.bytes).toString(), bytes: Buffer.from(x.bytes) }); if (e) throw e; };
      const tokenFile = join(dir, 'msg-token'); writeFileSync(tokenFile, 'msg');
      const bridge = createBridge({ api: async ({ method, path, body, bytes, headers = {}, raw }) => intercept?.(path, body) ?? (raw || bytes ? serverApi(base, tokenFile, `${platform}:${botId}`)({ method, path, bytes, headers, raw }) : null) ?? call('msg', method, path, body, { 'x-ieon-bot': `${platform}:${botId}`, ...headers }), botId, roomStore, pollMs, slowPollMs: 15, waitMs, deliverRetryMs: 5, seenMs: 0, leaseMs: 100,
        lang: 'ko', botInfo: () => ({ name: '봇', callNames: [], otherCallNames: [], otherBotUserIds: [], ...info }), isAllowed: (m) => allowed.includes(String(m.userId)), isOwner: (m) => owners.includes(String(m.userId)),
        push: (addr, text) => push(addr.chatId, text), canPush: () => canPush, pushFile: () => (files ? Object.assign((addr, x) => fileTo(addr.chatId, x), { max: fileMax }) : null) });
      const say = async (chatId, text, o = {}) => { const from = out.length; await bridge.handle({ platform, userId: '1', chatId, text, msgId: `m${++n}-${platform}`, ...o }, Object.assign((x) => push(chatId, x), files ? { file: Object.assign((x) => fileTo(chatId, x), { max: fileMax }) } : {})); return out.slice(from).filter((x) => x.chat === String(chatId)).map((x) => x.text); };
      return { bridge, out, got, fails, fileFails, say, roomStore };
    },
    room: async (id, roomKey, on = true) => { const l = (await w.assistant(id)).link; return w.web('PUT', `/v1/assistants/${l.linkId}/rooms`, { roomKey, on }); },
  };
  return w;
}
