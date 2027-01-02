// 방에서 여럿 부르기와 서로 주고받기(F70)의 장부. 차례마다 질문 하나를 만들고, 그 번호가 여기 남아 다시 켜도 같은 차례를 두 번 보내지 않는다.
// 시킨 글과 참고 글은 그 일이 열려 있는 동안만 둔다(대화 기록은 requests에 있다).
import { randomUUID } from 'node:crypto';

export const ROOM_LIMIT = Object.freeze({ base: 10, max: 50 }); // 답을 합쳐 세는 횟수: 기본값과 화면에서 고를 수 있는 가장 큰 값
export const OPEN = Object.freeze(['running', 'asking', 'waiting']); // asking: 계속할지 여쭘, waiting: 비서의 질문에 주인의 답을 기다림
const SCHEMA = `
CREATE TABLE IF NOT EXISTS assistant_calls (call_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, place TEXT NOT NULL, room_key TEXT NOT NULL, thread TEXT, asked_by TEXT NOT NULL, kind TEXT NOT NULL,
  members TEXT NOT NULL, names TEXT NOT NULL DEFAULT '{}', question TEXT NOT NULL, forwarded INTEGER NOT NULL DEFAULT 0, digest TEXT NOT NULL, seen TEXT NOT NULL, step INTEGER NOT NULL, cap INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS assistant_call_turns (call_id TEXT NOT NULL, n INTEGER NOT NULL, link_id TEXT NOT NULL, name TEXT NOT NULL, room_key TEXT NOT NULL, conversation_id TEXT, request_id TEXT, question TEXT, refs TEXT, files TEXT,
  forwarded INTEGER NOT NULL DEFAULT 0, mark TEXT, told TEXT, state TEXT NOT NULL DEFAULT 'open', PRIMARY KEY (call_id, n));
CREATE INDEX IF NOT EXISTS assistant_call_turns_req ON assistant_call_turns (request_id);
CREATE TABLE IF NOT EXISTS assistant_call_notes (note_id INTEGER PRIMARY KEY AUTOINCREMENT, call_id TEXT NOT NULL, room_key TEXT NOT NULL, name TEXT NOT NULL, code TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', tries INTEGER NOT NULL DEFAULT 0, touched_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS assistant_call_limits (user_id TEXT NOT NULL, place TEXT NOT NULL, max INTEGER NOT NULL, PRIMARY KEY (user_id, place));
`;
const inList = (list) => list.map((x) => `'${x}'`).join(', ');

export function createCallStore(db, { tx, moved, link }) {
  db.exec(SCHEMA);
  const spot = (roomKey) => { const [platform, , ...chat] = roomKey.split(':'); return `${platform}:${chat.join(':')}`; };
  // 단체방은 봇이 여럿이어도 한 자리, 1:1은 봇마다 다른 자리. 번호가 바뀐 방은 먼저 옮긴 봇을 따라 새 번호로 본다
  function placeOf(roomKey, kind) {
    if (kind === 'dm') return roomKey;
    const at = spot(roomKey); const hit = [...moved()].find(([from]) => spot(from) === at); return hit ? spot(hit[1]) : at;
  }
  const callOf = (r) => (r ? { callId: r.call_id, userId: r.user_id, place: r.place, roomKey: r.room_key, thread: r.thread, askedBy: r.asked_by, kind: r.kind, members: JSON.parse(r.members), names: JSON.parse(r.names), question: r.question, forwarded: r.forwarded === 1,
    seen: JSON.parse(r.seen), step: r.step, cap: r.cap, used: r.used, state: r.state, createdAt: r.created_at, updatedAt: r.updated_at } : null);
  const turnOf = (r) => (r ? { callId: r.call_id, n: r.n, linkId: r.link_id, name: r.name, roomKey: r.room_key, conversationId: r.conversation_id, requestId: r.request_id, question: r.question, forwarded: r.forwarded === 1, refs: JSON.parse(r.refs ?? '[]'), files: JSON.parse(r.files ?? '[]'), mark: r.mark, told: r.told, state: r.state } : null);
  const putTurn = (callId, n, { linkId, name, roomKey, question = null, forwarded = false, refs = [], files = [] }) => db.prepare('INSERT INTO assistant_call_turns (call_id, n, link_id, name, room_key, question, forwarded, refs, files) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(callId, n, linkId, name, roomKey, question, forwarded ? 1 : 0, refs.length ? JSON.stringify(refs) : null, files.length ? JSON.stringify(files) : null);

  const C = {
    placeOf,
    // 이 자리에 붙어 있는 이 사람의 비서들(비서마다 한 번). 방이 여럿이면 near를 먼저 고른다
    placeMembers(userId, place, near = null) {
      const rows = db.prepare('SELECT r.* FROM assistant_rooms r JOIN assistant_links l ON l.link_id = r.link_id WHERE l.user_id = ? ORDER BY r.created_at').all(userId).filter((r) => placeOf(r.room_key, r.kind) === place);
      const all = new Map(); for (const r of rows) if (!all.has(r.link_id) || r.room_key === near) all.set(r.link_id, { linkId: r.link_id, roomKey: r.room_key, conversationId: r.conversation_id, kind: r.kind, title: r.title });
      return [...all.values()].map((m) => ({ ...m, link: link(m.linkId) }));
    },
    // 비서가 둘 이상 있는 자리와 그 횟수(설정 화면)
    talkPlaces(userId) {
      const places = new Map();
      for (const r of db.prepare('SELECT r.room_key, r.kind, r.link_id, COALESCE(m.title, r.title) AS title FROM assistant_rooms r JOIN assistant_links l ON l.link_id = r.link_id LEFT JOIN messenger_rooms m ON m.room_key = r.room_key AND m.user_id = l.user_id WHERE l.user_id = ? ORDER BY r.created_at').all(userId)) {
        const place = placeOf(r.room_key, r.kind); const p = places.get(place) ?? { place, platform: r.room_key.split(':')[0], kind: r.kind, title: null, links: new Set() };
        p.title ??= r.title; p.links.add(r.link_id); places.set(place, p);
      }
      return [...places.values()].filter((p) => p.links.size > 1).map(({ links, ...p }) => ({ ...p, max: C.limit(userId, p.place) }));
    },
    limit: (userId, place) => db.prepare('SELECT max FROM assistant_call_limits WHERE user_id = ? AND place = ?').get(userId, place)?.max ?? ROOM_LIMIT.base,
    setLimit(userId, place, max) { db.prepare('INSERT INTO assistant_call_limits (user_id, place, max) VALUES (?, ?, ?) ON CONFLICT (user_id, place) DO UPDATE SET max = excluded.max').run(userId, place, max); },

    call: (callId) => callOf(db.prepare('SELECT * FROM assistant_calls WHERE call_id = ?').get(callId)),
    openCalls: (userId, place) => db.prepare(`SELECT * FROM assistant_calls WHERE user_id = ? AND place = ? AND state IN (${inList(OPEN)}) ORDER BY created_at DESC, rowid DESC`).all(userId, place).map(callOf),
    unfinished: () => db.prepare("SELECT DISTINCT c.call_id FROM assistant_calls c JOIN assistant_call_turns t ON t.call_id = c.call_id WHERE t.state = 'open' OR c.state = 'running'").all().map((r) => r.call_id),
    // 대답을 기다린 지 오래된 일
    idleCalls: (before) => db.prepare("SELECT call_id FROM assistant_calls WHERE state IN ('asking', 'waiting') AND updated_at < ?").all(before).map((r) => r.call_id),
    // 같은 글이 이미 왔는가: 같은 봇이 다시 낸 것, 또는 같은 방의 다른 봇이 방금 먼저 낸 것
    sameCall(userId, place, askedBy, digest, bot, msg, sinceMs) {
      for (const c of db.prepare('SELECT * FROM assistant_calls WHERE user_id = ? AND place = ? AND asked_by = ? AND digest = ? ORDER BY created_at, rowid').all(userId, place, askedBy, digest).map(callOf)) {
        if (c.seen.some(([b, x]) => b === bot && x === msg)) return c;
        if (c.createdAt < Date.now() - sinceMs || c.seen.some(([b]) => b === bot)) continue;
        db.prepare('UPDATE assistant_calls SET seen = ? WHERE call_id = ?').run(JSON.stringify([...c.seen, [bot, msg]]), c.callId); return c;
      }
      return null;
    },
    addCall({ userId, place, roomKey, thread, askedBy, kind, members, names, question, forwarded, digest, seen, step }, turns) {
      const callId = randomUUID().replaceAll('-', '').slice(0, 16); const now = Date.now();
      tx(() => {
        db.prepare("INSERT INTO assistant_calls (call_id, user_id, place, room_key, thread, asked_by, kind, members, names, question, forwarded, digest, seen, step, cap, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)")
          .run(callId, userId, place, roomKey, thread, askedBy, kind, JSON.stringify(members), JSON.stringify(names), question, forwarded ? 1 : 0, digest, JSON.stringify(seen), step, step, now, now);
        turns.forEach((x, i) => putTurn(callId, i + 1, x));
      });
      return C.call(callId);
    },
    // 끝난 일은 시킨 글을 지운다
    setCall(callId, state, { cap } = {}) {
      db.prepare('UPDATE assistant_calls SET state = ?, cap = COALESCE(?, cap), updated_at = ? WHERE call_id = ?').run(state, cap ?? null, Date.now(), callId);
      if (!OPEN.includes(state)) { db.prepare("UPDATE assistant_calls SET question = '' WHERE call_id = ?").run(callId); db.prepare('UPDATE assistant_call_turns SET question = NULL, refs = NULL, files = NULL WHERE call_id = ? AND (request_id IS NOT NULL OR state = ?)').run(callId, 'done'); }
    },
    // 지금 상태일 때만 바꾼다(같은 대답이 두 봇으로 와도 한 번)
    resume(callId, from, { more = false, turn }) {
      return tx(() => {
        const c = C.call(callId); if (c?.state !== from) return false;
        C.setCall(callId, 'running', more ? { cap: Math.max(c.cap, c.used) + c.step } : {}); putTurn(callId, (C.turns(callId).at(-1)?.n ?? 0) + 1, turn); return true;
      });
    },

    turns: (callId) => db.prepare('SELECT * FROM assistant_call_turns WHERE call_id = ? ORDER BY n').all(callId).map(turnOf),
    callTurn: (requestId) => turnOf(db.prepare('SELECT * FROM assistant_call_turns WHERE request_id = ?').get(requestId ?? '')),
    sentTurn(callId, n, { requestId, conversationId, roomKey }) { db.prepare('UPDATE assistant_call_turns SET request_id = ?, conversation_id = ?, room_key = ? WHERE call_id = ? AND n = ?').run(requestId, conversationId, roomKey, callId, n); },
    // 접수는 됐는데 번호를 적기 전에 꺼진 차례
    requestByKey: (conversationId, key) => db.prepare('SELECT request_id FROM requests WHERE conversation_id = ? AND idem_key = ?').get(conversationId, key)?.request_id ?? null,
    // 지금은 멈출 수 없는 차례에 멈추라고 한 것: 아직 가지 않았으면 보내지 않고, 결과를 모르면 다시 보내지 않는다
    noteStop(requestId) { db.prepare("UPDATE requests SET stop_requested_at = COALESCE(stop_requested_at, ?) WHERE request_id = ? AND status IN ('unknown', 'dispatching', 'running')").run(new Date().toISOString(), requestId); },
    markTurn(requestId, mark) { db.prepare('UPDATE assistant_call_turns SET mark = ? WHERE request_id = ?').run(mark, requestId); },
    tellTurn(callId, n, told) { return db.prepare('UPDATE assistant_call_turns SET told = ? WHERE call_id = ? AND n = ? AND told IS NOT ?').run(told, callId, n, told).changes === 1; },
    // 차례 하나를 닫고 일의 상태를 바꾸고 다음 차례를 적는 것을 한 번에: 사이에 꺼져도 같은 차례가 두 번 생기지 않는다
    endTurn(callId, n, { answered = false, state = null, next = null } = {}) {
      return tx(() => {
        if (db.prepare("UPDATE assistant_call_turns SET state = 'done', refs = NULL, files = NULL WHERE call_id = ? AND n = ? AND state = 'open'").run(callId, n).changes !== 1) return false;
        if (answered) db.prepare('UPDATE assistant_calls SET used = used + 1 WHERE call_id = ?').run(callId);
        if (state) C.setCall(callId, state);
        if (next) putTurn(callId, n + 1, next);
        return true;
      });
    },
    outcome(requestId) { const r = db.prepare('SELECT status, answer, error_code FROM requests WHERE request_id = ?').get(requestId ?? ''); return r ? { status: r.status, answer: r.answer, errorCode: r.error_code } : null; },
    dropDelivery(requestId) { db.prepare("UPDATE assistant_deliveries SET state = 'dropped' WHERE request_id = ? AND state = 'pending'").run(requestId); },

    // 답이 올 수 없을 때의 한 줄
    addNote(callId, roomKey, name, code) { db.prepare('INSERT INTO assistant_call_notes (call_id, room_key, name, code, created_at) VALUES (?, ?, ?, ?, ?)').run(callId, roomKey, name, code, Date.now()); },
    dueCallNotes(prefix, leaseMs = 60_000) {
      db.prepare("UPDATE assistant_call_notes SET state = 'unknown' WHERE state = 'sending' AND touched_at < ?").run(Date.now() - 120_000);
      return db.prepare("SELECT n.*, c.thread FROM assistant_call_notes n JOIN assistant_calls c ON c.call_id = n.call_id WHERE n.state = 'pending' AND n.created_at > ? AND (n.tries = 0 OR n.touched_at <= ?) AND substr(n.room_key, 1, ?) = ? AND EXISTS (SELECT 1 FROM messenger_rooms m WHERE m.room_key = n.room_key AND m.user_id = c.user_id) ORDER BY n.note_id LIMIT 20").all(Date.now() - 86_400_000, Date.now() - leaseMs, prefix.length, prefix) /* 하루가 지난 한 줄은 뒤늦게 보내지 않는다 */
        .map((r) => ({ noteId: r.note_id, roomKey: r.room_key, thread: r.thread, name: r.name, code: r.code }));
    },
    markCallNote(noteId, prefix, state) {
      const r = db.prepare('SELECT * FROM assistant_call_notes WHERE note_id = ?').get(noteId); if (!r?.room_key.startsWith(prefix)) return false;
      const set = (to, from) => db.prepare('UPDATE assistant_call_notes SET state = ?, tries = tries + ?, touched_at = ? WHERE note_id = ? AND state = ?').run(to, to === 'sending' ? 1 : 0, Date.now(), noteId, from).changes === 1;
      return state === 'sending' ? set('sending', 'pending') : state === 'sent' ? set('sent', 'sending') : state === 'failed' ? set(r.tries >= 3 ? 'failed' : 'pending', 'sending') : false;
    },

    // 방 번호가 바뀜(moveRoom의 저장 안에서 부른다)
    moveCalls(from, to) {
      for (const t of ['assistant_calls', 'assistant_call_turns', 'assistant_call_notes']) db.prepare(`UPDATE ${t} SET room_key = ? WHERE room_key = ?`).run(to, from);
      db.prepare('UPDATE assistant_calls SET place = ? WHERE place = ?').run(spot(to), spot(from));
      db.prepare('UPDATE OR IGNORE assistant_call_limits SET place = ? WHERE place = ?').run(spot(to), spot(from)); db.prepare('DELETE FROM assistant_call_limits WHERE place = ?').run(spot(from));
    },
    dropCalls(userId) {
      for (const t of ['assistant_call_turns', 'assistant_call_notes']) db.prepare(`DELETE FROM ${t} WHERE call_id IN (SELECT call_id FROM assistant_calls WHERE user_id = ?)`).run(userId);
      for (const t of ['assistant_calls', 'assistant_call_limits']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
    },
    sweepCalls(before) {
      const old = `SELECT call_id FROM assistant_calls WHERE updated_at < ? AND state NOT IN (${inList(OPEN)})`;
      for (const t of ['assistant_call_turns', 'assistant_call_notes', 'assistant_calls']) db.prepare(`DELETE FROM ${t} WHERE call_id IN (${old})`).run(before);
    },
  };
  return C;
}
