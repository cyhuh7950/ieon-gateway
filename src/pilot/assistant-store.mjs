// 개인비서 연결의 저장(설계 docs/design/PERSONAL_ASSISTANTS.md). 열쇠 원문은 여기 두지 않는다(assistant-secrets.mjs).
import { createHash, randomUUID } from 'node:crypto';
import { createCallStore } from './assistant-calls-store.mjs';

export const ASSISTANT_ENGINE = 'itmaru_a2a';
export const HOST_PREFIX = 'h_itm_';
export const isAssistantHost = (h) => String(h ?? '').startsWith(HOST_PREFIX);
export const DEFAULT_LINK_SETTINGS = Object.freeze({ groupContext: 'separate', maxSteps: 6 });
// 조회로만 정리하는 결과 불명(잇마루에 물으면 답을 알 수 있는 것)
export const RECONCILABLE = Object.freeze(['server_restarted', 'itmaru_unreachable']);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS itmaru_accounts (user_id TEXT PRIMARY KEY, state TEXT NOT NULL, pairing_id TEXT, approve_url TEXT, user_code TEXT,
  expires_at TEXT, organization TEXT, account TEXT, error TEXT, next_at INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS assistant_links (link_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, assistant TEXT NOT NULL, name TEXT NOT NULL, call_name TEXT NOT NULL,
  state TEXT NOT NULL, step TEXT NOT NULL, error TEXT, seq INTEGER NOT NULL DEFAULT 1, connection_id TEXT, consent_url TEXT, a2a_url TEXT, primary_context TEXT, path TEXT,
  capabilities TEXT NOT NULL DEFAULT '{}', remote_settings TEXT NOT NULL DEFAULT '{}', settings TEXT NOT NULL DEFAULT '{}',
  verify_id TEXT, verify_nonce TEXT, verify_task TEXT, verify_since INTEGER, verified_at TEXT,
  next_at INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (user_id, assistant));
CREATE TABLE IF NOT EXISTS assistant_convs (conversation_id TEXT PRIMARY KEY, link_id TEXT NOT NULL, kind TEXT NOT NULL, context_id TEXT, pending_task TEXT);
CREATE TABLE IF NOT EXISTS assistant_rooms (room_key TEXT NOT NULL, link_id TEXT NOT NULL, conversation_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT,
  grant_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (room_key, link_id));
CREATE TABLE IF NOT EXISTS assistant_tasks (request_id TEXT PRIMARY KEY, link_id TEXT NOT NULL, conversation_id TEXT NOT NULL, kind TEXT NOT NULL, remote_id TEXT,
  participants TEXT NOT NULL DEFAULT '[]', approvals TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS assistant_deliveries (request_id TEXT PRIMARY KEY, room_key TEXT NOT NULL, conversation_id TEXT NOT NULL, state TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, touched_at INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS assistant_guests (room_key TEXT NOT NULL, link_id TEXT NOT NULL, sender_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (room_key, link_id, sender_id));
CREATE TABLE IF NOT EXISTS assistant_room_people (room_key TEXT NOT NULL, sender_id TEXT NOT NULL, name TEXT, last_at TEXT NOT NULL, PRIMARY KEY (room_key, sender_id));
CREATE TABLE IF NOT EXISTS messenger_rooms (room_key TEXT NOT NULL, user_id TEXT NOT NULL, platform TEXT NOT NULL, bot_id TEXT NOT NULL, kind TEXT NOT NULL,
  title TEXT, by_owner INTEGER NOT NULL, last_at TEXT NOT NULL, PRIMARY KEY (room_key, user_id));
CREATE TABLE IF NOT EXISTS itmaru_key_events (event_id TEXT NOT NULL, room_key TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL,
  notice_state TEXT, notice_at INTEGER, PRIMARY KEY (event_id, room_key));
CREATE TABLE IF NOT EXISTS assistant_files (file_id TEXT PRIMARY KEY, request_id TEXT NOT NULL, conversation_id TEXT NOT NULL, link_id TEXT NOT NULL, n INTEGER NOT NULL, name TEXT NOT NULL, type TEXT, size INTEGER, sha256 TEXT, url TEXT,
  state TEXT NOT NULL, reason TEXT, told TEXT, tries INTEGER NOT NULL DEFAULT 0, touched_at INTEGER NOT NULL, UNIQUE (request_id, link_id, n));
CREATE TABLE IF NOT EXISTS assistant_uploads (file_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, sender TEXT NOT NULL, request_id TEXT, n INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  bytes BLOB, alone INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS assistant_uploads_req ON assistant_uploads (request_id);
CREATE TABLE IF NOT EXISTS assistant_room_offs (room_key TEXT NOT NULL, user_id TEXT NOT NULL, assistant TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (room_key, user_id, assistant));
`;
const LINK = { linkId: 'link_id', userId: 'user_id', assistant: 'assistant', name: 'name', callName: 'call_name', state: 'state', step: 'step', error: 'error', seq: 'seq',
  connectionId: 'connection_id', consentUrl: 'consent_url', a2aUrl: 'a2a_url', primaryContext: 'primary_context', path: 'path', capabilities: 'capabilities',
  remoteSettings: 'remote_settings', settings: 'settings', verifyId: 'verify_id', verifyNonce: 'verify_nonce', verifyTask: 'verify_task', verifySince: 'verify_since', verifyContext: 'verify_context',
  verifiedAt: 'verified_at', grade: 'grade', streaming: 'streaming', origin: 'origin', inputModes: 'input_modes', nextAt: 'next_at', tries: 'tries' };
const ACCOUNT = { state: 'state', pairingId: 'pairing_id', approveUrl: 'approve_url', userCode: 'user_code', expiresAt: 'expires_at', organization: 'organization', account: 'account', mode: 'mode', credentialId: 'credential_id', error: 'error', nextAt: 'next_at', tries: 'tries' };
const JSON_COLS = new Set(['capabilities', 'remoteSettings', 'settings', 'grade', 'inputModes']);
const TERMINAL = "('completed', 'failed', 'cancelled', 'abandoned')";

export function createAssistantStore(db, { tx }) {
  const firstOffs = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'assistant_room_offs'").get();
  db.exec(SCHEMA);
  // A2A 표준 연결(2026-12-22): 이미 있는 표에 열 더하기
  for (const [table, col] of [['assistant_links', 'verify_context'], ['assistant_tasks', 'steps'], ['assistant_tasks', 'sent'], ['itmaru_accounts', 'mode'], ['itmaru_accounts', 'credential_id'], ['assistant_links', 'grade'], ['assistant_links', 'streaming'], ['assistant_links', 'origin'], ['assistant_tasks', 'origin'], ['assistant_links', 'input_modes'], ['assistant_rooms', 'files'], ['assistant_tasks', 'asked_by'], ['assistant_convs', 'pending_by'], ['assistant_tasks', 'sent_at'], ['assistant_tasks', 'cancel_refused'], ['assistant_tasks', 'waiting'], ['assistant_tasks', 'reason'], ['assistant_tasks', 'names'], ['assistant_deliveries', 'notice_state'], ['assistant_deliveries', 'notice_at'], ['assistant_convs', 'room_ref']]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} TEXT`);
  }
  const now = () => new Date().toISOString();
  // 차례를 기다리는 의뢰: 접수했지만 그 대화의 자리(locks)를 아직 얻지 못한 것(이름 r로 쓴다)
  const IN_LINE = "r.status = 'queued' AND NOT EXISTS (SELECT 1 FROM locks k WHERE k.holder_request_id = r.request_id)";
  // 방에서 온 기다리던 글을 보내지 않게 한다. 방에 따로 알리지 않는다
  const dropLine = (where, ...args) => {
    const ids = db.prepare(`SELECT r.request_id FROM requests r JOIN assistant_deliveries d ON d.request_id = r.request_id WHERE ${IN_LINE} AND ${where}`).all(...args).map((r) => r.request_id);
    for (const id of ids) {
      db.prepare("UPDATE requests SET status = 'cancelled', error_code = 'line_dropped', updated_at = ? WHERE request_id = ?").run(now(), id);
      db.prepare("UPDATE assistant_deliveries SET state = 'dropped' WHERE request_id = ? AND state = 'pending'").run(id);
    }
    return ids;
  };
  // 전 판(ee57658)의 저절로 더한 기록(assistant.autoRooms, 최근 500개만 남음)에서 사람이 뺀 방을 한 번 옮긴다: 더한 적이 있는데 지금은 없는 방
  if (firstOffs && db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) {
    const old = db.prepare("SELECT value FROM settings WHERE key = 'assistant.autoRooms'").get(); let marks = []; try { marks = JSON.parse(old?.value ?? '[]'); } catch { /* 읽을 수 없으면 옮길 것이 없다 */ }
    for (const m of Array.isArray(marks) ? marks : []) {
      const [roomKey, linkId] = String(m).split(' ');
      db.prepare(`INSERT OR IGNORE INTO assistant_room_offs SELECT ?, l.user_id, l.assistant, ? FROM assistant_links l JOIN messenger_rooms m ON m.room_key = ? AND m.user_id = l.user_id
        WHERE l.link_id = ? AND NOT EXISTS (SELECT 1 FROM assistant_rooms a WHERE a.room_key = ? AND a.link_id = l.link_id)`).run(roomKey, now(), roomKey, linkId ?? '', roomKey);
    }
  }
  const view = (map, r) => r && Object.fromEntries(Object.entries(map).map(([k, c]) => [k, JSON_COLS.has(k) ? JSON.parse(r[c]) : r[c]]));
  const patch = (table, map, where, id, fields) => {
    const cols = Object.entries(fields).filter(([k]) => map[k]);
    db.prepare(`UPDATE ${table} SET ${[...cols.map(([k]) => map[k]), 'updated_at'].map((c) => `${c} = ?`).join(', ')} WHERE ${where} = ?`)
      .run(...cols.map(([k, v]) => (JSON_COLS.has(k) ? JSON.stringify(v ?? {}) : v ?? null)), now(), id);
  };
  const link = (id) => {
    const l = view(LINK, db.prepare('SELECT * FROM assistant_links WHERE link_id = ?').get(id));
    return l ? { ...l, settings: { ...DEFAULT_LINK_SETTINGS, ...l.settings }, hostId: HOST_PREFIX + l.linkId } : null;
  };
  const roomView = (r) => (r ? { roomKey: r.room_key, linkId: r.link_id, conversationId: r.conversation_id, kind: r.kind, title: r.title, grantId: r.grant_id, files: r.kind === 'dm' && S.privateRoom(r.room_key) } : null); // files: 비서가 만든 파일을 올리는 방인가(1:1만. 전에 두던 방마다의 설정은 쓰지 않는다)
  const putBinding = (l, id, label) => db.prepare(`INSERT OR IGNORE INTO bindings (conversation_id, owner_user_id, app_ids, host_id, engine, session_ref, label, source) VALUES (?, ?, '["app_web"]', ?, ?, ?, ?, 'assistant')`)
    .run(id, l.userId, HOST_PREFIX + l.linkId, ASSISTANT_ENGINE, id, label);
  // conversation_id 열이 있는 표에서 이 대화를 모두 지운다(표가 늘어도 빠지지 않게 DB에서 찾는다). bindings는 맨 끝.
  const dropConversation = (id) => {
    db.prepare('DELETE FROM locks WHERE holder_request_id IN (SELECT request_id FROM requests WHERE conversation_id = ?)').run(id);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name)
      .filter((t) => t !== 'bindings' && db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'conversation_id'));
    for (const t of [...tables.filter((x) => x !== 'requests'), 'requests', 'bindings']) db.prepare(`DELETE FROM ${t} WHERE conversation_id = ?`).run(id);
  };
  const canGet = (r) => Boolean(r.url) && r.reason !== 'gone';
  // 이 파일이 갈 방(의뢰를 받은 방이고 아직 그 비서의 방일 때만)
  const fileRoom = (requestId, prefix) => {
    const d = db.prepare('SELECT room_key, conversation_id FROM assistant_deliveries WHERE request_id = ?').get(requestId ?? '');
    return d?.room_key.startsWith(prefix) ? S.roomGrant(d.room_key, d.conversation_id) : null;
  };
  const primaryConv = (linkId) => `a_${linkId}`;
  // 메신저가 번호를 바꾼 방(옛 방 → 새 방). 옛 번호로 온 요청도 새 방으로 읽고, 새 번호로 시작한 대화가 없으면 옛 방의 대화를 쓴다(비서를 뺐다 다시 더해도 같은 대화)
  const MOVED = 'messenger.moved'; const movedRooms = new Map();
  try { for (const [a, b] of Object.entries(JSON.parse(db.prepare('SELECT value FROM settings WHERE key = ?').get(MOVED)?.value ?? '{}'))) movedRooms.set(a, b); } catch { /* 옮긴 방이 없다 */ }
  const saveMoved = (all) => db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(MOVED, JSON.stringify(Object.fromEntries(all)), now());
  const groupId = (l, roomKey) => `a_${l.linkId}_g${createHash('sha256').update(roomKey).digest('hex').slice(0, 8)}`;
  const groupConv = (l, roomKey) => {
    const own = groupId(l, roomKey); const from = [...movedRooms].find(([, to]) => to === roomKey)?.[0];
    return !from || db.prepare('SELECT 1 FROM assistant_convs WHERE conversation_id = ?').get(own) ? own : groupId(l, from);
  };
  const OF_CALL = 'EXISTS (SELECT 1 FROM assistant_call_turns x WHERE x.request_id = d.request_id)'; // 방에서 여럿을 부른 일은 기다리는 메신저가 없으므로 바로 보낸다
  const ofLink = 'conversation_id IN (SELECT conversation_id FROM assistant_convs WHERE link_id = ?)';

  const seenView = (r) => ({ roomKey: r.room_key, platform: r.platform, botId: r.bot_id, kind: r.kind, title: r.title, byOwner: r.by_owner === 1, lastAt: r.last_at });

  const S = {
    // --- 잇마루 계정(짝맺기) ---
    account(userId) { const r = db.prepare('SELECT * FROM itmaru_accounts WHERE user_id = ?').get(userId); return r ? { userId, ...view(ACCOUNT, r) } : null; },
    accounts() { return db.prepare('SELECT user_id FROM itmaru_accounts').all().map((r) => S.account(r.user_id)); },
    saveAccount(userId, fields) {
      db.prepare("INSERT OR IGNORE INTO itmaru_accounts (user_id, state, updated_at) VALUES (?, 'pairing', ?)").run(userId, now());
      patch('itmaru_accounts', ACCOUNT, 'user_id', userId, fields);
      return S.account(userId);
    },
    dropAccount(userId) { for (const t of ['itmaru_accounts', 'itmaru_key_events']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId); S.dropCalls(userId); },
    // 열쇠가 등록·교체·복구된 일(번호마다 한 번). 설정 화면에 마지막 것만 보인다 — 메신저로는 보내지 않는다(2026-12-24 신산님)
    addKeyEvent(userId, eventId, kind) { db.prepare("INSERT OR IGNORE INTO itmaru_key_events (event_id, room_key, user_id, kind, at) VALUES (?, '', ?, ?, ?)").run(eventId, userId, kind, now()); },
    keyEvent: (userId) => db.prepare("SELECT kind, at FROM itmaru_key_events WHERE user_id = ? AND room_key = '' ORDER BY rowid DESC LIMIT 1").get(userId) ?? null,

    // --- 연결 ---
    link,
    links(userId = null) { return db.prepare('SELECT link_id FROM assistant_links WHERE (? IS NULL OR user_id = ?) ORDER BY rowid').all(userId, userId).map((r) => link(r.link_id)); },
    linkOf(conversationId) { const r = db.prepare('SELECT link_id FROM assistant_convs WHERE conversation_id = ?').get(conversationId); return r ? link(r.link_id) : null; },
    addLink({ userId, assistant, name, callName }) {
      const linkId = randomUUID().replaceAll('-', '').slice(0, 16);
      db.prepare("INSERT INTO assistant_links (link_id, user_id, assistant, name, call_name, state, step, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'connecting', 'account', ?, ?)")
        .run(linkId, userId, assistant, name, callName, now(), now());
      return link(linkId);
    },
    saveLink(linkId, fields) { patch('assistant_links', LINK, 'link_id', linkId, fields); return link(linkId); },
    // 연결 확인이 끝난 뒤에만 대화가 생긴다
    openPrimary(l) {
      const id = primaryConv(l.linkId);
      tx(() => {
        putBinding(l, id, l.name);
        db.prepare("INSERT INTO assistant_convs (conversation_id, link_id, kind, context_id) VALUES (?, ?, 'primary', ?) ON CONFLICT (conversation_id) DO UPDATE SET context_id = COALESCE(context_id, excluded.context_id)").run(id, l.linkId, l.primaryContext ?? null);
      });
      return id;
    },
    primaryConv,
    // 잇마루에서 연결이 사라짐: 옛 연결의 대화 번호를 새 연결에 쓰지 않고, 옛 연결의 결과 불명을 새 연결에 묻지 않는다
    forgetRemote(linkId) {
      tx(() => {
        db.prepare('UPDATE assistant_convs SET context_id = NULL, pending_task = NULL WHERE link_id = ?').run(linkId);
        db.prepare(`UPDATE requests SET error_code = 'assistant_outcome_unknown' WHERE status = 'unknown' AND error_code IN (${RECONCILABLE.map(() => '?').join(', ')}) AND ${ofLink}`).run(...RECONCILABLE, linkId);
      });
    },
    // 봇을 지우면 그 봇의 방에 준 권한도 지운다(같은 ID로 다시 만들어도 되살아나지 않게)
    dropBotRooms(platform, botId) {
      const prefix = `${platform}:${botId}:`;
      dropLine('substr(d.room_key, 1, ?) = ?', prefix.length, prefix);
      db.prepare("UPDATE assistant_deliveries SET state = 'dropped' WHERE state = 'pending' AND substr(room_key, 1, ?) = ?").run(prefix.length, prefix);
      for (const t of ['assistant_rooms', 'messenger_rooms', 'assistant_guests', 'assistant_room_people', 'assistant_room_offs']) db.prepare(`DELETE FROM ${t} WHERE substr(room_key, 1, ?) = ?`).run(prefix.length, prefix);
    },
    // 해제 1단계: 이어온 안에서 바로 막는다(방·앱에서 사라짐). 기록은 잇마루에서 지워진 뒤 지운다.
    blockLink(linkId) {
      tx(() => {
        for (const t of ['assistant_rooms', 'assistant_guests']) db.prepare(`DELETE FROM ${t} WHERE link_id = ?`).run(linkId);
        db.prepare("UPDATE bindings SET app_ids = '[]' WHERE host_id = ?").run(HOST_PREFIX + linkId);
        db.prepare(`UPDATE assistant_deliveries SET state = 'dropped' WHERE state = 'pending' AND ${ofLink}`).run(linkId);
        db.prepare(`UPDATE requests SET status = 'cancelled', error_code = 'assistant_removed' WHERE status = 'queued' AND ${ofLink}`).run(linkId);
        db.prepare("DELETE FROM locks WHERE holder_request_id IN (SELECT request_id FROM requests WHERE error_code = 'assistant_removed')").run();
      });
    },
    purgeLink(linkId) {
      tx(() => {
        for (const r of db.prepare('SELECT conversation_id FROM assistant_convs WHERE link_id = ?').all(linkId)) dropConversation(r.conversation_id);
        for (const t of ['assistant_files', 'assistant_rooms', 'assistant_guests', 'assistant_tasks', 'assistant_links']) db.prepare(`DELETE FROM ${t} WHERE link_id = ?`).run(linkId);
      });
    },

    // --- 대화 맥락 ---
    conv(conversationId) {
      const r = db.prepare('SELECT * FROM assistant_convs WHERE conversation_id = ?').get(conversationId);
      return r ? { conversationId, linkId: r.link_id, kind: r.kind, contextId: r.context_id, pendingTask: r.pending_task, pendingBy: r.pending_by, roomRef: r.room_ref } : null;
    },
    setContext(conversationId, contextId) { if (contextId) db.prepare('UPDATE assistant_convs SET context_id = ? WHERE conversation_id = ? AND context_id IS NULL').run(contextId, conversationId); },
    clearContext(conversationId) { db.prepare('UPDATE assistant_convs SET context_id = NULL, pending_task = NULL WHERE conversation_id = ?').run(conversationId); },
    // by: 되물음을 받은 사람(주인은 null). 다른 사람의 일이 끝났다고 지우지 않는다
    setPendingTask(conversationId, taskId, by = null) {
      if (taskId) db.prepare('UPDATE assistant_convs SET pending_task = ?, pending_by = ? WHERE conversation_id = ?').run(taskId, by, conversationId);
      else db.prepare('UPDATE assistant_convs SET pending_task = NULL, pending_by = NULL WHERE conversation_id = ? AND pending_by IS ?').run(conversationId, by);
    },

    // --- 방 ---
    sawRoom({ roomKey, userId, platform, botId, kind, title, byOwner }) {
      db.prepare(`INSERT INTO messenger_rooms (room_key, user_id, platform, bot_id, kind, title, by_owner, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (room_key, user_id) DO UPDATE SET kind = excluded.kind, title = COALESCE(excluded.title, title), by_owner = MAX(by_owner, excluded.by_owner), last_at = excluded.last_at`)
        .run(roomKey, userId, platform, botId, kind, title ?? null, byOwner ? 1 : 0, now());
    },
    forgetDms(userId, platform, botId) { db.prepare("UPDATE messenger_rooms SET by_owner = 0 WHERE user_id = ? AND platform = ? AND bot_id = ? AND kind = 'dm'").run(userId, platform, botId); },
    knownRooms(userId) { return db.prepare('SELECT * FROM messenger_rooms WHERE user_id = ? ORDER BY last_at DESC LIMIT 100').all(userId).map(seenView); },
    // 화면 목록(최근 100개)에 없는 오래된 방도 빠짐없이 찾는다
    knownRoom(userId, roomKey) { const r = db.prepare('SELECT * FROM messenger_rooms WHERE user_id = ? AND room_key = ?').get(userId, roomKey); return r ? seenView(r) : null; },
    ownDms(userId, platform, botId) { return db.prepare("SELECT * FROM messenger_rooms WHERE user_id = ? AND platform = ? AND bot_id = ? AND kind = 'dm' AND by_owner = 1 ORDER BY last_at DESC").all(userId, platform, botId).map(seenView); },
    // 사람이 이 방에서 뺀 비서: 다시 직접 더하거나 봇을 지울 때까지 개수·시간과 상관없이 남긴다
    roomOff(userId, roomKey, assistant) { return Boolean(db.prepare('SELECT 1 FROM assistant_room_offs WHERE room_key = ? AND user_id = ? AND assistant = ?').get(roomKey, userId, assistant)); },
    setRoomOff(userId, roomKey, assistant, off) {
      if (off) db.prepare('INSERT OR IGNORE INTO assistant_room_offs (room_key, user_id, assistant, created_at) VALUES (?, ?, ?, ?)').run(roomKey, userId, assistant, now());
      else db.prepare('DELETE FROM assistant_room_offs WHERE room_key = ? AND user_id = ? AND assistant = ?').run(roomKey, userId, assistant);
    },
    clearRoomOffs(userId, prefix, assistant) { db.prepare('DELETE FROM assistant_room_offs WHERE user_id = ? AND assistant = ? AND substr(room_key, 1, ?) = ?').run(userId, assistant, prefix.length, prefix); },
    roomsOf(linkId) { return db.prepare('SELECT * FROM assistant_rooms WHERE link_id = ? ORDER BY created_at').all(linkId).map(roomView); },
    // 이 방에 더한 비서들(누가 보냈는지와 무관하게)
    roomLinks(roomKey) { return db.prepare('SELECT link_id FROM assistant_rooms WHERE room_key = ? ORDER BY created_at').all(roomKey).map((r) => link(r.link_id)).filter(Boolean); },
    // 방마다 더 허용한 사람(F52)과, 고를 수 있게 그 방에서 본 사람(번호만)
    guests(roomKey, linkId) { return db.prepare('SELECT sender_id FROM assistant_guests WHERE room_key = ? AND link_id = ? ORDER BY created_at').all(roomKey, linkId).map((r) => r.sender_id); },
    setGuest(roomKey, linkId, senderId, on) {
      if (on) db.prepare('INSERT OR IGNORE INTO assistant_guests (room_key, link_id, sender_id, created_at) VALUES (?, ?, ?, ?)').run(roomKey, linkId, senderId, now());
      else {
        db.prepare('DELETE FROM assistant_guests WHERE room_key = ? AND link_id = ? AND sender_id = ?').run(roomKey, linkId, senderId);
        dropLine('d.room_key = ? AND EXISTS (SELECT 1 FROM assistant_tasks q WHERE q.request_id = r.request_id AND q.link_id = ? AND q.asked_by = ?)', roomKey, linkId, senderId);
      }
    },
    sawPerson(roomKey, senderId, name = null) { db.prepare('INSERT INTO assistant_room_people (room_key, sender_id, name, last_at) VALUES (?, ?, ?, ?) ON CONFLICT (room_key, sender_id) DO UPDATE SET name = COALESCE(excluded.name, name), last_at = excluded.last_at').run(roomKey, senderId, name, now()); },
    // 이 메신저에서 본 그 사람의 이름. 번호의 뜻이 메신저마다 다르므로 같은 메신저 안에서만 찾는다
    senderName(platform, senderId) {
      const p = `${platform}:`; const mine = (k) => k.startsWith(p);
      return db.prepare('SELECT room_key AS k, name FROM assistant_room_people WHERE sender_id = ? AND name IS NOT NULL ORDER BY last_at DESC').all(senderId).find((r) => mine(r.k))?.name
        ?? db.prepare("SELECT title FROM messenger_rooms WHERE platform = ? AND kind = 'dm' AND title IS NOT NULL AND room_key = platform || ':' || bot_id || ':' || ? ORDER BY last_at DESC LIMIT 1").get(platform, senderId)?.title ?? null;
    },
    personName(roomKey, senderId) { return db.prepare('SELECT name FROM assistant_room_people WHERE room_key = ? AND sender_id = ?').get(roomKey, senderId)?.name ?? null; },
    people(roomKey) { return db.prepare('SELECT sender_id FROM assistant_room_people WHERE room_key = ? ORDER BY last_at DESC LIMIT 50').all(roomKey).map((r) => r.sender_id); },
    convsOf(linkId) { return db.prepare('SELECT conversation_id FROM assistant_convs WHERE link_id = ?').all(linkId).map((r) => r.conversation_id); },
    roomGrant(roomKey, conversationId) { return roomView(db.prepare('SELECT * FROM assistant_rooms WHERE room_key = ? AND conversation_id = ?').get(roomKey, conversationId)); },
    roomKeys(conversationId) { return db.prepare('SELECT room_key FROM assistant_rooms WHERE conversation_id = ?').all(conversationId).map((r) => r.room_key); },
    addRoom(l, room) {
      const separate = room.kind === 'group' && l.settings.groupContext !== 'shared';
      const id = separate ? groupConv(l, room.roomKey) : primaryConv(l.linkId);
      return tx(() => {
        if (separate) {
          putBinding(l, id, `${l.name} · ${room.title ?? room.platform}`);
          // 잇마루에 알리는 방의 번호: 봇이 달라도 같은 단체방이면 같다. 먼저 있던 비서의 것을 따른다
          const near = S.placeMembers(l.userId, S.placeOf(room.roomKey, 'group')).map((m) => S.conv(m.conversationId)).find((c) => c?.kind === 'group');
          db.prepare("INSERT OR IGNORE INTO assistant_convs (conversation_id, link_id, kind, room_ref) VALUES (?, ?, 'group', ?)").run(id, l.linkId, near ? near.roomRef ?? near.conversationId.split('_g')[1] : id.split('_g')[1]);
        }
        db.prepare(`INSERT INTO assistant_rooms (room_key, link_id, conversation_id, kind, title, grant_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (room_key, link_id) DO UPDATE SET conversation_id = excluded.conversation_id`).run(room.roomKey, l.linkId, id, room.kind, room.title ?? null, randomUUID().slice(0, 8), now());
        return S.roomsOf(l.linkId).find((r) => r.roomKey === room.roomKey);
      });
    },
    roomNow: (roomKey) => movedRooms.get(roomKey) ?? roomKey,
    // 메신저가 방 번호를 바꿈: 비서·더 허용한 사람·뺀 기록·보낼 답을 새 번호로 옮긴다. 새 방에서 이미 쓰고 있거나 뺀 비서는 그것을 따르고, 옛 방의 허락을 얹지 않는다
    moveRoom(from, to) {
      if (movedRooms.has(from) || movedRooms.has(to) || from === to) return false;
      for (const l of S.roomLinks(from)) if (S.roomOff(l.userId, to, l.assistant)) S.removeRoom(l.linkId, from);
      tx(() => {
        for (const l of S.roomLinks(to)) db.prepare('DELETE FROM assistant_guests WHERE room_key = ? AND link_id = ?').run(from, l.linkId);
        db.prepare('UPDATE messenger_rooms SET by_owner = 1 WHERE room_key = ? AND user_id IN (SELECT user_id FROM messenger_rooms WHERE room_key = ? AND by_owner = 1)').run(to, from);
        for (const x of ['assistant_rooms', 'messenger_rooms', 'assistant_guests', 'assistant_room_people', 'assistant_room_offs', 'assistant_deliveries']) {
          db.prepare(`UPDATE OR IGNORE ${x} SET room_key = ? WHERE room_key = ?`).run(to, from); db.prepare(`DELETE FROM ${x} WHERE room_key = ?`).run(from);
        }
        db.prepare("UPDATE assistant_uploads SET sender = replace(sender, '|' || ? || '|', '|' || ? || '|') WHERE request_id IS NULL AND instr(sender, '|' || ? || '|')").run(from, to, from); // 올려 두고 아직 맡기지 않은 파일
        S.moveCalls(from, to); saveMoved([...movedRooms, [from, to]]);
      });
      movedRooms.set(from, to); // 저장이 끝난 뒤에만 옮긴 것으로 친다
      return true;
    },
    // 나만 있는 방인가. 1:1이라고 분명히 아는 방만 그렇다(모르거나 한 번이라도 단체방으로 본 방은 아니다)
    privateRoom(roomKey) {
      const kinds = db.prepare('SELECT kind FROM messenger_rooms WHERE room_key = ? UNION ALL SELECT kind FROM assistant_rooms WHERE room_key = ?').all(roomKey, roomKey);
      return kinds.length > 0 && kinds.every((r) => r.kind === 'dm');
    },
    removeRoom(linkId, roomKey) {
      return tx(() => {
        dropLine('d.room_key = ? AND r.conversation_id IN (SELECT conversation_id FROM assistant_convs WHERE link_id = ?)', roomKey, linkId);
        db.prepare(`UPDATE assistant_deliveries SET state = 'dropped' WHERE state = 'pending' AND room_key = ? AND ${ofLink}`).run(roomKey, linkId);
        db.prepare('DELETE FROM assistant_guests WHERE link_id = ? AND room_key = ?').run(linkId, roomKey);
        return db.prepare('DELETE FROM assistant_rooms WHERE link_id = ? AND room_key = ?').run(linkId, roomKey).changes === 1;
      });
    },

    // --- 차례 기다리기(답하는 동안 메신저에서 이어 보낸 글) ---
    line(conversationId) { return db.prepare(`SELECT r.request_id FROM requests r WHERE r.conversation_id = ? AND ${IN_LINE} ORDER BY r.rowid`).all(conversationId).map((r) => r.request_id); },
    inLine(requestId) { return Boolean(db.prepare(`SELECT 1 FROM requests r WHERE r.request_id = ? AND ${IN_LINE}`).get(requestId)); },
    // 이 방에서 온 기다리는 글을 모두 보내지 않는다(/stop). 개수를 돌려준다
    dropRoomLine(conversationId, roomKey, except) { return tx(() => dropLine('r.conversation_id = ? AND d.room_key = ? AND r.request_id != ?', conversationId, roomKey, except)).length; },

    // --- 질문 ↔ 잇마루 업무 ---
    addTask({ requestId, linkId, conversationId, participants = [], askedBy = null, origin = null }) {
      db.prepare('INSERT OR IGNORE INTO assistant_tasks (request_id, link_id, conversation_id, kind, participants, asked_by, origin) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(requestId, linkId, conversationId, participants.length ? 'collaboration' : 'task', JSON.stringify(participants), askedBy, origin ? JSON.stringify(origin) : null);
      return S.task(requestId);
    },
    task(requestId) {
      const r = db.prepare('SELECT * FROM assistant_tasks WHERE request_id = ?').get(requestId);
      return r ? { requestId, linkId: r.link_id, conversationId: r.conversation_id, kind: r.kind, remoteId: r.remote_id, participants: JSON.parse(r.participants), approvals: JSON.parse(r.approvals), steps: JSON.parse(r.steps ?? '[]'), sent: JSON.parse(r.sent ?? 'null'), origin: JSON.parse(r.origin ?? 'null'), names: JSON.parse(r.names ?? '[]'), askedBy: r.asked_by, sentAt: r.sent_at, cancelRefused: r.cancel_refused === '1', waiting: r.waiting, reason: r.reason } : null;
    },
    // 표준 연결의 협업 단계와, 보낸 글 그대로(응답을 잃었을 때 같은 번호로 되묻는 데 씀 — 끝나면 지움)
    setSteps(requestId, steps) { db.prepare('UPDATE assistant_tasks SET steps = ? WHERE request_id = ?').run(JSON.stringify(steps), requestId); },
    setSent(requestId, sent) { db.prepare('UPDATE assistant_tasks SET sent = ? WHERE request_id = ?').run(sent ? JSON.stringify(sent) : null, requestId); },
    // 처음 보낸 시각(한 번만)
    markSent(requestId) { db.prepare('UPDATE assistant_tasks SET sent_at = ? WHERE request_id = ? AND sent_at IS NULL').run(now(), requestId); },
    // 비서 앱의 승인을 기다리는 중('approval')인지. 처음이면 방에 한 번 알릴 것으로 적는다. 바뀌었으면 true
    setWaiting(requestId, waiting) {
      if (db.prepare('UPDATE assistant_tasks SET waiting = ? WHERE request_id = ? AND waiting IS NOT ?').run(waiting, requestId, waiting).changes !== 1) return false;
      if (waiting) db.prepare("UPDATE assistant_deliveries SET notice_state = 'pending' WHERE request_id = ? AND notice_state IS NULL").run(requestId);
      return true;
    },
    // 비서가 붙인 파일들의 원래 이름(끝난 상태와 관계없이). 단체방에서 가릴 때만 쓴다
    addNames(requestId, names) {
      const k = names?.length ? S.task(requestId) : null;
      if (k) db.prepare('UPDATE assistant_tasks SET names = ? WHERE request_id = ?').run(JSON.stringify([...new Set([...k.names, ...names])].slice(0, 1000)), requestId);
    },
    // 이 사람의 비서들과 오간 파일 이름 모두
    namesOf(userId) {
      const mine = 'link_id IN (SELECT link_id FROM assistant_links WHERE user_id = ?)';
      const all = new Set(db.prepare(`SELECT name FROM assistant_files WHERE ${mine} UNION SELECT name FROM assistant_uploads WHERE conversation_id IN (SELECT conversation_id FROM assistant_convs WHERE ${mine})`).all(userId, userId).map((r) => r.name));
      for (const r of db.prepare(`SELECT names FROM assistant_tasks WHERE names IS NOT NULL AND ${mine}`).all(userId)) for (const n of JSON.parse(r.names)) all.add(n);
      return [...all];
    },
    setReason(requestId, reason) { db.prepare('UPDATE assistant_tasks SET reason = ? WHERE request_id = ?').run(reason, requestId); },
    // 승인을 기다리는 비서의 이름들(함께 부른 비서 포함)
    waitingNames(requestId) {
      const k = S.task(requestId); if (!k?.waiting) return [];
      const steps = k.steps.filter((s) => s.state === 'auth_required').map((s) => s.name); return steps.length ? steps : [link(k.linkId)?.name].filter(Boolean);
    },
    setCancelRefused(requestId) { return db.prepare("UPDATE assistant_tasks SET cancel_refused = '1' WHERE request_id = ? AND cancel_refused IS NULL").run(requestId).changes === 1; },
    // 답이 오지 않은 채 너무 오래된 의뢰(시각을 적기 전의 것은 접수 시각으로)
    overdue(before) {
      return db.prepare("SELECT t.request_id FROM assistant_tasks t JOIN requests r ON r.request_id = t.request_id WHERE r.status IN ('dispatching', 'running', 'unknown') AND COALESCE(t.sent_at, r.created_at) <= ?").all(before).map((r) => r.request_id);
    },
    // 더 기다리지 않음: 그 업무에 이어 보내지 않고 보관한 글을 지운다. drop이면 방에 보낼 것도 없앤다
    closeWait(requestId, { drop }) {
      const k = S.task(requestId); if (!k) return;
      S.setPendingTask(k.conversationId, null, k.askedBy); S.setWaiting(requestId, null); S.setSent(requestId, null); S.setSteps(requestId, k.steps.map((s) => ({ ...s, text: '' })));
      if (drop) db.prepare("UPDATE assistant_deliveries SET state = 'dropped' WHERE request_id = ? AND state = 'pending'").run(requestId);
    },
    setRemote(requestId, remoteId) { db.prepare('UPDATE assistant_tasks SET remote_id = ? WHERE request_id = ?').run(remoteId, requestId); S.emptyUploads(requestId); },

    // --- 비서에게 보내는 파일(F52-k): 비서가 받았다고 할 때까지만 내용을 두고, 그 뒤에는 이름만 남긴다 ---
    // 아직 의뢰에 붙이지 않은 파일은 한도를 넘으면 오래된 것부터 버린다
    addUpload({ conversationId, sender, name, type, bytes, max }) {
      const fileId = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO assistant_uploads (file_id, conversation_id, sender, name, type, size, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(fileId, conversationId, sender, name, type, bytes.length, createHash('sha256').update(bytes).digest('hex'), bytes, Date.now());
        let size = 0; let count = 0;
        for (const r of db.prepare('SELECT file_id, size FROM assistant_uploads WHERE conversation_id = ? AND sender = ? AND request_id IS NULL ORDER BY rowid DESC').all(conversationId, sender)) {
          size += r.size; count += 1; if (size > max.bytes || count > max.count) db.prepare('DELETE FROM assistant_uploads WHERE file_id = ?').run(r.file_id);
        }
      });
      return { fileId, name, type, size: bytes.length };
    },
    // 올린 사람이 이 대화에 올렸고 아직 쓰지 않은 것만. 하나라도 없으면 null
    freshUploads(ids, conversationId, sender) {
      const got = ids.map((id) => db.prepare('SELECT file_id, name, type, size, sha256 FROM assistant_uploads WHERE file_id = ? AND conversation_id = ? AND sender = ? AND request_id IS NULL').get(id, conversationId, sender));
      return got.every(Boolean) ? got.map((r) => ({ fileId: r.file_id, name: r.name, type: r.type, size: r.size, sha256: r.sha256 })) : null;
    },
    // 같은 글이 다시 온 의뢰면 이미 붙은 파일을 그대로 두고 새로 올라온 것을 버린다
    bindUploads(requestId, ids, alone) {
      tx(() => {
        const had = db.prepare('SELECT 1 FROM assistant_uploads WHERE request_id = ?').get(requestId);
        ids.forEach((id, n) => (had ? db.prepare('DELETE FROM assistant_uploads WHERE file_id = ? AND request_id IS NULL').run(id)
          : db.prepare('UPDATE assistant_uploads SET request_id = ?, n = ?, alone = ? WHERE file_id = ?').run(requestId, n, alone ? 1 : 0, id)));
      });
    },
    // 여럿을 부른 글의 파일: 부른 비서마다 그 대화의 파일로 하나씩 둔다
    copyUploads(ids, conversationId, sender) {
      return tx(() => ids.map((id) => { const fileId = randomUUID(); db.prepare('INSERT INTO assistant_uploads (file_id, conversation_id, sender, name, type, size, sha256, bytes, created_at) SELECT ?, ?, ?, name, type, size, sha256, bytes, ? FROM assistant_uploads WHERE file_id = ?').run(fileId, conversationId, sender, Date.now(), id); return fileId; }));
    },
    dropUploads(ids) { for (const id of ids) db.prepare('DELETE FROM assistant_uploads WHERE file_id = ? AND request_id IS NULL').run(id); },
    uploads(requestId) { return db.prepare('SELECT name, type, size, alone FROM assistant_uploads WHERE request_id = ? ORDER BY n').all(requestId).map((r) => ({ name: r.name, type: r.type, size: r.size, alone: r.alone === 1 })); },
    // 비서에게 넘길 내용. 이미 지웠으면 null
    uploadBytes(requestId) { const all = db.prepare('SELECT name, type, bytes FROM assistant_uploads WHERE request_id = ? ORDER BY n').all(requestId); return all.every((r) => r.bytes) ? all.map((r) => ({ name: r.name, type: r.type, bytes: Buffer.from(r.bytes) })) : null; },
    emptyUploads(requestId) { db.prepare('UPDATE assistant_uploads SET bytes = NULL WHERE request_id = ? AND bytes IS NOT NULL').run(requestId); },
    sweepUploads(before) {
      db.prepare('DELETE FROM assistant_uploads WHERE request_id IS NULL AND created_at < ?').run(before);
      db.prepare(`UPDATE assistant_uploads SET bytes = NULL WHERE bytes IS NOT NULL AND request_id IN (SELECT request_id FROM requests WHERE status IN ${TERMINAL})`).run();
    },
    setApprovals(requestId, approvals) { db.prepare('UPDATE assistant_tasks SET approvals = ? WHERE request_id = ?').run(JSON.stringify(approvals), requestId); },
    request(requestId) { const r = db.prepare('SELECT status, stop_requested_at FROM requests WHERE request_id = ?').get(requestId); return r ? { status: r.status, stopRequested: Boolean(r.stop_requested_at) } : null; },
    // 잇마루에 물어 정리할 결과 불명 질문
    toReconcile(linkId) {
      return db.prepare(`SELECT r.request_id FROM requests r JOIN bindings b ON b.conversation_id = r.conversation_id WHERE b.host_id = ? AND r.status = 'unknown' AND r.error_code IN (${RECONCILABLE.map(() => '?').join(', ')})`)
        .all(HOST_PREFIX + linkId, ...RECONCILABLE).map((r) => r.request_id);
    },
    // 결과 불명 → 처리 중(조회로 그 업무가 있는 것을 확인했을 때만)
    reopen(requestId) {
      return db.prepare(`UPDATE requests SET status = 'running', error_code = NULL WHERE request_id = ? AND status = 'unknown' AND error_code IN (${RECONCILABLE.map(() => '?').join(', ')})`).run(requestId, ...RECONCILABLE).changes === 1;
    },

    // --- 비서가 만든 파일(F52-h): pending → sending → delivered | unknown(보냈는지 모름) | failed | held(이 방에는 올리지 않음). 내용은 두지 않고, 주소는 밖으로 내보내지 않는다 ---
    addFiles(task, linkId, files) {
      const put = db.prepare('INSERT OR IGNORE INTO assistant_files (file_id, request_id, conversation_id, link_id, n, name, type, size, sha256, url, state, reason, touched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      tx(() => files.forEach((f, n) => put.run(randomUUID(), task.requestId, task.conversationId, linkId, n, f.name, f.type, f.size, f.sha256, f.url, f.url ? 'pending' : 'failed', f.reason, Date.now())));
    },
    file(fileId) { const r = db.prepare('SELECT * FROM assistant_files WHERE file_id = ?').get(fileId); return r ? { fileId, requestId: r.request_id, linkId: r.link_id, name: r.name, type: r.type, size: r.size, sha256: r.sha256, url: r.url, state: r.state, tries: r.tries } : null; },
    files(requestId) { return db.prepare('SELECT * FROM assistant_files WHERE request_id = ? ORDER BY rowid').all(requestId).map((r) => ({ fileId: r.file_id, name: r.name, size: r.size, type: r.type, ready: canGet(r), from: link(r.link_id)?.name ?? null })); },
    // 이 비서와 파일이 실제로 오갔는가(보관이 끝난 것도 센다): 파일을 만들었거나, 파일을 붙인 의뢰를 끝냈다
    filesSeen(linkId) {
      return Boolean(db.prepare('SELECT 1 FROM assistant_files WHERE link_id = ? AND url IS NOT NULL LIMIT 1').get(linkId)
        || db.prepare("SELECT 1 FROM assistant_uploads u JOIN assistant_tasks k ON k.request_id = u.request_id JOIN requests r ON r.request_id = u.request_id WHERE k.link_id = ? AND r.status = 'completed' LIMIT 1").get(linkId));
    },
    // 이 의뢰를 받은 방에 보낼 파일. 방에서 뺐으면 null
    roomFiles(requestId, prefix) {
      const g = fileRoom(requestId, prefix); if (!g) return null;
      return { allowed: g.files, files: !g.files ? [] : db.prepare("SELECT * FROM assistant_files WHERE request_id = ? AND state = 'pending' ORDER BY rowid").all(requestId).map((r) => ({ fileId: r.file_id, name: r.name, size: r.size, type: r.type })) };
    },
    markFile(fileId, prefix, state, reason) {
      const f = S.file(fileId); const g = f && fileRoom(f.requestId, prefix); if (!g) return { http: 404, code: 'not_found' };
      const set = (to, from, tries = f.tries) => db.prepare(`UPDATE assistant_files SET state = ?, reason = ?, tries = ? WHERE file_id = ? AND state IN (${from.map(() => '?').join(', ')})`).run(to, reason, tries, fileId, ...from).changes === 1;
      let ok;
      if (state === 'sending') ok = g.files && set('sending', ['pending'], f.tries + 1);
      else if (state === 'held') ok = set('held', ['pending', 'sending']);
      else if (state === 'pending') ok = set(f.tries >= 3 ? 'failed' : 'pending', ['sending']); // 받지 못함 → 나중에 다시, 세 번이면 그만
      else if (['delivered', 'unknown', 'failed'].includes(state)) ok = set(state, ['sending']);
      else return { http: 400, code: 'bad_state' };
      if (!ok) return { http: 409, code: 'not_deliverable', state: f.state };
      db.prepare('UPDATE assistant_files SET touched_at = ? WHERE request_id = ?').run(Date.now(), f.requestId); // 이 의뢰를 보내는 메신저가 살아 있다
      return { http: 200, state: S.file(fileId).state };
    },
    mayFetch(fileId, prefix) { const f = S.file(fileId); return fileRoom(f?.requestId, prefix)?.files === true && f.state === 'sending'; },
    // 못 보낸 파일들을 한 번만 알리게 맡긴다. 아직 보낼 것이 남았으면 null
    tellFiles(requestId, prefix) {
      const g = fileRoom(requestId, prefix); if (!g) return null;
      return tx(() => {
        if (!g.files) db.prepare("UPDATE assistant_files SET state = 'held', reason = 'room' WHERE request_id = ? AND state IN ('pending', 'sending')").run(requestId);
        if (db.prepare("SELECT 1 FROM assistant_files WHERE request_id = ? AND state IN ('pending', 'sending')").get(requestId)) return null;
        const left = db.prepare("SELECT * FROM assistant_files WHERE request_id = ? AND state != 'delivered' AND told IS NULL ORDER BY rowid").all(requestId);
        db.prepare("UPDATE assistant_files SET told = '1' WHERE request_id = ? AND state != 'delivered'").run(requestId);
        if (!g.files) return left.length ? [{ where: 'private' }] : null; // 이름도 개수도 알리지 않는다
        return left.length ? left.map((r) => ({ name: r.name, from: link(r.link_id)?.name ?? null, where: !canGet(r) ? 'app' : r.state === 'unknown' ? 'unsure' : 'web' })) : null;
      });
    },
    untellFiles(requestId, prefix) { if (fileRoom(requestId, prefix)) db.prepare('UPDATE assistant_files SET told = CASE WHEN tries < 6 THEN NULL ELSE told END, tries = tries + 1, touched_at = ? WHERE request_id = ?').run(Date.now(), requestId); }, // 안내를 못 보내는 방에 끝없이 다시 보내지 않는다
    // 답은 갔는데 파일이나 안내가 남은 의뢰. 보내던 중 5분 넘게 소식이 없으면 다시 보내지 않는다
    dueFiles(prefix, leaseMs) {
      db.prepare("UPDATE assistant_files SET state = 'unknown' WHERE state = 'sending' AND touched_at < ?").run(Date.now() - 300_000);
      return db.prepare(`SELECT DISTINCT d.request_id, d.room_key FROM assistant_files f JOIN assistant_deliveries d ON d.request_id = f.request_id JOIN assistant_convs c ON c.conversation_id = d.conversation_id JOIN assistant_rooms g ON g.room_key = d.room_key AND g.link_id = c.link_id
        WHERE d.state IN ('delivered', 'unknown') AND substr(d.room_key, 1, ?) = ? AND f.touched_at <= ? AND f.told IS NULL AND f.state NOT IN ('delivered', 'sending') LIMIT 20`)
        .all(prefix.length, prefix, Date.now() - leaseMs).map((r) => ({ requestId: r.request_id, roomKey: r.room_key }));
    },

    // --- SNS 전달 장부: pending → sending → delivered | failed | unknown(보내던 중 끊김) | dropped(방에서 뺌·해제) ---
    addDelivery(requestId, conversationId, roomKey) {
      db.prepare("INSERT OR IGNORE INTO assistant_deliveries (request_id, room_key, conversation_id, state, touched_at, created_at) VALUES (?, ?, ?, 'pending', ?, ?)").run(requestId, roomKey, conversationId, Date.now(), now());
    },
    touchDelivery(requestId, roomKey) { db.prepare("UPDATE assistant_deliveries SET touched_at = ? WHERE request_id = ? AND room_key = ? AND state = 'pending'").run(Date.now(), requestId, roomKey); },
    delivery(requestId) {
      const r = db.prepare('SELECT * FROM assistant_deliveries WHERE request_id = ?').get(requestId);
      return r ? { requestId, roomKey: r.room_key, conversationId: r.conversation_id, state: r.state, tries: r.tries } : null;
    },
    // 기다리는 메신저가 없는(leaseMs 동안 묻지 않은) 끝난 질문. 보내던 중 2분 넘게 소식이 없으면 두 번 보내지 않고 확인 불가로.
    dueDeliveries(prefix, leaseMs) {
      db.prepare("UPDATE assistant_deliveries SET state = 'unknown' WHERE state = 'sending' AND touched_at < ?").run(Date.now() - 120_000);
      return db.prepare(`SELECT d.request_id, d.room_key, d.conversation_id, r.status, r.answer, r.error_code FROM assistant_deliveries d JOIN requests r ON r.request_id = d.request_id
        JOIN assistant_convs c ON c.conversation_id = d.conversation_id JOIN assistant_rooms g ON g.room_key = d.room_key AND g.link_id = c.link_id
        WHERE d.state = 'pending' AND substr(d.room_key, 1, ?) = ? AND (d.touched_at <= ? OR (d.tries = 0 AND ${OF_CALL})) AND r.status IN ${TERMINAL} ORDER BY d.created_at LIMIT 20`)
        .all(prefix.length, prefix, Date.now() - leaseMs)
        .map((r) => ({ requestId: r.request_id, roomKey: r.room_key, conversationId: r.conversation_id, status: r.status, answer: r.answer, errorCode: r.error_code }));
    },
    // 기다리는 메신저가 없는 승인 안내. 보내던 중 끊긴 것은 다시 보내지 않는다
    dueNotices(prefix, leaseMs) {
      db.prepare("UPDATE assistant_deliveries SET notice_state = 'unknown' WHERE notice_state = 'sending' AND CAST(notice_at AS INTEGER) < ?").run(Date.now() - 120_000);
      return db.prepare(`SELECT d.request_id, d.room_key FROM assistant_deliveries d JOIN requests r ON r.request_id = d.request_id JOIN assistant_tasks k ON k.request_id = d.request_id
        JOIN assistant_rooms g ON g.room_key = d.room_key AND g.link_id = k.link_id
        WHERE d.state = 'pending' AND d.notice_state = 'pending' AND k.waiting = 'approval' AND r.status IN ('dispatching', 'running') AND substr(d.room_key, 1, ?) = ? AND (d.touched_at <= ? OR ${OF_CALL}) ORDER BY d.created_at LIMIT 20`)
        .all(prefix.length, prefix, Date.now() - leaseMs).map((r) => ({ requestId: r.request_id, roomKey: r.room_key }));
    },
    // 이 방의 마지막 의뢰. 아직 차례를 기다리는 것보다 하고 있는 일이 먼저다
    lastDelivery: (roomKey) => db.prepare(`SELECT d.request_id AS requestId, d.conversation_id AS conversationId FROM assistant_deliveries d LEFT JOIN requests r ON r.request_id = d.request_id WHERE d.room_key = ? ORDER BY COALESCE(${IN_LINE}, 0), d.rowid DESC LIMIT 1`).get(roomKey) ?? null,
    markDelivery(requestId, prefix, state) {
      const d = S.delivery(requestId);
      if (!d || !d.roomKey.startsWith(prefix)) return { http: 404, code: 'not_found' };
      const set = (to, from, tries = d.tries) => db.prepare('UPDATE assistant_deliveries SET state = ?, tries = ?, touched_at = ? WHERE request_id = ? AND state = ?').run(to, tries, Date.now(), requestId, from).changes === 1;
      let ok;
      const note = (to, from) => db.prepare('UPDATE assistant_deliveries SET notice_state = ?, notice_at = ? WHERE request_id = ? AND notice_state = ?').run(to, String(Date.now()), requestId, from).changes === 1;
      if (state === 'notice_sending') return S.task(requestId)?.waiting === 'approval' && d.state === 'pending' && note('sending', 'pending') ? { http: 200, state } : { http: 409, code: 'not_deliverable', state: d.state };
      if (['notice_sent', 'notice_unknown', 'notice_pending'].includes(state)) return note(state.slice(7), 'sending') ? { http: 200, state } : { http: 409, code: 'not_deliverable', state: d.state };
      if (state === 'sending') ok = set('sending', 'pending', d.tries + 1);
      else if (state === 'delivered') ok = set('delivered', 'sending');
      else if (state === 'unknown') ok = set('unknown', 'sending'); // 일부만 간 글 — 통째로 다시 보내지 않는다
      else if (state === 'failed') ok = set(d.tries >= 3 ? 'failed' : 'pending', 'sending');
      else return { http: 400, code: 'bad_state' };
      return ok ? { http: 200, state: S.delivery(requestId).state } : { http: 409, code: 'not_deliverable', state: d.state };
    },
  };
  Object.assign(S, createCallStore(db, { tx, moved: () => movedRooms, link }));
  // 같은 방인데 봇마다 방 번호가 달랐던 단체방 대화(F70 전): 그 방에 먼저 있던 대화의 번호로 맞춘다
  { const first = new Map();
    for (const r of db.prepare("SELECT r.room_key, l.user_id, c.conversation_id, c.room_ref FROM assistant_rooms r JOIN assistant_links l ON l.link_id = r.link_id JOIN assistant_convs c ON c.conversation_id = r.conversation_id WHERE r.kind = 'group' AND c.kind = 'group' ORDER BY r.created_at, r.rowid").all()) {
      const k = `${r.user_id}|${S.placeOf(r.room_key, 'group')}`; if (!first.has(k)) first.set(k, r.room_ref ?? r.conversation_id.split('_g')[1]);
      if (!r.room_ref) db.prepare('UPDATE assistant_convs SET room_ref = ? WHERE conversation_id = ?').run(first.get(k), r.conversation_id);
    } }
  return S;
}
