// 방에서 여럿 부르기와 서로 주고받기(F70, 설계 PERSONAL_ASSISTANTS 5절). 잇마루와 직접 이은 계정만.
// - 메신저는 시킨 글을 한 번 넘기고, 차례·횟수·멈춤은 여기서 정한다. 질문 접수와 권한 검사는 다른 질문과 같은 길(ask)을 쓴다.
// - 질문의 상태가 바뀔 때마다 changed(requestId)로 이어 가고, 놓친 것은 sweep이 다시 본다. 로그에는 상태만 남긴다.
import { createHash } from 'node:crypto';
import { t } from '../i18n/index.mjs';
import { RECONCILABLE } from './assistant-store.mjs';
import { ROOM_LIMIT } from './assistant-calls-store.mjs';
import { UPLOAD } from './upload-types.mjs';

const FINAL = new Set(['completed', 'failed', 'cancelled', 'abandoned', 'unknown', 'approval_required']);
const TIMING = { sweepMs: 30_000, sameMs: 30_000, askMs: 86_400_000, keepMs: 30 * 86_400_000, stoppedMs: 15_000, lostMs: 300_000 };

// conversationOf(principal, conversationId) → 지금 이 사람이 이 방에서 쓸 수 있는 대화(없으면 null), principalOf(userId, roomKey, sender) → 서버가 만드는 차례의 보낸 사람(권한을 잃었으면 null)
export function createRoomCalls({ store, joined, callNames, seen = (roomKey, body) => body, principalOf, conversationOf, ask, uploaderOf, botOn = () => true, stopped = () => {}, recheck = () => {}, wake = () => {}, log = () => {}, timing = {} }) {
  const A = store.assistants; const T = { ...TIMING, ...timing }; let closed = false;
  const note = (c, turn, code) => { if (c.state !== 'stopped') A.addNote(c.callId, botOn(turn.roomKey) ? turn.roomKey : c.roomKey, turn.name, code); }; // 그 비서의 봇이 꺼졌으면 시킨 봇이 말한다
  // 같은 비서는 이 일에서 답하던 방에서 이어 답한다(같은 비서가 두 봇에 있어도)
  const roomFor = (c, linkId) => A.turns(c.callId).filter((x) => x.linkId === linkId).at(-1)?.roomKey ?? c.roomKey;
  const memberOf = (c, linkId) => A.placeMembers(c.userId, c.place, roomFor(c, linkId)).find((x) => x.linkId === linkId);
  const nameOf = (c, linkId, m) => m?.link.name ?? c.names[linkId] ?? '?';
  // 한 방의 봇이 여럿이면 같은 글이 봇마다 온다. 먼저 받은 봇이 처리한 글(raw: 글의 지문)은 다른 봇이 다시 처리하지 않는다
  const heardIn = new Map(); const botOf = (p) => `${p.bot?.platform}:${p.bot?.botId}`;
  const heardList = (p, at) => { const k = `${p.userId}|${at}|${p.sender}`; const list = (heardIn.get(k) ?? []).filter((x) => x.at > Date.now() - T.stoppedMs); if (list.length) heardIn.set(k, list); else heardIn.delete(k); return list; };
  const twice = (p, at, raw) => { const x = raw && heardList(p, at).find((y) => y.raw === raw && !y.bots.has(botOf(p))); if (x) x.bots.add(botOf(p)); return Boolean(x); };
  const took = (p, at, raw) => { if (raw) heardIn.set(`${p.userId}|${at}|${p.sender}`, [...heardList(p, at), { raw, bots: new Set([botOf(p)]), at: Date.now() }]); };
  const lostAt = new Map(); // 잇마루와 끊겨 결과를 모르게 된 때
  const place = (principal) => { const room = principal.room && A.knownRoom(principal.userId, principal.room); return room ? A.placeOf(principal.room, room.kind) : null; };
  const turnFor = (m, extra) => ({ linkId: m.linkId, name: m.link.name, roomKey: m.roomKey, ...extra });
  const live = (c) => Boolean(c) && c.updatedAt >= Date.now() - T.askMs;

  function dispatch(callId, turn) {
    const c = A.call(callId); if (!c || closed) return;
    const m = A.placeMembers(c.userId, c.place, turn.roomKey).find((x) => x.linkId === turn.linkId); const key = `call-${c.callId}-${turn.n}`;
    const p = m && joined(c.userId) && principalOf(c.userId, m.roomKey, c.askedBy); const conv = p && conversationOf(p, m.conversationId);
    const done = m && A.requestByKey(m.conversationId, key); // 접수한 뒤 번호를 적기 전에 꺼졌다
    const r = done ? { status: 202, body: { requestId: done } } : conv ? ask(p, conv, key, turn.question ?? c.question, { files: turn.files, forwarded: turn.question === null ? c.forwarded : turn.forwarded }) : { status: 403, body: { error: 'room_call_denied' } };
    if (r.status !== 202) { A.dropUploads(turn.files); end(c, turn, { code: r.body?.error ?? 'failed' }); return; }
    A.sentTurn(c.callId, turn.n, { requestId: r.body.requestId, conversationId: m.conversationId, roomKey: m.roomKey });
    changed(r.body.requestId); // 다시 켠 뒤 같은 번호로 다시 낸 차례는 이미 끝나 있을 수 있다
  }
  const go = (callId) => { for (const x of A.turns(callId)) if (x.state === 'open' && !x.requestId) dispatch(callId, x); };

  // 차례 하나가 끝남. code가 있으면 접수되지 않은 것
  function end(c, turn, { code = null, status = null, answer = null } = {}) {
    if (code) note(c, turn, code);
    const answered = status === 'completed'; let state = null; let next = null;
    if (c.state === 'running' && c.kind === 'each') {
      const used = c.used + (answered ? 1 : 0);
      const after = c.members[(c.members.indexOf(turn.linkId) + 1) % c.members.length];
      if (!answered) state = 'stopped'; else if (turn.mark === 'end') state = 'done'; else if (turn.mark === 'question') state = 'waiting'; else if (used >= c.cap) state = 'asking';
      else { const x = memberOf(c, after); next = { linkId: after, name: nameOf(c, after, x), roomKey: x?.roomKey ?? c.roomKey, refs: [heard(turn, answer)] }; }
    } else if (c.state === 'running' && A.turns(c.callId).every((x) => x.state === 'done' || x.n === turn.n)) state = 'done';
    if (!A.endTurn(c.callId, turn.n, { answered, state, next })) return;
    if (state) log({ event: 'assistant_call', kind: c.kind, state });
    wake();
    if (next) go(c.callId);
  }
  const heard = (turn, answer) => ({ author: 'agent', by: turn.conversationId, text: t('assistants.calls.answer_of', { name: turn.name, answer: seen(turn.roomKey, { requestId: turn.requestId, conversationId: turn.conversationId, answer: answer ?? '' }).answer }) }); // 그 방에 보인 그대로(파일 이름은 넘기지 않는다)

  // 질문의 상태가 바뀜
  function changed(requestId) {
    const turn = !closed && A.callTurn(requestId); if (!turn) return;
    const r = A.outcome(requestId); const c = A.call(turn.callId); if (!r || !c) return;
    if (r.status === 'cancelled') A.dropDelivery(requestId); // 멈췄다는 말은 시킨 사람에게 이미 했다
    if (r.status === 'completed' && turn.mark === 'end' && turn.told === 'empty') A.dropDelivery(requestId);
    if (r.status === 'unknown') {
      const later = RECONCILABLE.includes(r.errorCode); // 다시 닿으면 답을 알 수 있다: 멈추지 않고 기다린다
      // 잠깐 끊긴 것은 알리지 않는다(곧 답이 온다). 오래 끊겨 있으면 한 줄
      if (later) { if (!lostAt.has(requestId)) lostAt.set(requestId, Date.now()); else if (Date.now() - lostAt.get(requestId) >= T.lostMs && c.state !== 'stopped' && turn.told !== 'checking' && A.tellTurn(c.callId, turn.n, 'checking')) { note(c, turn, 'checking'); wake(); } return; }
      if (turn.told !== 'unknown' && A.tellTurn(c.callId, turn.n, 'unknown')) note(c, turn, 'unknown');
      // 상대도 결과를 모른다고 끝낸 일이다: 다시 묻거나 보내지 않고 닫아, 그 비서의 다음 글을 새 대화로 시작하게 한다
      A.clearContext(turn.conversationId); store.closeUnknown(requestId);
    }
    lostAt.delete(requestId);
    if (FINAL.has(r.status) && turn.state === 'open') return end(c, turn, r);
    wake();
  }

  function stopCall(c) {
    const turns = A.turns(c.callId).filter((x) => x.state === 'open'); A.setCall(c.callId, 'stopped'); // 먼저 닫아야 그사이 끝난 답이 다음으로 넘어가지 않는다
    for (const x of turns) {
      if (!x.requestId) { A.dropUploads(x.files); A.endTurn(c.callId, x.n); continue; }
      const r = store.stopRequest({ userId: c.userId, appId: 'app_web' }, x.requestId); // 시킨 사람이 그 비서들의 주인이다
      if (r.http === 409) A.noteStop(x.requestId);
      if (r.status === 'unknown' && !A.task(x.requestId)?.remoteId) { A.clearContext(x.conversationId); store.closeUnknown(x.requestId); } // 물어볼 곳이 없다: 바로 닫아 다음 글을 받는다
      if (r.http === 409) recheck(x.requestId);
      if (r.http === 200 || r.http === 202) stopped(x.conversationId, x.requestId, r.status);
      changed(x.requestId);
    }
    log({ event: 'assistant_call', kind: c.kind, state: 'stopped' });
  }

  const self = {
    changed, sweep,
    // 이 방의 지금: 부를 수 있는 비서와 열려 있는 일. 이 길을 쓰지 않는 계정이면 members가 null
    view(principal) {
      const at = joined(principal.userId) ? place(principal) : null; if (!at) return { members: null, open: null };
      const mine = A.openCalls(principal.userId, at).filter((c) => c.askedBy === principal.sender && (c.state === 'running' || live(c)));
      let c = mine.find((x) => x.kind === 'each') ?? mine[0]; if (c && orphan(c)) c = null;
      return { members: A.placeMembers(principal.userId, at, principal.room)
        .map((m) => ({ linkId: m.linkId, name: m.link.name, callNames: callNames(m.link), mine: m.roomKey === principal.room })), heard: heardList(principal, at).filter((x) => !x.bots.has(botOf(principal))).map((x) => x.raw),
        open: c ? c.state : null, ...(c ? { thread: c.thread } : {}), ...(c?.state === 'waiting' ? { asker: A.turns(c.callId).at(-1)?.linkId ?? null } : {}) };
    },
    // kind: 'all'(각자 답하기) | 'each'(서로 주고받기). members: 부른 비서들(null이면 그 자리의 모두)
    start(principal, { kind, members, question, forwarded = false, files = [], msg, raw = null, thread = null }) {
      const at = joined(principal.userId) ? place(principal) : null; if (!at || !principal.sender) return { http: 409, code: 'assistant_not_ready' };
      const bot = `${principal.bot.platform}:${principal.bot.botId}`; const digest = createHash('sha256').update(JSON.stringify([kind, members ? [...members] : null, question, files.length])).digest('hex');
      if (A.sameCall(principal.userId, at, principal.sender, digest, bot, msg, T.sameMs) || twice(principal, at, raw)) return { http: 200, same: true };
      const here = A.placeMembers(principal.userId, at, principal.room); // 지금 쓸 수 없는 비서도 센다: 그 비서 차례에 까닭 한 줄이 간다
      const list = members ? [...new Set(members)].map((id) => here.find((m) => m.linkId === id)) : here;
      if (!list.length || list.includes(undefined)) return { http: 409, code: 'assistant_not_ready' };
      const each = kind === 'each' && list.length > 1;
      if (each) for (const c of A.openCalls(principal.userId, at).filter((x) => x.kind === 'each')) { if (c.state === 'running') { took(principal, at, raw); return { http: 409, code: 'room_call_busy' }; } A.setCall(c.callId, 'done'); } // 여쭙거나 답을 기다리던 일은 새 일이 대신한다
      self.done(principal);
      const given = files.length ? A.freshUploads(files, 'room', uploaderOf(principal)) : []; if (!given) return { http: 409, code: 'files_gone' };
      if (given.reduce((n, f) => n + f.size, 0) > UPLOAD.bytes) return { http: 413, code: 'assistant_files_big' };
      const copy = (m) => { const p = given.length && principalOf(principal.userId, m.roomKey, principal.sender); return p ? A.copyUploads(files, m.conversationId, uploaderOf(p)) : []; };
      const turns = (each ? list.slice(0, 1) : list).map((m) => turnFor(m, { files: copy(m) }));
      const c = A.addCall({ userId: principal.userId, place: at, roomKey: principal.room, thread, askedBy: principal.sender, kind: each ? 'each' : 'all', members: list.map((m) => m.linkId), names: Object.fromEntries(list.map((m) => [m.linkId, m.link.name])), question, forwarded, digest, seen: [[bot, msg]], step: A.limit(principal.userId, at) }, turns);
      if (given.length) A.dropUploads(files);
      log({ event: 'assistant_call', kind: c.kind, state: 'running' });
      go(c.callId); return { http: 202, callId: c.callId };
    },
    // 계속할지 여쭌 것에 "응"
    more(principal, { raw = null } = {}) { return resume(principal, 'asking', raw, (c, last) => { const after = c.members[(c.members.indexOf(last.linkId) + 1) % c.members.length]; return { linkId: after, refs: [heard(last, A.outcome(last.requestId)?.answer)] }; }); },
    // 비서의 질문에 주인의 답: 물은 비서에게 그 질문과 처음 시킨 말을 함께 붙인 새 의뢰로
    answer(principal, { question, forwarded = false, files = [], raw = null }) {
      if (!question && !files.length) return { http: 400, code: 'bad_request' };
      if (files.length && !A.freshUploads(files, 'room', uploaderOf(principal))) return { http: 409, code: 'files_gone' };
      return resume(principal, 'waiting', raw, (c, last) => ({ linkId: last.linkId, question, forwarded, files, refs: [heard(last, A.outcome(last.requestId)?.answer), { author: c.forwarded ? 'unknown' : 'person', by: 'owner', text: c.question }].filter((x) => x.text) }));
    },
    stop(principal, { raw = null } = {}) {
      const at = joined(principal.userId) ? place(principal) : null; if (!at) return { http: 200, stopped: 0 };
      if (twice(principal, at, raw)) return { http: 200, stopped: 0, same: true };
      const open = A.openCalls(principal.userId, at).filter((c) => c.askedBy === principal.sender); const requests = open.flatMap((c) => A.turns(c.callId).map((x) => x.requestId).filter(Boolean));
      for (const c of open) stopCall(c); if (open.length) took(principal, at, raw);
      return { http: 200, stopped: open.length, requests };
    },
    // 계속할지 여쭌 뒤에 다른 일을 시킴: 그 뒤의 "응"은 새 일의 대답이다
    done(principal) {
      const at = joined(principal.userId) ? place(principal) : null;
      for (const c of at ? A.openCalls(principal.userId, at) : []) if (c.state === 'asking' && c.askedBy === principal.sender) A.setCall(c.callId, 'done');
      return { http: 200 };
    },
    // 이 답 뒤에 붙일 것: 계속할지 여쭙는 중이면 그 횟수
    asking(requestId) { const turn = A.callTurn(requestId); const c = turn && A.call(turn.callId); return c?.state === 'asking' && A.turns(c.callId).at(-1)?.n === turn.n ? c.used : null; },
    threadOf(requestId) { const turn = A.callTurn(requestId); const c = turn && A.call(turn.callId); return c ? { thread: c.thread } : {}; },
    setLimit(userId, where, max) {
      if (!joined(userId) || !A.talkPlaces(userId).some((p) => p.place === where)) return { http: 404, code: 'unknown_room' };
      if (!Number.isInteger(max) || max < 1 || max > ROOM_LIMIT.max) return { http: 400, code: 'bad_settings' };
      A.setLimit(userId, where, max); return { http: 200 };
    },
    close() { closed = true; clearInterval(timer); },
  };
  // 물은 비서의 연결이 지워져 답할 곳이 없는 일
  function orphan(c) { if (c.state !== 'waiting' || A.turns(c.callId).at(-1)?.mark === 'question') return false; A.setCall(c.callId, 'done'); return true; }
  function resume(principal, from, raw, make) {
    const at = joined(principal.userId) ? place(principal) : null; if (at && twice(principal, at, raw)) return { http: 200, same: true };
    const c = at && A.openCalls(principal.userId, at).find((x) => x.kind === 'each' && x.state === from && x.askedBy === principal.sender && live(x)); if (!c) return { http: 200, same: true };
    const last = A.turns(c.callId).at(-1); if (!last || orphan(c)) { A.setCall(c.callId, 'done'); return { http: 200, same: true }; } // 그사이 비서 연결이 지워짐
    const x = make(c, last); const m = memberOf(c, x.linkId);
    const files = x.files?.length && m ? copyAnswer(principal, m, x.files) : [];
    if (!A.resume(c.callId, from, { more: from === 'asking', turn: { ...x, files, name: nameOf(c, x.linkId, m), roomKey: m?.roomKey ?? c.roomKey } })) { A.dropUploads(files); return { http: 200, same: true }; }
    took(principal, at, raw);
    go(c.callId); return { http: 202, callId: c.callId };
  }
  function copyAnswer(principal, m, files) { const p = A.freshUploads(files, 'room', uploaderOf(principal)) && principalOf(principal.userId, m.roomKey, principal.sender); const ids = p ? A.copyUploads(files, m.conversationId, uploaderOf(p)) : []; A.dropUploads(files); return ids; }
  // 다시 켰거나 알림을 놓친 것: 아직 내지 않은 차례를 내고, 끝난 차례를 이어 간다
  function sweep() {
    if (closed) return;
    for (const id of A.idleCalls(Date.now() - T.askMs)) A.setCall(id, 'done'); // 하루 안에 답이 없으면 닫고 시킨 글을 지운다
    for (const id of A.unfinished()) {
      const c = A.call(id); const turns = A.turns(id);
      if (c.state === 'running' && !turns.some((x) => x.state === 'open')) { A.setCall(id, 'stopped'); continue; } // 비서 연결이 지워져 이을 것이 없다
      for (const x of turns.filter((y) => y.state === 'open' && y.requestId)) { if (A.outcome(x.requestId)) changed(x.requestId); else A.endTurn(id, x.n, { state: c.state === 'running' && c.kind === 'each' ? 'stopped' : null }); }
      if (A.call(id).state === 'running') go(id);
    }
    A.sweepCalls(Date.now() - T.keepMs);
  }
  const timer = setInterval(sweep, T.sweepMs); timer.unref?.();
  return self;
}
export { ROOM_LIMIT };
