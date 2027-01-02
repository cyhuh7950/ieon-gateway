// 메신저 공통 처리. 메신저별 연결(텔레그램·디스코드·슬랙)은 메시지를 이 모듈에 넘기고, 돌려받은 글을 보낸다.
// - 허용 목록에 없는 발신자는 /whoami 외에는 응답하지 않는다(처음 설정할 때 내 ID 확인용).
// - 대화방마다 세션 하나를 연결하거나(/use), 1:1 대화에서 /use로 대상 세션을 고른다.
// - 질문은 이어온 서버 API로만 넣는다. 결과 불명이면 다시 보내지 않고 /review로 정리한다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_BOT, ROOM_WORDS, migrateRooms } from '../bots.mjs';
import { UPLOAD } from '../upload-types.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { t as tServer, makeT, errText } from '../../i18n/index.mjs';
const senderCtx = new AsyncLocalStorage(); // M3: 지금 처리 중인 메시지의 보낸 사람

const MAX_CHUNK = { telegram: 3800, discord: 1900, slack: 3800, kakao: 950, line: 4800 };

// 메시지 맨 앞의 부르는 이름을 찾는다: "리뷰, …" · "리뷰: …" · "리뷰야 …" · "@리뷰 …" · "리뷰"만. 찾으면 이름을 떼고 나머지를 돌려준다.
export function stripCallName(text, names, suffixes = tServer('messenger.call_suffixes')) {
  const t = String(text ?? '').trimStart();
  const suf = String(suffixes ?? '').split('|').map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const n of [...names].map((x) => String(x).trim()).filter(Boolean).sort((a, b) => b.length - a.length)) {
    const m = t.match(new RegExp(`^@?${esc(n)}${suf ? `(?:${suf})?` : ''}(?:[,:，]\\s*|\\s+|$)`, 'i'));
    if (m) return { called: true, text: t.slice(m[0].length).trim() };
  }
  return { called: false, text };
}

// 브리지의 중간 안내("[이름] 접수됨 — …")에서 이름 뒤 부분. 카카오·라인은 이 안내를 따로 보내지 않는다.
// 봇 언어용 t: lang은 값 또는 함수(웹에서 바꾸면 바로 반영). 없으면 서버 기본 언어
export function botT(lang) {
  const now = () => (typeof lang === 'function' ? lang() : lang) || null;
  const pick = () => (now() ? makeT(now()) : tServer);
  const t = (key, vars) => pick()(key, vars);
  t.has = (key) => pick().has(key);
  return t;
}

export function splitText(text, max) {
  const out = [];
  let rest = String(text ?? '');
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest.length || !out.length) out.push(rest);
  return out;
}

// opts: { api({method, path, body, headers}) → {status, body}, allowedUsers: {telegram:[], …}, roomsPath, pollMs, waitMs }
export function createBridge(opts) {
  // M3: 한 메시지를 처리하는 동안(그 안의 비동기 호출까지) 서버 요청에 보낸 사람(x-ieon-sender)을 붙인다 — 서버가 연결된 가입자의 대화만 보여 줌
  const rawApi = opts.api;
  opts = { ...opts, api: (req) => { const s = senderCtx.getStore(); return rawApi(s ? { ...req, headers: { ...(req.headers ?? {}), 'x-ieon-sender': s.sender, 'x-ieon-room': encodeURIComponent(s.room) } } : req); } }; // PA: 어느 방에서 온 요청인지도(개인비서는 더한 방에서만 보임)
  // 방 번호가 바뀐 방(텔레그램의 작은 그룹 → 큰 그룹): 옛 방 → 새 방. 옮기는 사이의 요청이 옛 번호로 가도 서버가 새 방으로 읽는다
  const movedRooms = new Map(); const roomNow = (k) => movedRooms.get(k) ?? k;
  // 봇 언어(I18N-b에서 봇마다 고름). 없으면 서버 기본 언어
  const t = botT(opts.lang);
  // 서버가 글과 키를 같이 보낸 이름표는 봇 언어로 다시 바꾼다(키가 없으면 글 그대로)
  const accLabel = (a) => (a.labelKey ? t(a.labelKey, a.labelVars) : a.label);
  const al = () => Object.fromEntries(['allow', 'deny', 'done', 'drop', 'stop', 'giveup', 'confirm'].map((k) => [k, t(`messenger.alias.${k}`)]));
  const ERR = (code, fallback = 'messenger.fail.send') => errText(t, code, { surface: 'messenger', fallback });
  const STATE = (s) => (t.has(`messenger.ns_state.${s}`) ? t(`messenger.ns_state.${s}`) : s);
  const KIND = (k, other = 'other') => t(`messenger.approval.kind.${['command', 'file', 'permissions'].includes(k) ? k : other}`);
  const pollMs = opts.pollMs ?? 2000;
  const waitMs = opts.waitMs ?? 300000;
  // 대화방 연결은 봇마다 따로다. 옛 형식(봇 구분 없음)은 처음 읽을 때 default 봇 것으로 바꿔 저장한다(MULTI_BOTS 3-4).
  // 여러 봇이 함께 쓰도록 roomStore({ rooms, save })를 넘겨받을 수 있다(키에 봇 ID가 있어 겹치지 않음).
  let roomStore = opts.roomStore;
  if (!roomStore) {
    const loaded = migrateRooms(existsSync(opts.roomsPath) ? JSON.parse(readFileSync(opts.roomsPath, 'utf8')) : {});
    const raw = existsSync(opts.roomsPath) ? JSON.parse(readFileSync(opts.roomsPath, 'utf8')) : {};
    roomStore = { rooms: loaded.data.rooms, routes: raw?._v === 2 && raw.routes ? raw.routes : {}, moves: raw?._v === 2 && raw.moves ? raw.moves : {}, save: () => writeFileSync(opts.roomsPath, JSON.stringify({ _v: 2, rooms: roomStore.rooms, ...(Object.keys(roomStore.routes ?? {}).length ? { routes: roomStore.routes } : {}), ...(Object.keys(roomStore.moves ?? {}).length ? { moves: roomStore.moves } : {}) }, null, 2)) };
    if (loaded.changed && existsSync(opts.roomsPath)) roomStore.save();
  }
  const rooms = roomStore.rooms;
  if (!roomStore.routes) roomStore.routes = {};
  const routes = roomStore.routes;
  const moves = roomStore.moves ??= {}; // 새 방 → 옛 방: 아직 서버에 옮기지 못한 것. 파일에 남겨 다시 켠 뒤에도 이어서 옮긴다
  const saveRooms = () => roomStore.save();
  const allowed = opts.isAllowed ?? ((m) => (opts.allowedUsers?.[m.platform] ?? []).map(String).includes(String(m.userId)));
  // W2: 승인(허용·거부)은 주인만 — 봇마다 더한 사람(extraUsers)이 아니라 공통 허용 사용자(사용자 본인)
  const isOwner = opts.isOwner ?? ((m) => (opts.allowedUsers?.[m.platform] ?? []).map(String).includes(String(m.userId)));
  // RC1: 승인 번호(n)는 서버가 대화마다 매긴다 — 메신저를 다시 켜도 /허용 n 이 같은 승인을 가리킨다(전에는 이 프로그램 메모리에만 있었음).
  const EXEC = new Set(['completed', 'failed', 'unknown']);
  // 서버가 예전 버전이라 카드에 번호가 없을 때만 쓰는 대비용 번호(대화방 → [{ n, approvalId }], 이 프로그램 메모리)
  const roomApprovals = new Map();
  const roomKey = (m) => `${roomNow(`${m.platform}:${m.botId ?? opts.botId ?? DEFAULT_BOT}:${m.chatId}`)}${m.threadKey ? `:${m.threadKey}` : ''}`;
  const channelKey = (m) => roomKey({ ...m, threadKey: undefined });
  // 슬랙 스레드는 자기 연결이 있으면 그것, 없으면 채널 연결을 따른다(전에는 스레드를 나누지 않아 모두 채널 연결이었음 — 그 동작 보존).
  // 텔레그램 주제(topic)는 전부터 따로였고 채널 연결을 따르지 않는다.
  const roomConv = (m) => rooms[roomKey(m)] ?? (m.platform === 'slack' && m.threadKey ? rooms[channelKey(m)] : undefined);
  const log = opts.log ?? (() => {});
  // 같은 원본 메시지는 한 번만(메신저 재전송·재접속) — 프로그램 안에서는 10분 기억, 다시 켠 뒤에는 같은 요청 열쇠로 서버가 막음
  const seen = new Map();
  const botOf = (m) => m.botId ?? opts.botId ?? DEFAULT_BOT;
  const seenBefore = (m) => {
    if (!m.msgId) return false;
    const k = `${m.platform}:${botOf(m)}:${m.msgId}`;
    for (const [x, at] of seen) if (Date.now() - at > 10 * 60_000) seen.delete(x);
    if (seen.has(k)) return true;
    seen.set(k, Date.now()); return false;
  };
  const idemKey = (m) => (m.msgId ? 'msg-' + createHash('sha256').update(`${m.platform}:${botOf(m)}:${m.msgId}`).digest('hex').slice(0, 40) : `msg-${randomUUID()}`);
  // 엔진 실행 완료와 답 전달 완료를 나눈다: 대화방 → { requestId, label, delivered }
  const lastAnswer = new Map();
  const retryMs = opts.deliverRetryMs ?? 2000;
  // 안내 글은 못 보내도 처리를 멈추지 않는다(기록만, 내용 없이)
  const safeSend = async (m, send, text) => { try { await send(text); return true; } catch (e) { log({ platform: m.platform, event: 'send_failed', error: String(e.message).slice(0, 40) }); return false; } };
  // 답 전달: 잠깐 실패(retryable)는 두 번 더 해 보고, 끝내 실패하면 기록하고 /last로 다시 받게 한다. 엔진은 다시 돌리지 않는다.
  async function deliver(m, send, conv, requestId, answer) {
    const r = await sendParts(m.platform, send, answer ?? t('messenger.no_answer_kept'));
    lastAnswer.set(roomKey(m), { ...lastAnswer.get(roomKey(m)), requestId, label: conv.label, delivered: r.ok });
    if (r.ok) return true;
    log({ platform: m.platform, event: 'deliver_failed', requestId, error: r.error.slice(0, 40) });
    await safeSend(m, send, t('messenger.deliver_failed', { label: conv.label, error: r.error.slice(0, 30) }));
    return false;
  }
  async function sendParts(platform, send, text) {
    let sent = 0;
    for (const part of splitText(text, MAX_CHUNK[platform] ?? 1900)) {
      for (let attempt = 0; ; attempt++) {
        try { await send(part); sent += 1; break; } catch (e) {
          if (e.retryable && attempt < 2) { await new Promise((ok) => setTimeout(ok, retryMs * (attempt + 1))); continue; }
          return { ok: false, sent, error: String(e.message) };
        }
      }
    }
    return { ok: true, sent };
  }

  // --- PA 개인비서(설계 PERSONAL_ASSISTANTS 5절) ---
  // 답 한 번 전달: 장부를 "보내는 중"으로 바꾼 쪽만 보낸다(기다리던 메신저와 늦은 답 보내기가 겹쳐도 한 번).
  const mark = (requestId, state) => opts.api({ method: 'POST', path: `/v1/assistant-deliveries/${requestId}`, body: { state } }).catch(() => ({ status: 0 }));
  async function deliverOnce(requestId, fn) {
    if ((await mark(requestId, 'sending')).status !== 200) return false;
    const r = await fn();
    await mark(requestId, r.ok ? 'delivered' : r.sent ? 'unknown' : 'failed');
    return r.ok;
  }
  // F52-h: 비서가 만든 파일을 첨부로 보낸다. 파일마다 장부를 "보내는 중"으로 바꾼 쪽만 보내고, 못 보낸 것만 한 줄로 알린다.
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function fetchFile(fileId) {
    for (let i = 0; ; i++) {
      const r = await opts.api({ method: 'GET', path: `/v1/assistant-files/${fileId}`, raw: true }).catch(() => null);
      if (r?.status === 200 || r?.status === 404) return r;
      if (i >= 2) return null;
      await wait(Math.min(Math.max((r?.retryAfter ?? 0) * 1000, retryMs * (i + 1)), 30_000));
    }
  }
  async function sendFile(send, f, bytes) {
    for (let i = 0; ; i++) {
      try { await send.file({ name: f.name, type: f.type, bytes }); return ['delivered']; } catch (e) {
        if (e.retryable && i < 2) { await wait(Math.min(Math.max((e.retryAfter ?? 0) * 1000, retryMs * (i + 1)), 60_000)); continue; }
        return e.unsure ? ['unknown'] : ['failed', e.tooLarge ? 'too_large' : 'send'];
      }
    }
  }
  async function sendFiles(send, requestId) {
    const path = `/v1/assistant-deliveries/${requestId}/files`;
    const r = await opts.api({ method: 'GET', path }).catch(() => null); if (r?.status !== 200) return;
    for (const f of r.body.allowed ? r.body.files : []) { /* 다른 사람이 있는 방에는 아무것도 올리지 않는다 */
      const say = (state, reason) => opts.api({ method: 'POST', path: `/v1/assistant-files/${f.fileId}`, body: { state, reason } }).catch(() => ({ status: 0 }));
      const why = !send.file ? 'unsupported' : f.size > send.file.max ? 'too_large' : null;
      if (why) { await say('held', why); continue; }
      if ((await say('sending')).status !== 200) continue;
      const got = await fetchFile(f.fileId);
      if (!got) await say('pending', 'download'); else if (got.status === 404) await say('failed', 'gone');
      else if (got.bytes.length > send.file.max) await say('held', 'too_large'); else await say(...await sendFile(send, f, got.bytes));
    }
    const left = (await opts.api({ method: 'POST', path, body: {} }).catch(() => null))?.body?.left ?? [];
    if (!left.length) return;
    const untold = () => opts.api({ method: 'POST', path, body: { told: false } }).catch(() => {});
    if (left.some((x) => x.where === 'private')) { try { await send(t('assistants.files_private')); } catch { await untold(); } return; }
    const groups = new Map(); for (const x of left) { const k = t(`messenger.assistant.files.${x.where}`, { label: x.from ?? '' }); groups.set(k, [...(groups.get(k) ?? []), x.name]); }
    const lost = left.some((x) => x.where !== 'unsure');
    try { await send(t(lost ? 'messenger.assistant.files_left' : 'messenger.assistant.files_unsure_only', { list: [...groups].map(([k, v]) => `${k}: ${v.join(', ')}`).join(' / ') })); } catch { await untold(); }
  }
  // F52: 비서 앱의 승인을 기다린다는 안내를 한 번만(기다리던 메신저와 겹쳐도). 하나도 못 보냈으면 다음에 다시
  async function noticeOnce(requestId, names, send) {
    if ((await mark(requestId, 'notice_sending')).status !== 200) return false;
    let ok = true; try { await send(t('messenger.assistant.approval', { label: names.join(', ') })); } catch { ok = false; }
    await mark(requestId, ok ? 'notice_sent' : 'notice_pending'); return ok;
  }
  // 실패 글: 비서가 알린 이유가 있으면 함께
  const failText = (label, code, reason) => t('messenger.ask.failed', { label, err: ERR(code, 'messenger.fail.run') }) + (reason ? '\n' + t('messenger.assistant.reason', { reason }) : '');
  // 글 앞에서 부른 비서들: "도츠, …" · "도츠 듀엣, …" · "도츠랑 듀엣 …"
  function calledAssistants(text, list) {
    const found = []; let rest = String(text ?? '').trim();
    const joins = new RegExp(`^(?:${t('messenger.assistant.joins').split('|').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s+`, 'i');
    for (;;) {
      const next = found.length ? rest.replace(/^[,:&]\s*/, '').replace(joins, '') : rest;
      const hit = list.filter((c) => !found.includes(c)).map((c) => ({ c, r: stripCallName(next, c.assistant.callNames, `${t('messenger.call_suffixes')}|${t('messenger.assistant.joins')}`) })).find((x) => x.r.called);
      if (!hit) return { found, text: rest };
      found.push(hit.c); rest = hit.r.text;
    }
  }
  // F70 방에서 여럿 부르기: "모두, …" · "모두 서로, …" · "도츠 듀엣, …" · "도츠 듀엣 서로, …". 봇의 이름을 뗀 글(bare)은 "모두"에만 쓴다(그 이름이 비서의 이름일 수 있다)
  const ANY = (list) => `(?:${list.join('|')})`;
  const EVERYONE = new RegExp(`^${ANY(ROOM_WORDS.all)}(?:\\s+(${ANY(ROOM_WORDS.each)}))?\\s*[,:，：]\\s*`, 'i'); const EACH = new RegExp(`^${ANY(ROOM_WORDS.each)}(?:\\s*[,:，：]\\s*|\\s+|$)`, 'i');
  function roomCall(text, bare, members) {
    for (const x of [bare, text]) { const m = EVERYONE.exec(String(x ?? '').trim()); if (m) return { kind: m[1] ? 'each' : 'all', members: null, text: x.trim().slice(m[0].length).trim() }; }
    // 봇의 이름이 비서의 이름일 수 있어 떼기 전의 글을 먼저 본다. 그 글에 비서가 없으면 봇의 이름을 뗀 글에서
    const list = members.map((x) => ({ linkId: x.linkId, name: x.name, assistant: x })); let src = text; let c = calledAssistants(text, list);
    if (!c.found.length && bare !== null) { src = bare; c = calledAssistants(bare, list); } if (c.found.length < 2) return null;
    const before = String(src).trim(); const comma = /[,:，]\s*$/.test(before.slice(0, before.length - c.text.length)); const each = comma ? null : EACH.exec(c.text);
    return { kind: each ? 'each' : 'all', members: c.found.map((x) => x.linkId), names: c.found.map((x) => x.name), text: each ? c.text.slice(each[0].length).trim() : c.text };
  }
  const word = (key, text) => t(key).split('|').includes(text.toLowerCase().replace(/[\s.!~,。]+$/u, '').replace(/\s+/g, ' '));
  // 한 방의 봇이 여럿이면 같은 글이 봇마다 온다: 먼저 받은 봇이 처리한 글인지 서버가 이 지문으로 가린다
  const rawOf = (m) => createHash('sha256').update(String(m.text ?? '').trim()).digest('hex').slice(0, 32);
  const roomy = (m, x) => x?.members?.length > (m.isGroup ? 0 : 1); // "모두"로 부를 비서가 있는 방(1:1은 둘 이상일 때)
  const calls = (path, body = {}) => opts.api({ method: 'POST', path: `/v1/assistant-calls${path}`, body }).catch(() => ({ status: 0 }));
  async function startCall(m, c, send) {
    const r = await inOrder(`${channelKey(m)} call`, async () => {
      let files = []; if (m.files?.length) { try { files = await putFiles(m, null); } catch (e) { if (!e.say) throw e; return { say: e.say }; } }
      return calls('', { kind: c.kind, members: c.members, question: c.text, files, raw: rawOf(m), msg: m.msgId ? String(m.msgId) : randomUUID(), ...(m.forwarded ? { forwarded: true } : {}), ...(m.threadKey ? { thread: String(m.threadKey) } : {}) });
    });
    if (r.say) return safeSend(m, send, r.say);
    if (r.status >= 300 || !r.status) return safeSend(m, send, ERR(r.body?.error));
    lastAnswer.delete(roomKey(m)); return true; // /last는 서버 장부에서 찾는다
  }
  // 열려 있는 일(계속할지 여쭘·비서의 질문·하는 중)에 시킨 사람이 쓴 글. 이 일의 말이 아니면 undefined
  async function openCall(m, text, now, called, send) {
    const { open, asker } = now; const raw = rawOf(m); const plain = !m.files?.length && !m.forwarded; // 전달한 글은 시킨 사람의 말이 아니다
    if (plain && word('messenger.call.stop_words', text)) {
      const r = await calls('/stop', { raw }); return r.status !== 200 ? safeSend(m, send, ERR(r.body?.error)) : r.body.stopped ? safeSend(m, send, t('messenger.call.stopped')) : true;
    }
    if ((m.threadKey == null ? null : String(m.threadKey)) !== (now.thread ?? null)) return undefined; // 다른 주제·스레드의 글은 그곳의 대화 것이다
    if (open === 'asking') {
      if (plain && word('messenger.call.more_words', text)) { const r = await calls('/more', { raw }); return r.status < 300 && r.status ? true : safeSend(m, send, ERR(r.body?.error)); }
      m.leavesAsking = true; // 다른 일을 시키면 여쭙던 것은 닫는다(그 뒤의 "응"은 새 일의 대답)
    }
    if (open !== 'waiting' || text.startsWith('/')) return undefined;
    const list = now.members.map((x) => ({ assistant: x })); let c = calledAssistants(m.text, list); if (!c.found.length && called) c = calledAssistants(text, list); if (c.found.length && c.found[0].assistant.linkId !== asker) return undefined; // 다른 비서를 부른 글. 봇의 이름이 비서의 이름일 수 있어 떼기 전의 글을 본다
    if (!c.found.length && called && !now.members.some((x) => x.linkId === asker && x.mine)) return undefined; // 물은 비서가 없는 봇을 부른 글
    const answer = c.found.length ? c.text : text; if (!answer && !m.files?.length) return undefined; // 파일만 보낸 대답도 물은 비서에게
    let files = []; if (m.files?.length) { try { files = await putFiles(m, null); } catch (e) { if (!e.say) throw e; return safeSend(m, send, e.say); } }
    const r = await calls('/answer', { question: answer, files, raw, ...(m.forwarded ? { forwarded: true } : {}) }); return r.status < 300 && r.status ? true : safeSend(m, send, ERR(r.body?.error));
  }
  // 이 방을 웹의 방 목록에 알린다(방 이름·종류만, 글 내용 없음). 같은 방은 10분에 한 번.
  // 단체방은 주인이 봇이나 비서를 부른 때에만 비서가 더해진다. names: 부르면 더해질 비서의 이름(아직 부르지 않음)
  const roomSeen = new Map();
  async function reportRoom(m, text, called) {
    const k = `${channelKey(m)}|${isOwner(m)}`;
    const tell = async (on) => (await opts.api({ method: 'POST', path: '/v1/assistant-rooms/seen', body: { kind: m.isGroup ? 'group' : 'dm', title: m.title ?? (m.isGroup ? null : m.userName ?? m.name ?? null), owner: isOwner(m), ...(on ? { called: true } : {}) } }).catch(() => null))?.body;
    let seen = roomSeen.get(k);
    if (!seen || Date.now() - seen.at >= (opts.seenMs ?? 10 * 60_000)) {
      seen = { at: Date.now(), names: [] }; roomSeen.set(k, seen); if (roomSeen.size > 1000) roomSeen.delete(roomSeen.keys().next().value);
      const r = await tell(called); if (r?.joined) return { joined: true };
      seen.names = Array.isArray(r?.names) ? r.names : [];
    }
    if (!seen.names.length) return {};
    if (!called && !stripCallName(text, seen.names, `${t('messenger.call_suffixes')}|${t('messenger.assistant.joins')}`).called) return { names: seen.names };
    seen.names = []; return { joined: (await tell(true))?.joined === true };
  }
  // 1:1 방에 비서를 더하면 그 방의 대화가 바로 비서가 되고, 빼면 전에 연결했던 대화로 돌아간다.
  async function followGrant(m, list) {
    const k = roomKey(m); const r = routes[k]; const mine = list.filter((c) => c.assistant?.kind === 'dm');
    const known = r.grants ?? [];
    const fresh = mine.filter((c) => !known.includes(c.assistant.grantId)).at(-1);
    if (fresh) {
      if (!known.length && rooms[k]) r.prev = rooms[k];
      rooms[k] = fresh.conversationId;
    } else if (known.length && !list.some((c) => c.conversationId === rooms[k])) {
      const back = mine[0]?.conversationId ?? r.prev;
      if (back) rooms[k] = back; else delete rooms[k];
    }
    const now = mine.map((c) => c.assistant.grantId);
    if (JSON.stringify(now) !== JSON.stringify(known)) { if (now.length) r.grants = now; else { delete r.grants; delete r.prev; } saveRooms(); }
  }

  async function sessions() {
    const r = await opts.api({ method: 'GET', path: '/v1/conversations' });
    return r.status === 200 ? Object.assign(r.body.conversations, { calls: r.body.calls ?? null }) : null; // calls: 이 방에서 여럿 부르기(F70)
  }
  // F52: 이 방에 더한 비서 가운데 보낸 사람이 볼 수 없는 것들. 읽지 못하면 null
  async function hiddenAssistants(m, visible) {
    const name = String(m.userName ?? m.name ?? '').slice(0, 100).toWellFormed(); // 잘린 이모지가 있어도 글을 놓치지 않게
    const r = visible && await opts.api({ method: 'GET', path: '/v1/assistant-rooms/reserved', ...(name ? { headers: { 'x-ieon-sender-name': encodeURIComponent(name) } } : {}) }).catch(() => null);
    return r?.status === 200 && Array.isArray(r.body?.assistants) ? r.body.assistants.filter((a) => !visible.some((c) => a.conversationIds.includes(c.conversationId))) : null;
  }
  // 볼 수 없는 비서를 부른 글, 그 비서에 묶인 방의 글, 그 비서가 받은 마지막 의뢰를 건드리는 명령은 답 없이 버린다(비서가 있다는 것도 알리지 않는다).
  function notForSender(m, text, called, visible, hidden) {
    const owns = (id) => hidden.some((a) => a.conversationIds.includes(id));
    if (!hidden.length) return false;
    if (owns(roomConv(m))) return true;
    const first = calledAssistants(text, [...visible.filter((c) => c.assistant), ...hidden.map((a) => ({ hidden: true, assistant: a }))]).found[0];
    if (first?.hidden) return true;
    if (/^\//.test(text)) return isLastCommand(text) && owns(lastAnswer.get(roomKey(m))?.conversationId);
    return m.isGroup && !called && !roomConv(m) && !visible.some((c) => c.assistant); // 부르지 않은 단체방 글에는 끼어들지 않는다
  }
  const isCommand = (text, ...names) => new RegExp(`^/(${names.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(\\s|$)`, 'i').test(text);
  const isLastCommand = (text) => isCommand(text, 'last', 'stop', 'giveup', al().stop, al().giveup);
  // 이 방의 마지막 의뢰. PA: 메신저를 다시 켠 뒤에도 비서의 것은 서버 장부에서 찾는다
  async function lastAsked(m) {
    const la = lastAnswer.get(roomKey(m)); if (la) return la;
    const r = await opts.api({ method: 'GET', path: '/v1/assistant-deliveries/last' });
    return r.status === 200 ? { requestId: r.body.requestId, label: r.body.name ?? '', assistant: true } : null;
  }
  const lastSend = new Map(); // 대화방 → 마지막으로 쓴 send(예약 답·늦은 답을 그 방에 보내기 위해)
  // 이번에 받은 메시지의 send가 없으면(메신저를 다시 켬) 저장한 보낼 곳으로 먼저 보낸다 — 메신저가 지원할 때만(카카오는 받은 메시지에만 답할 수 있음)
  const pushTo = (k) => { const file = opts.pushFile?.(); const to = () => routes[roomNow(k)]; /* 보내는 사이에 방 번호가 바뀔 수 있다 */ return Object.assign((x) => opts.push(to(), x), file ? { file: Object.assign((f) => file(to(), f), { max: file.max }) } : {}); };
  const senderFor = (k) => lastSend.get(k) ?? (routes[k] && opts.push && (opts.canPush?.() ?? true) && !k.startsWith('kakao:') ? pushTo(k) : null);
  const byName = (all, name) => all.find((c) => c.newSession?.name === name);
  const nsFail = (r) => errText(t, r.body?.error, { ns: true, fallback: 'messenger.fail.ns' });
  const describe = (c, i) => {
    const engine = c.engine === 'itmaru_a2a' ? t('messenger.engine.assistant') : c.engine === 'claude_channel' ? 'Claude' : c.engine === 'claude_cli' ? 'Claude(CLI)' : c.engine === 'agy_cli' ? 'Antigravity' : c.engine === 'grok_cli' ? 'Grok' : `Codex(${t(c.connectMode === 'shared_server' ? 'messenger.engine.mode.shared_server' : c.connectMode === 'warm' ? 'messenger.engine.mode.warm' : 'messenger.engine.mode.alternate')})` /* 2026-11-25: 빠른 응답(기본)도 이름대로 */;
    const ns = c.newSession ? t('messenger.describe.new_session', { state: STATE(c.newSession.state) }) : '';
    const state = t(!c.deviceOnline ? 'messenger.state.offline' : c.heldBy ? 'messenger.state.held' : c.engineReady === false ? 'messenger.state.engine_off' : c.busy ? 'messenger.state.busy' : 'messenger.state.ready');
    // 어느 PC·작업 모드인지도 보이게(허브는 PC 이름을 알려 줌)
    const where = `${c.host?.name ? t('messenger.describe.pc', { name: c.host.name }) : ''}${c.workMode ? t('messenger.describe.work_mode') : ''}`;
    // WS1-a: 작업 공간 한 줄(폴더 이름만, 전체 경로는 웹에서만)
    const ws = c.workspace ? [c.workspace.personal && t('messenger.ws.personal', { name: c.workspace.personal }), ...(c.workspace.shared ?? []).map((s) => t('messenger.ws.shared', { name: s.name, access: t(s.write ? 'messenger.ws.write' : 'messenger.ws.read') }))].filter(Boolean).join(', ') : '';
    return `${i + 1}. ${c.label} — ${engine} · ${state}${where}${ns}${c.account?.label ? t('messenger.describe.account', { label: accLabel(c.account) }) : ''}${ws ? t('messenger.describe.workspace', { ws }) : ''}`;
  };

  // F52-k: 받은 파일을 이어온 서버에 올린다. 하나라도 안 되면 아무것도 보내지 않고 까닭 한 줄
  async function putFiles(m, conv) {
    const no = (code, names) => { throw Object.assign(new Error(code), { say: `${conv ? `[${conv.label}] ` : ''}${t.has(`messenger.assistant.send.${code}`) ? t(`messenger.assistant.send.${code}`) : ERR(code)}${names && !m.isGroup ? ` (${names})` : ''}` }); }; // 다른 사람이 있는 방에는 파일 이름을 적지 않는다
    if (conv && !conv.takesFiles) no('assistant_no_files'); // conv가 없으면 여럿을 부른 글: 받는지는 비서마다 서버가 본다
    if (m.files.length > UPLOAD.count) no('assistant_files_many');
    if (m.files.reduce((n, f) => n + (f.size ?? 0), 0) > UPLOAD.bytes) no('assistant_files_big');
    const ids = [];
    for (const f of m.files) {
      let bytes; try { bytes = await f.get(); } catch (e) { log({ platform: m.platform, event: 'file_in_failed', error: e.code ?? 'failed' }); no(e.code === 'too_large' ? 'assistant_files_big' : e.code === 'scope' ? (m.platform === 'slack' ? 'slack_scope' : 'get_failed') : 'get_failed', f.name); }
      const r = await opts.api({ method: 'POST', path: conv ? `/v1/conversations/${conv.conversationId}/files` : '/v1/assistant-calls/files', bytes, headers: { 'content-type': f.type, 'x-ieon-file': encodeURIComponent(f.name) } }).catch(() => null);
      if (r?.status !== 201) no(r?.body?.error ?? 'get_failed', f.name);
      ids.push(r.body.fileId);
    }
    return ids;
  }

  // 비서에게 가는 글은 받은 순서대로 접수한다: 앞 글의 파일을 받아 오는 동안 온 글이 먼저 가지 않게
  const lines = new Map();
  async function inOrder(key, fn) {
    const run = (lines.get(key) ?? Promise.resolve()).then(fn); const tail = run.catch(() => {}); lines.set(key, tail);
    try { return await run; } finally { if (lines.get(key) === tail) lines.delete(key); }
  }
  async function submit(m, conv, question, together) {
    let files = [];
    if (m.files?.length && conv.engine === 'itmaru_a2a') { try { files = await putFiles(m, conv); } catch (e) { if (!e.say) throw e; return { say: e.say }; } }
    return opts.api({
      method: 'POST', path: `/v1/conversations/${conv.conversationId}/requests`,
      headers: { 'idempotency-key': idemKey(m) }, body: { question, ...(m.forwarded ? { forwarded: true } : {}), ...(files.length ? { files } : {}), ...(together.length ? { with: together.map((c) => c.conversationId) } : {}) },
    });
  }

  async function ask(m, conv, question, send, together = []) {
    const asst = conv.engine === 'itmaru_a2a';
    if (m.leavesAsking) { m.leavesAsking = false; await calls('/done'); }
    const r = await (asst ? inOrder(`${roomKey(m)} ${conv.conversationId}`, () => submit(m, conv, question, together)) : submit(m, conv, question, together));
    if (r.say) return safeSend(m, send, r.say);
    const requestId = r.body?.requestId;
    // 비서의 끝난 답은 장부를 거쳐 한 번만
    const finish = (text) => (asst ? deliverOnce(requestId, async () => { const ok = await safeSend(m, send, text); return { ok, sent: 0 }; }) : safeSend(m, send, text));
    if (r.status !== 202) return safeSend(m, send, `[${conv.label}] ${ERR(r.body?.error)}`);
    // /stop·/last·/그만두기가 가리키는 것은 지금 하고 있는 일이다. 차례를 기다리는 글은 시작할 때 바뀐다
    const current = () => lastAnswer.set(roomKey(m), { requestId: r.body.requestId, label: conv.label, delivered: null, askedBy: String(m.userId), conversationId: conv.conversationId, assistant: asst });
    let inLine = r.body.waitingTurn === true; if (!inLine) current();
    // 메신저에는 질문과 답만 남긴다(2026-12-24 신산님): 접수·예상 시간·하는 중 같은 참고 글은 보내지 않고, 답이 올 수 없을 때만 한 줄
    let started = Date.now();
    const announced = new Set();
    const told = new Set(); // 실행 결과를 알린 승인(RC1)
    let noticed = false; let offered = false; // F52: 비서가 취소를 거절해 그만 기다릴지 물었나
    // 작업 모드는 승인을 기다리는 동안(최대 15분) 더 오래 기다린다
    const limit = asst ? opts.assistantWaitMs ?? 2 * 3600_000 : conv.workMode ? Math.max(waitMs, 20 * 60_000) : waitMs;
    let held = true; // 서버가 바뀔 때까지 붙들어 주면 여기서 따로 쉬지 않는다(끝나는 순간 바로 전달)
    while (Date.now() - started < limit) {
      const gap = asst && Date.now() - started > waitMs ? Math.max(pollMs, opts.slowPollMs ?? 10_000) : pollMs; // 오래 걸리는 비서 일은 천천히 묻는다
      if (!held) await new Promise((ok) => setTimeout(ok, gap));
      const s = (await opts.api({ method: 'GET', path: `/v1/requests/${r.body.requestId}`, headers: { prefer: `wait=${gap / 1000}` } })).body;
      held = s?.waited === true;
      if (inLine && ['dispatching', 'running', 'completed'].includes(s?.status)) { inLine = false; started = Date.now(); current(); }
      // W2: 처리 중 승인 요청이 오면 이 대화방에 알리고 /허용 n · /거부 n 으로 받는다(이번 한 번만, 주인만)
      // RC1: 허용한 뒤의 실제 실행 결과(완료·실패·결과 불명)도 같은 대화방에 한 번 알린다. 차례가 끝난 직후에도 한 번 더 본다.
      if ((conv.workMode || asst) && (['running', 'dispatching'].includes(s.status) || announced.size > told.size)) {
        const cards = (await opts.api({ method: 'GET', path: `/v1/conversations/${conv.conversationId}/cards` }).catch(() => null))?.body?.cards ?? [];
        for (const k of cards.filter((x) => x.kind === 'approval' && !announced.has(x.approvalId))) {
          announced.add(k.approvalId);
          const what = KIND(k.approvalKind);
          let n = k.n;
          if (!Number.isInteger(n)) { const list = roomApprovals.get(roomKey(m)) ?? []; n = (list.at(-1)?.n ?? 0) + 1; list.push({ n, approvalId: k.approvalId }); roomApprovals.set(roomKey(m), list.slice(-20)); }
          await safeSend(m, send, t('messenger.approval.request', { label: conv.label, n, what, summary: k.summary, cwd: k.cwd ? t('messenger.approval.cwd', { cwd: k.cwd }) : '', allow: al().allow, deny: al().deny }));
        }
        // RC5: 사람에게 넘긴 일 — AI에게는 하지 말라고 전했고, 직접 처리했으면 /처리 n, 안 할 거면 /중단 n
        for (const k of cards.filter((x) => x.kind === 'handoff' && !announced.has(x.approvalId))) {
          announced.add(k.approvalId); told.add(k.approvalId);
          const what = KIND(k.approvalKind, 'other_handoff');
          await safeSend(m, send, t('messenger.approval.handoff', { label: conv.label, n: k.n, what, summary: k.summary, cwd: k.cwd ? t('messenger.approval.cwd', { cwd: k.cwd }) : '', done: al().done, drop: al().drop }));
        }
        for (const k of cards.filter((x) => x.kind === 'approval_result' && x.requestId === r.body.requestId && EXEC.has(x.state) && !told.has(x.approvalId))) {
          told.add(k.approvalId);
          await safeSend(m, send, t('messenger.approval.result', { label: conv.label, n: k.n, word: t(`messenger.exec.${k.state}`), exit: k.state === 'failed' && Number.isInteger(k.exitCode) ? t('messenger.exec.exit_code', { code: k.exitCode }) : '' }));
        }
      }
      if (s.waiting === 'approval' && !noticed && (opts.canPush?.() ?? true) && m.platform !== 'kakao') noticed = await noticeOnce(requestId, s.waitingNames ?? [conv.label], send); // 카카오는 받은 글에만 답할 수 있어 /last에서
      if (s.stopRequested && s.canStopWaiting && ['running', 'dispatching'].includes(s.status) && !offered) { offered = true; await safeSend(m, send, t('messenger.stop.offer', { label: conv.label, giveup: al().giveup })); }
      if (s.status === 'abandoned') return s.errorCode === 'assistant_wait_expired' ? finish(t('messenger.assistant.expired', { label: conv.label })) : asst && s.errorCode === 'assistant_outcome_unknown' ? finish(t('messenger.assistant.lost', { label: conv.label })) : null; // 사람이 그만둔 것은 그 명령에 이미 답했다
      if (s.status === 'completed' && asst) {
        const ok = await deliverOnce(requestId, () => sendParts(m.platform, send, s.answer ?? t('messenger.no_answer_kept')));
        { const la = lastAnswer.get(roomKey(m)); if (la?.requestId === requestId) lastAnswer.set(roomKey(m), { ...la, delivered: ok }); } // 그사이 다른 일을 시켰으면 그것이 마지막이다
        if (ok) await sendFiles(send, requestId);
        return ok;
      }
      if (s.status === 'completed') return deliver(m, send, conv, r.body.requestId, s.answer);
      // A1: 한도는 어느 계정인지와 고를 수 있는 길을 함께(실행 안 됨이 확실 — 잠그지 않음, 자동으로 다시 보내지 않음).
      if (s.status === 'failed' && s.errorCode === 'usage_limit') {
        return safeSend(m, send, t('messenger.ask.usage_limit', { label: conv.label, err: ERR('usage_limit'), account: conv.account?.label ? accLabel(conv.account) : t('messenger.unknown') }));
      }
      if (s.status === 'failed') return finish(failText(conv.label, s.errorCode, s.reason));
      if (s.status === 'unknown' && asst) return safeSend(m, send, t(s.errorCode === 'itmaru_unreachable' || s.errorCode === 'server_restarted' ? 'messenger.assistant.checking' : 'messenger.assistant.unknown', { label: conv.label, giveup: al().giveup }));
      if (s.status === 'unknown') {
        return safeSend(m, send, t('messenger.ask.unknown', { label: conv.label, joined: s.errorCode === 'turn_joined_by_other_input' ? t('messenger.ask.unknown_joined') : '' }));
      }
      if (s.status === 'approval_required') return safeSend(m, send, t('messenger.ask.approval_required', { label: conv.label }));
      // RC2: 사람이 이 질문만 멈춤(엔진 차례가 끝난 것까지 확인됨)
      if (s.status === 'cancelled') return finish(t('messenger.ask.cancelled', { label: conv.label }));
      if (asst && !s.status) return; // 그사이 방에서 뺐거나 연결을 해제함 — 답을 보내지 않는다
    }
    if (asst && (opts.canPush?.() ?? false)) return; // 끝나면 그 답을 이 방에 보낸다(deliverAssistants)
    return safeSend(m, send, t('messenger.ask.timeout', { label: conv.label }));
  }

  // 그 대화방에서 다른 우리 봇이 세션에 연결돼 있는지(키 "<메신저>:<봇>:<대화방>[:<주제>]"의 대화방 부분이 같은 것).
  const otherBotConnected = (m) => {
    const [platform, bot, ...rest] = roomKey(m).split(':');
    const suffix = rest.join(':');
    return Object.keys(rooms).some((k) => { const [p, b, ...r] = k.split(':'); return p === platform && b !== bot && r.join(':') === suffix; });
  };
  const info = () => opts.botInfo?.() ?? {};

  // 방 번호가 바뀌면 그 방의 연결·비서·허락·보낼 곳을 그대로 옮긴다. 서버에 닿지 않으면 적어 두고 그 방의 다음 글이나 늦은 답을 볼 때 다시 한다
  const running = new Map();
  function moveRoom({ platform, from, to }) {
    const a = channelKey({ platform, chatId: from }); const b = channelKey({ platform, chatId: to });
    if (a === b) return Promise.resolve(true);
    if (moves[b] !== a) { moves[b] = a; saveRooms(); }
    return runMove(b);
  }
  function runMove(to) { if (!running.has(to)) running.set(to, tryMove(to, moves[to]).finally(() => running.delete(to))); return running.get(to); }
  async function tryMove(to, from) {
    const platform = to.split(':')[0]; const chatId = to.split(':').slice(2).join(':');
    const r = await rawApi({ method: 'POST', path: '/v1/assistant-rooms/moved', body: { from }, headers: { 'x-ieon-room': encodeURIComponent(to) } }).catch(() => null);
    const refused = [400, 403, 404].includes(r?.status);
    if (r?.status !== 200 && !refused) { log({ platform, event: 'room_move_failed', status: r?.status ?? 0 }); return false; }
    delete moves[to];
    if (refused) { saveRooms(); log({ platform, event: 'room_move_refused' }); return true; } // 옮길 수 없는 방. 다시 해도 같으므로 그만둔다
    const next = (k) => (k === from || k.startsWith(`${from}:`) ? to + k.slice(from.length) : null);
    for (const o of [rooms, routes]) for (const k of Object.keys(o)) { const n = next(k); if (!n) continue; o[n] ??= o === routes ? { ...o[k], chatId } : o[k]; delete o[k]; }
    for (const o of [lastAnswer, lastSend, roomApprovals]) for (const k of [...o.keys()]) { const n = next(k); if (!n) continue; if (!o.has(n)) o.set(n, o.get(k)); o.delete(k); }
    movedRooms.set(from, to); roomSeen.clear(); saveRooms();
    log({ platform, event: 'room_moved' }); return true;
  }

  // m: { platform, botId?, userId, chatId, threadKey?, text, isGroup?, called?, forOther? }, send(text) → Promise
  function handle(m, send) { return m?.userId !== undefined && m?.userId !== null ? senderCtx.run({ sender: String(m.userId), room: channelKey(m) }, () => handleIn(m, send)) : handleIn(m, send); }
  async function handleIn(m, send) {
    if (m.forOther) return; // /명령@다른 봇
    if (seenBefore(m)) return log({ platform: m.platform, event: 'duplicate' }); // 같은 원본 메시지가 다시 옴
    if (moves[channelKey(m)] && !await runMove(channelKey(m))) return; // 옮기기 전에는 새 방으로 다루지 않는다: 비서가 새 대화로 저절로 더해지거나 사람이 뺀 기록을 놓치지 않게
    const bot = info();
    // 부르는 이름이 없으면 봇 ID로 부를 수 있다.
    const call = stripCallName(m.text, bot.callNames?.length ? bot.callNames : [m.botId ?? opts.botId ?? DEFAULT_BOT], t('messenger.call_suffixes'));
    let text = (call.called ? call.text : String(m.text ?? '')).trim();
    // 슬랙은 /명령을 앱이 가로채므로 !명령을 쓴다. 부르는 이름을 뗀 뒤에도 같은 뜻으로 바꾼다.
    if (m.platform === 'slack') text = text.replace(/^!(\w+)/, '/$1');
    if (!text && !m.files?.length) return;
    // 같은 메신저의 다른 우리 봇을 멘션했거나 그 봇 스레드에 답장했고 이 봇은 안 불렸으면 그 봇 것이다(슬랙).
    const others = new Set(bot.otherBotUserIds ?? []);
    if (m.isGroup && !m.called && !call.called
      && ((m.mentionIds ?? []).some((id) => others.has(id)) || (m.parentUserId && others.has(m.parentUserId)))) return;
    // 같은 메신저의 다른 우리 봇 부르는 이름으로 시작하면 그 봇 것이다(이 봇 이름이 아닐 때).
    if (m.isGroup && !m.called && !call.called && stripCallName(m.text, bot.otherCallNames ?? [], t('messenger.call_suffixes')).called) return;
    // 그룹·채널에서는 부른 봇만 답한다. 부르지 않았어도 그 방에 연결된 우리 봇이 이 봇뿐(또는 아무도 없음)이면 받는다.
    // PA: 이 방에 더한 비서의 이름으로 불렀으면 이 봇이 받는다(허용된 사람일 때만 목록을 읽음).
    let loaded; const visible = async () => (loaded === undefined ? (loaded = await sessions()) : loaded); const load = async () => (await visible()) ?? [];
    const talks = allowed(m) && opts.push && (opts.canPush?.() ?? true) && m.platform !== 'kakao' ? (await visible())?.calls ?? null : null;
    if (m.isGroup && talks?.heard?.includes(rawOf(m))) return; // 같은 방의 다른 봇이 이미 처리한 글
    const many = roomy(m, talks) ? roomCall(m.text, call.called ? text : null, talks.members) : null;
    const aside = m.isGroup && !m.called && !call.called && otherBotConnected(m) && !many
      && !(allowed(m) && calledAssistants(text, (await load()).filter((c) => c.assistant)).found.length);
    if (aside && !talks?.open) return; // 열려 있는 일이 있으면 그 일의 말(그만·응·대답)인지만 본다
    if (!aside && /^\/whoami\b/.test(text)) {
      return send(t('messenger.whoami', { platform: m.platform, botId: m.botId ?? opts.botId ?? DEFAULT_BOT, name: bot.name ? t('messenger.whoami.name', { name: bot.name }) : '',
        role: bot.role ? t('messenger.whoami.role', { role: bot.role.name }) : '', callNames: bot.callNames?.length ? t('messenger.whoami.call_names', { names: bot.callNames.join(', ') }) : '',
        userId: m.userId, room: roomKey(m), allowed: t(allowed(m) ? 'messenger.whoami.allowed' : 'messenger.whoami.not_allowed') }));
    }
    if (!allowed(m)) return; // 허용되지 않은 발신자에게는 아무것도 하지 않는다.
    // F52: 방 알림·자동 연결·명령보다 먼저. 단체방에서 확인하지 못하면 답하지 않는다(1:1은 아래의 안내대로).
    const hidden = await hiddenAssistants(m, await visible());
    if (hidden ? notForSender(m, text, m.called || call.called, await load(), hidden) : m.isGroup) return;
    lastSend.set(roomKey(m), send);
    { const k = roomKey(m); const addr = { chatId: channelKey(m).split(':').slice(2).join(':'), ...(m.threadKey ? { threadKey: String(m.threadKey) } : {}), ...(routes[k]?.grants ? { grants: routes[k].grants } : {}), ...(routes[k]?.prev ? { prev: routes[k].prev } : {}) };
      if (JSON.stringify(routes[k]) !== JSON.stringify(addr)) { routes[k] = addr; saveRooms(); } }
    if (aside && !isCommand(text, 'stop', al().stop)) { if (!text.startsWith('/')) await openCall(m, text, talks, false, send); return; }
    const bound = m.isGroup && (Boolean(roomConv(m)) || text.startsWith('/')); // 이미 다른 대화와 쓰는 단체방의 글과 명령으로는 비서를 저절로 더하지 않는다
    const room = await reportRoom(m, bound ? '' : text, !bound && m.isGroup && Boolean(m.called || call.called));
    if (room.joined) loaded = undefined; // 이 방에 비서가 저절로 더해졌으면 목록을 다시 읽는다
    else if (room.names && !bound) return; // 비서의 봇: 부르지 않은 단체방 글에는 답하지 않는다
    const all = await load();
    // 보관된 새 세션은 목록·번호에서 빼고 /archived로 따로 본다.
    const list = all.filter((c) => c.newSession?.state !== 'archived');
    const here = list.filter((c) => c.assistant); // 이 방에 더한 비서
    if (!m.isGroup) await followGrant(m, list);
    let current = list.find((c) => c.conversationId === roomConv(m));
    // 역할의 기본 세션: 연결이 없는 대화방이면 /use 없이 그 세션에 연결한다(이 봇이 볼 수 있는 세션일 때만).
    if (!current && !here.length && bot.role?.defaultSession && !/^\/(help|start|sessions|use|new)\b/.test(text)) {
      const d = list.find((c) => c.conversationId === bot.role.defaultSession);
      if (d) {
        rooms[roomKey(m)] = d.conversationId;
        saveRooms();
        current = d;
      }
    }

    // 비서 방에서 [시작]은 질문이 아니므로 아무 글도 보내지 않는다(명령 목록은 /help)
    if (/^\/start\b/.test(text) && !m.isGroup && current?.assistant) return undefined;
    if (/^\/(help|start)\b/.test(text)) {
      const head = bot.name ? `${bot.name}${bot.role ? ` · ${bot.role.name}${bot.role.description ? ` — ${bot.role.description}` : ''}` : ''}${bot.callNames?.length ? t('messenger.help.call', { name: bot.callNames[0] }) : ''}\n\n` : '';
      return send(head + t('messenger.help.body', al()));
    }
    const create = text.match(/^\/new\s+(codex|claude|antigravity)\s+(\S+)(?:\s+(\S+))?\s*$/);
    if (create) {
      const r = await opts.api({ method: 'POST', path: '/v1/sessions', body: { engine: create[1], name: create[2], ...(create[3] ? { profile: create[3] } : {}) } });
      if (r.status !== 201) return send(t('messenger.new.failed', { err: nsFail(r), allowed: r.body?.allowed ? t('messenger.new.allowed', { list: r.body.allowed.join(', ') }) : '' }));
      rooms[roomKey(m)] = r.body.conversationId;
      saveRooms();
      return send(t('messenger.new.created', { engine: create[1] === 'codex' ? 'Codex' : 'Claude', name: r.body.name, profile: r.body.profile }));
    }
    if (/^\/new\b/.test(text)) return send(t('messenger.new.usage'));
    if (/^\/limits\b/.test(text)) {
      const r = await opts.api({ method: 'GET', path: '/v1/sessions/limits' });
      if (r.status !== 200) return send(nsFail(r));
      const l = r.body;
      return send(t('messenger.limits', { sessions: l.sessions, maxSessions: l.maxSessions, codex: l.perEngine.codex, maxCodex: l.maxPerEngine.codex, claude: l.perEngine.claude, maxClaude: l.maxPerEngine.claude, agy: l.perEngine.antigravity ?? 0, maxAgy: l.maxPerEngine.antigravity ?? 0, maxActive: l.maxActive }));
    }
    if (/^\/archived\b/.test(text)) {
      const arch = all.filter((c) => c.newSession?.state === 'archived');
      return send(arch.length ? t('messenger.archived.list', { list: arch.map((c) => `- ${c.newSession.name}`).join('\n') }) : t('messenger.archived.none'));
    }
    const act = text.match(/^\/(sleep|restore)\s+(\S+)\s*$/);
    if (act) {
      const c = byName(all, act[2]);
      if (!c) return send(t('messenger.ns.not_found', { name: act[2] }));
      const r = await opts.api({ method: 'POST', path: `/v1/sessions/${c.conversationId}/${act[1]}` });
      return send(r.status === 200 ? t(act[1] === 'sleep' ? 'messenger.ns.slept' : 'messenger.ns.restored', { name: act[2] }) : nsFail(r));
    }
    const close = text.match(new RegExp(`^/close\\s+(\\S+)(\\s+(?:${[al().confirm, 'confirm'].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))?\\s*$`, 'i'));
    if (close) {
      const c = byName(all, close[1]);
      if (!c) return send(t('messenger.ns.not_found', { name: close[1] }));
      if (!close[2]) return send(t('messenger.close.confirm', { name: close[1], confirm: al().confirm }));
      const r = await opts.api({ method: 'DELETE', path: `/v1/sessions/${c.conversationId}`, body: { confirm: close[1] } });
      if (r.status !== 200) return send(nsFail(r));
      for (const [k, v] of Object.entries(rooms)) if (v === c.conversationId) delete rooms[k];
      saveRooms();
      return send(t('messenger.close.done', { name: close[1], ws: r.body.workspaceRemoved ? t('messenger.close.ws_removed') : '' }));
    }
    // W2: 승인 답(/허용 n, /거부 n — 영문 /allow n, /deny n). 주인만, 이 대화방에 알린 번호만.
    // RC5: /처리 n · /중단 n(영문 /done n · /drop n) — 사람에게 넘긴 일의 처리 기록
    const ALIAS = { allow: [al().allow, 'allow'], deny: [al().deny, 'deny'], done: [al().done, 'done'], drop: [al().drop, 'drop'] };
    const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const dec = text.match(new RegExp(`^/(${Object.values(ALIAS).flat().map(reEsc).join('|')})\\s+(\\d+)\\s*$`, 'i'));
    if (dec) {
      // 비서의 승인은 비서 주인도(그 비서의 것만). 그 밖의 대화는 전처럼 공통 허용 사용자만
      const full = isOwner(m); const mineOnly = (id) => full || here.some((c) => c.conversationId === id);
      if (!full && !(here.length && opts.isAssistantOwner?.(m))) return send(t('messenger.decide.owner_only'));
      // RC1: 이 대화방에 연결된 대화의 승인 번호로 찾는다(서버가 매긴 번호 — 메신저를 다시 켜도 같다)
      // PA: 비서가 여럿인 방에서는 답을 기다리는 것 → 마지막에 물어본 대화 → 연결된 대화 순서
      const ids = [...new Set([lastAnswer.get(roomKey(m))?.conversationId, roomConv(m), ...here.map((c) => c.conversationId)])].filter((id) => id && mineOnly(id) && list.some((c) => c.conversationId === id));
      const hits = [];
      for (const id of ids.length ? ids : [roomConv(m)].filter((x) => x && mineOnly(x))) hits.push(...((await opts.api({ method: 'GET', path: `/v1/conversations/${id}/approvals` })).body?.approvals ?? []).filter((x) => x.n === Number(dec[2])));
      const found = hits.find((x) => x.status === 'pending') ?? hits[0] ?? null;
      const item = found ? { n: found.n, approvalId: found.approvalId } : !full ? null : (roomApprovals.get(roomKey(m)) ?? []).find((x) => x.n === Number(dec[2])) ?? null;
      if (!item) return send(t('messenger.decide.not_found', { n: dec[2] }));
      const decision = Object.keys(ALIAS).find((k) => ALIAS[k].some((w) => w.toLowerCase() === dec[1].toLowerCase())) ?? 'drop';
      const r = await opts.api({ method: 'POST', path: `/v1/approvals/${item.approvalId}`, body: { decision } });
      if (r.status === 200) return send(t('messenger.decide.ok', { what: t(['done', 'drop'].includes(decision) ? 'messenger.decide.what.handoff' : 'messenger.decide.what.approval'), n: item.n, result: t(`messenger.decide.result.${decision}`) }));
      return send(r.body?.error === 'approval_closed' ? t('messenger.decide.closed', { n: item.n, status: t.has(`messenger.decide.status.${r.body.status}`) ? t(`messenger.decide.status.${r.body.status}`, al()) : r.body.status }) : t('messenger.decide.failed', { error: r.body?.error }));
    }
    // RC2: 이 대화방의 마지막 질문만 멈추기(/stop · /중지). 물어본 사람이나 주인만. 다른 대화방·다른 질문은 그대로.
    if (isCommand(text, 'stop', al().stop)) {
      const open = (await visible())?.calls?.open; // 여럿에게 시킨 일(F70)은 한꺼번에 멈춘다
      if (talks && open) {
        const r = await calls('/stop', { raw: rawOf(m) }); if (r.status !== 200) return send(ERR(r.body?.error));
        if (r.body.same || (aside && !r.body.stopped)) return undefined; // 다른 봇이 이미 멈추고 알렸다
        const last = aside ? null : here.length ? await lastAsked(m) : lastAnswer.get(roomKey(m));
        const s = last && !r.body.requests.includes(last.requestId) ? (await opts.api({ method: 'GET', path: `/v1/requests/${last.requestId}` }).catch(() => null))?.body?.status : null;
        if (!['queued', 'dispatching', 'running'].includes(s)) return send(t('messenger.call.stopped')); // 그 뒤에 따로 시킨 일이 있으면 아래에서 그것도
      } else if (aside) return undefined;
      const la = here.length ? await lastAsked(m) : lastAnswer.get(roomKey(m));
      if (!la) return send(t('messenger.stop.none'));
      if (!la.assistant && la.askedBy !== String(m.userId) && !isOwner(m)) return send(t('messenger.stop.not_allowed')); // 비서의 일은 서버가 가린다
      const r = await opts.api({ method: 'POST', path: `/v1/requests/${la.requestId}/stop` });
      if (la.assistant && r.status === 404) return send(t('messenger.stop.not_allowed'));
      if (r.body?.dropped) {
        await send(t('messenger.stop.line', { label: la.label, n: r.body.dropped }));
        if (r.body.error === 'not_running') return; // 하던 일은 이미 끝나 있었다
      }
      if (r.status === 200) return send(t('messenger.stop.cancelled', { label: la.label }));
      if (r.status === 202) return send(t('messenger.stop.stopping', { label: la.label }));
      if (r.body?.error === 'stop_waiting_offered') return send(t('messenger.stop.offer', { label: la.label, giveup: al().giveup }));
      if (r.body?.error === 'stop_unsupported') return send(t('messenger.stop.unsupported', { label: la.label }));
      const word = t.has(`messenger.stop.status.${r.body?.status}`) ? t(`messenger.stop.status.${r.body?.status}`) : null;
      return send(t('messenger.stop.failed', { label: la.label, word: word ?? r.body?.error ?? t('messenger.unknown') }));
    }
    // F52: 멈출 수 없는 비서의 답을 그만 기다리기(/giveup · /그만두기). 이 방의 마지막 의뢰만
    if (isCommand(text, 'giveup', al().giveup)) {
      const la = await lastAsked(m);
      if (!la?.assistant) return send(t('messenger.giveup.none'));
      const r = await opts.api({ method: 'POST', path: `/v1/requests/${la.requestId}/stop-waiting` });
      if (r.status === 200) return send(t('messenger.giveup.done', { label: la.label }));
      if (r.status === 404) return send(t('messenger.giveup.none'));
      const s = r.body?.status;
      if (['queued', 'dispatching', 'running'].includes(s)) return send(t('messenger.giveup.stop_first', { label: la.label, stop: al().stop }));
      return send(t('messenger.giveup.failed', { label: la.label, word: t.has(`messenger.stop.status.${s}`) ? t(`messenger.stop.status.${s}`) : r.body?.error ?? t('messenger.unknown') }));
    }
    // 마지막 답 다시 받기 — 요청을 다시 읽어 전달만(엔진을 다시 돌리지 않음)
    if (/^\/last\b/.test(text)) {
      const la = here.length ? await lastAsked(m) : lastAnswer.get(roomKey(m));
      if (!la) return send(t('messenger.last.none'));
      const got = await opts.api({ method: 'GET', path: `/v1/requests/${la.requestId}` }); const s = got.body ?? {};
      if (la.assistant && got.status === 404) return send(t('messenger.last.none')); // F52: 이 방에서 남이 부른 비서의 답
      if (s.status === 'completed' && la.assistant) {
        const held = (await mark(la.requestId, 'sending')).status === 200; // 아직 안 보낸 답이면 장부도 끝낸다(늦은 답이 또 오지 않게)
        const ok = await deliver(m, send, { label: la.label }, la.requestId, s.answer);
        if (held) await mark(la.requestId, ok ? 'delivered' : 'failed');
        if (ok) await sendFiles(send, la.requestId);
        return ok;
      }
      if (s.status === 'completed') return deliver(m, send, { label: la.label }, la.requestId, s.answer);
      if (s.waiting === 'approval') return send(t('messenger.assistant.approval', { label: (s.waitingNames ?? [la.label]).join(', ') }));
      if (s.status === 'failed' && s.reason) return send(failText(la.label, s.errorCode, s.reason));
      const word = t.has(`messenger.req.status.${s.status}`) ? t(`messenger.req.status.${s.status}`) : null;
      return send(t('messenger.last.pending', { label: la.label, word: word ?? s.status ?? t('messenger.unknown') }));
    }
    if (/^\/sessions\b/.test(text)) return send(list.length ? list.map(describe).join('\n') : t('messenger.sessions.none'));
    const use = text.match(/^\/use\s+(\d+)\s*$/);
    if (use) {
      const c = list[Number(use[1]) - 1];
      if (!c) return send(t('messenger.use.not_found'));
      rooms[roomKey(m)] = c.conversationId;
      saveRooms();
      return send(t('messenger.use.done', { label: c.label }));
    }
    // F70: 여럿 부르기와 서로 주고받기(잇마루와 직접 이은 계정만)
    const now = (await visible())?.calls ?? talks; /* 이 방에 비서가 방금 더해졌으면 그것까지 */
    if (talks && now?.members && !text.startsWith('/')) {
      const c = many ?? (roomy(m, now) ? roomCall(m.text, call.called ? text : null, now.members) : null);
      if (c?.text || (c && m.files?.length)) return startCall(m, c, send);
      if (c) return c.names && send(t('messenger.assistant.called', { name: c.names.join(', ') }));
      const done = now.open && await openCall(m, text, now, Boolean(m.called || call.called), send); if (done !== undefined && done !== null) return done;
    }
    // PA: 비서 부르기. 1:1은 비서 앱처럼 글을 그대로 보내고(이름을 떼지 않음), 다른 비서나 여럿을 부를 때만 이름을 본다.
    if (here.length && !text.startsWith('/')) {
      let c = calledAssistants(text, here);
      if (!c.found.length && call.called && talks?.members) { const x = calledAssistants(m.text, here); if (x.found.length) c = x; } // 봇의 이름이 비서의 이름이기도 하다
      if (c.found.length && (m.isGroup || c.found.length > 1 || c.found[0] !== current)) {
        if (!c.text && !m.files?.length) return send(t('messenger.assistant.called', { name: c.found[0].assistant.name }));
        return ask(m, c.found[0], c.text, send, c.found.slice(1));
      }
      if (m.isGroup && !current) {
        if (!m.called && !call.called) return; // 부르지 않은 단체방 글에는 답하지 않는다
        if (here.length === 1) return ask(m, here[0], text, send);
        return send(t('messenger.assistant.which', { names: here.map((x) => x.assistant.callNames[0]).join(', ') }));
      }
    }
    if (m.fileOnly && !current?.assistant) return m.isGroup && !m.called && !call.called ? undefined : send(t('messenger.assistant.send.not_here')); // 파일은 비서에게만 보낼 수 있다
    // 비서 이름으로 만든 봇(dots 등)에는 작업 대화를 고르라고 하지 않는다
    if (!current) return send(t(t.has(`assistants.alias.${botOf(m)}`) ? 'messenger.no_assistant' : 'messenger.no_session'));
    if (/^\/status\b/.test(text)) {
      const la = lastAnswer.get(roomKey(m));
      // RC4: 이 대화를 막고 있는 확인 필요 질문이 있으면 그때 보낸 세션과 지금 세션이 같은지 한 줄
      let rs = '';
      if (current.heldBy?.requestId) {
        const r = (await opts.api({ method: 'GET', path: `/v1/tasks/${current.heldBy.requestId}` }).catch(() => null))?.body?.resume;
        if (r?.known) rs = t(r.sameSession ? 'messenger.status.same_session' : 'messenger.status.other_session');
      }
      return send(describe(current, list.indexOf(current)) + (la?.delivered === false ? t('messenger.status.deliver_failed') : '') + rs);
    }
    const review = text.match(/^\/review\s+(done|not)\s*$/);
    if (review) {
      if (!current.heldBy) return send(t('messenger.review.none', { label: current.label }));
      const r = await opts.api({ method: 'POST', path: `/v1/requests/${current.heldBy.requestId}/review`, body: { executed: review[1] === 'done' } });
      return send(r.status === 200
        ? t(review[1] === 'done' ? 'messenger.review.done' : 'messenger.review.not', { label: current.label })
        : t('messenger.review.failed', { label: current.label, error: r.body?.error }));
    }
    if (text.startsWith('/')) return send(t('messenger.unknown_command'));
    return ask(m, current, text, send);
  }

  // W3: 끝난 예약 질문의 답을 그 대화에 연결된 방에 올린다(그 방에서 받은 적이 있어 보낼 길이 있을 때만). 자동으로 다시 실행하지 않음.
  let schedAfter = new Date().toISOString();
  async function deliverScheduled() {
    const r = await opts.api({ method: 'GET', path: `/v1/schedules/notices?after=${encodeURIComponent(schedAfter)}` }).catch(() => null);
    if (r?.status !== 200) return 0;
    let sent = 0;
    for (const n of r.body.notices) {
      if (!(n.at > schedAfter)) continue; // 이미 올린 것(서버도 after로 거르지만 한 번 더)
      schedAfter = n.at;
      const when = n.whenKey === 'server.sched.once' && n.whenAt ? t(n.whenKey, { at: new Date(n.whenAt).toLocaleString(t('common.intl_locale'), { timeZone: n.whenTz || undefined }) }) : n.whenKey ? t(n.whenKey, n.whenVars) : n.when;
      const head = t('messenger.sched.head', { label: n.label, when });
      const text = n.status === 'completed' ? t('messenger.sched.completed', { head, answer: n.answer ?? t('messenger.no_answer_kept') })
        : ['unknown', 'cancelled', 'abandoned', 'approval_required'].includes(n.status) ? t(`messenger.sched.${n.status}`, { head })
        : t('messenger.sched.failed', { head, err: ERR(n.errorCode, 'messenger.fail.run') });
      const done = new Set(); // 보내다 번호가 바뀐 방이 목록에 새 번호로 또 있어도 한 번만
      for (const [k, v] of Object.entries(rooms)) {
        const send = v === n.conversationId && !done.has(roomNow(k)) && senderFor(roomNow(k));
        if (!send) continue;
        for (const part of splitText(text, MAX_CHUNK[k.split(':')[0]] ?? 1900)) await send(part).catch(() => {});
        done.add(roomNow(k));
        sent += 1;
      }
    }
    return sent;
  }

  // PA: 기다리던 메신저가 없는 동안(다시 켬·오래 걸림·잇마루 끊김) 끝난 비서의 답을 그 방에 보낸다. 받은 글에만 답할 수 있는 메신저(카카오)는 /last로.
  async function deliverAssistants() {
    const mine = `${opts.platform ?? 'telegram'}:${opts.botId ?? DEFAULT_BOT}:`; for (const to of Object.keys(moves)) if (to.startsWith(mine)) await runMove(to);
    if (!opts.push || !(opts.canPush?.() ?? true)) return 0;
    const r = await opts.api({ method: 'GET', path: `/v1/assistant-deliveries?lease=${opts.leaseMs ?? 60_000}` }).catch(() => null);
    if (r?.status !== 200) return 0;
    let n = 0;
    const routeOf = (d) => {
      const at = roomNow(d.roomKey);
      if (d.thread !== undefined) { // 여럿을 부른 일: 시킨 그 자리(스레드·주제)로. 그 글을 다른 봇이 받았으면 이 봇에는 아직 길이 없다
        const k = d.thread ? `${at}:${d.thread}` : at; if (!routes[k]) { routes[k] = { chatId: at.split(':').slice(2).join(':'), ...(d.thread ? { threadKey: d.thread } : {}) }; saveRooms(); } return k;
      }
      return routes[at] ? at : Object.keys(routes).find((x) => x.startsWith(`${at}:`));
    };
    for (const d of r.body.notices ?? []) { const k = routeOf(d); const send = k && senderFor(k); if (send) await noticeOnce(d.requestId, d.names, send); }
    for (const d of r.body.deliveries) {
      const k = routeOf(d);
      const send = k && senderFor(k);
      if (!send) continue;
      const label = d.name ?? '';
      const text = d.status === 'completed' ? t('messenger.assistant.late', { label, answer: d.answer ?? t('messenger.no_answer_kept') }) + (d.asking ? `\n\n${t('messenger.call.more', { n: d.asking })}` : '')
        : d.status === 'abandoned' ? t(`messenger.assistant.${d.errorCode === 'assistant_outcome_unknown' ? 'lost' : 'expired'}`, { label }) : d.status === 'cancelled' ? t('messenger.ask.cancelled', { label }) : failText(label, d.errorCode, d.reason);
      if (await deliverOnce(d.requestId, () => sendParts(k.split(':')[0], send, text))) { n += 1; if (d.status === 'completed') await sendFiles(send, d.requestId); }
    }
    for (const d of r.body.notes ?? []) { // 여럿을 부른 일에서 답이 올 수 없게 된 비서마다 한 줄
      const k = routeOf(d); const send = k && senderFor(k); const say = (state) => opts.api({ method: 'POST', path: `/v1/assistant-calls/notes/${d.noteId}`, body: { state } }).catch(() => ({ status: 0 }));
      if (!send || (await say('sending')).status !== 200) continue;
      await say((await sendParts(k.split(':')[0], send, t.has(`messenger.call.note.${d.code}`) ? t(`messenger.call.note.${d.code}`, { label: d.name }) : `[${d.name}] ${ERR(d.code)}`)).ok ? 'sent' : 'failed');
    }
    for (const d of r.body.files ?? []) { const k = routeOf(d); const send = k && senderFor(k); if (send) await sendFiles(send, d.requestId); } // 답은 갔는데 남은 파일
    return n;
  }

  return { handle, moveRoom, forgetSeen: () => roomSeen.clear(), roomKey, deliverScheduled, deliverAssistants, allowed };
}

// 이어온 서버 API 호출기. 토큰은 파일에서 읽고 출력하지 않는다.
// botHeader("<메신저>:<봇ID>")를 주면 요청마다 x-ieon-bot을 붙여 서버가 그 봇으로 처리하게 한다(여러 봇 M1).
export function serverApi(baseUrl, tokenFile, botHeader) {
  const token = readFileSync(tokenFile, 'utf8').trim();
  return async ({ method, path, body, bytes, headers = {}, raw }) => {
    const r = await fetch(baseUrl + path, {
      method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(botHeader ? { 'x-ieon-bot': botHeader } : {}), ...headers },
      body: bytes ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    if (raw && r.status === 200) return { status: 200, bytes: Buffer.from(await r.arrayBuffer()) }; // 비서가 만든 파일. 중간에 끊기면 오류
    return { status: r.status, retryAfter: Number(r.headers.get('retry-after')) || null, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
}