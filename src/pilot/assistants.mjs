// 개인비서 연결 서비스(설계 docs/design/PERSONAL_ASSISTANTS.md). 서버 안에서 돈다.
// - 잇마루와 짝맺기 → 연결 만들기 → 열쇠 받기 → 실제 A2A로 확인 → 쓸 수 있음. 단계는 DB에 남아 다시 켜도 이어 간다.
// - 길은 둘: 잇마루 연결 관리 API(짝맺기), 또는 호출 열쇠 하나로 A2A 표준만(mode 'a2a'). 업무는 둘 다 A2A로 보낸다.
// - 질문은 한 번만 보낸다(messageId = 요청 ID). 답을 잃으면 다시 보내지 않고 잇마루에 묻는다.
// - 로그에는 단계·오류 코드만 남긴다(질문·답·열쇠·주소 없음).
import { accepts as takesType } from './upload-types.mjs';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { t } from '../i18n/index.mjs';
import { DEFAULT_BOT, normalizeCallName, roomWord, validCallName } from './bots.mjs';
import { createLinks, refOf } from './assistant-link.mjs';
import { createStarts } from './assistant-start.mjs';
import { createFilePrivacy } from './assistant-privacy.mjs';
import { createItmaruClient, ItmaruError, validBaseUrl } from './itmaru-client.mjs';
import { featureOf, guestRoom } from './assistant-access.mjs';
import { ASSISTANT_ENGINE, HOST_PREFIX, RECONCILABLE, isAssistantHost } from './assistant-store.mjs';

export const ASSISTANTS = Object.freeze(['dots', 'duet', 'pickle', 'muse', 'bird']);
export const DEFAULT_ITMARU_URL = 'https://itmaru.sinsan.kr';
export const isAssistant = (c) => c?.engine === ASSISTANT_ENGINE;
const TIMING = { tickMs: 2000, pairMs: 3000, stepMs: 3000, pollMs: 1000, quickMs: 180_000, pollMaxMs: 15_000, askMaxMs: 300_000, livePollMs: 15_000, subIdleMs: 45_000, subGoodMs: 30_000, fileMaxMs: 300_000, retryMs: 5000, retryMaxMs: 300_000, sweepMs: 60_000, fileBusyMs: 120_000, healthMs: 300_000, verifyMs: 300_000, catalogMs: 60_000, misses: 5, resendMs: 300_000, abandonMs: 6 * 86_400_000, slowAfterMs: 600_000, slowPollMs: 60_000, startLookMs: 3000, startSeenMs: 60_000, startPeekMs: 2500, startMaxMs: 1_800_000, linkMs: 1_800_000, supportMs: 60_000, renewMs: 30 * 86_400_000, renewRetryMs: 6 * 3_600_000 }; // abandonMs: 연결기·잇마루의 7일 기한보다 먼저 닫는다
const TRANSIENT = new Set(['itmaru_unreachable', 'itmaru_busy', 'itmaru_bad_response']);
const DONE = new Set(['completed', 'failed', 'rejected', 'canceled', 'unknown', 'input_required']); // 더 기다릴 것이 없는 상태. auth_required는 비서 앱의 승인을 기다리는 중(F52)
// 결정·멈추기를 아직 전하지 못한 것(닿지 않음·바쁨·열쇠 문제) → 다음 차례에 다시 전한다
const notYet = (e) => !e.definite || TRANSIENT.has(e.code) || e.code === 'itmaru_unauthorized';
// 비서가 알린 이유: 500자까지. 줄바꿈 말고 제어 문자와 글 방향을 바꾸는 글자는 지운다
const reasonOf = (s) => Array.from(String(s ?? '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]|[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').trim()).slice(0, 500).join('') || null;
class Superseded extends Error {} // 그사이 해제됨·서버 끔 → 조용히 그만둠

export function createAssistants({ store, secrets, url: defaultUrl = DEFAULT_ITMARU_URL, client = createItmaruClient(), notify = () => {}, log = () => {}, who = () => t('assistants.pair_name'), publicOrigin = () => null, approvalTtl = () => 15 * 60_000, timing = {} }) {
  const A = store.assistants;
  const T = { ...TIMING, ...timing };
  const active = new Set(); // 진행 중인 일 — 같은 일을 두 번 돌리지 않는다
  const wakers = new Map();
  const nextReconcile = new Map();
  const catalogs = new Map(); // userId → { at, list }
  let closed = false;

  const baseUrl = () => validBaseUrl(store.getSetting('itmaru.url')?.value) ?? validBaseUrl(defaultUrl) ?? DEFAULT_ITMARU_URL;
  const acctKey = (u) => `acct:${u}`; const pairKey = (u) => `pair:${u}`; const linkKey = (l) => `link:${l}`;
  const madeKey = (u) => `made:${u}`; const nextKey = (u) => `next:${u}`; // 만들었지만 아직 등록 전인 첫 열쇠 · 바꾸는 중인 새 열쇠(F52)
  const cred = (userId) => secrets.get(acctKey(userId)); // { base, token }
  const std = (c) => c?.mode === 'a2a';
  const joined = (userId) => cred(userId)?.link ?? null; // 잇마루와 직접 이은 계정(F67): { salt, expiresAt }
  const via = (c) => (std(c) ? client.standard : client);
  // 업무는 A2A 표준이 기본이다. 표준에 없는 두 가지(번호로 묻기 lookup, 협업 맡기기 collaborations)는 잇마루가 준다고 할 때만 쓴다.
  const has = (c, x) => !std(c) && (c?.extensions ?? []).includes(x);
  const isCollab = (task, c) => task?.kind === 'collaboration' && has(c, 'collaborations');
  const plain = (task, c) => !has(c, 'lookup') || (task?.kind === 'collaboration' && !has(c, 'collaborations'));
  const dedupes = (l, c) => !std(c) || l.path === 'itmaru_a2a'; // 같은 messageId를 한 번만 실행한다고 보장하는 상대(잇마루)
  const paired = (userId) => A.account(userId)?.state === 'paired' && Boolean(cred(userId));
  // 표준 길의 열쇠는 사람마다 하나라 언제나 계정에서 읽는다. 전용 API 길만 연결마다 열쇠가 있다.
  const tokenOf = (l) => { const c = cred(l.userId); return std(c) ? c.token : secrets.get(linkKey(l.linkId)); };
  const available = (l) => Boolean(l) && l.state === 'ready' && paired(l.userId) && Boolean(tokenOf(l));
  // 열쇠를 쓰는 호출은 모두 여기를 지난다. 기다리는 사이 열쇠가 바뀌어 옛 열쇠가 거절된 것이면(실행 전 거절) 새 열쇠로 같은 요청을 다시 한다.
  const inflight = new Map(); // 열쇠 → 그 열쇠로 나가 있는 요청들
  async function withToken(userId, fn, pick = (c) => c.token) {
    for (;;) {
      // 열쇠를 바꾸는 중이면 끝난 뒤에 나간다. 끝낼 수 없으면(잇마루에 닿지 않음) 보내지 않고 다시 하게 한다
      while (secrets.get(nextKey(userId))) if (!(await finishKey(userId))) throw new ItmaruError('itmaru_busy', { definite: true });
      const c = cred(userId); const token = c ? pick(c) : null;
      if (!token) throw new ItmaruError('itmaru_unauthorized', { definite: true });
      const p = fn(c, token); const set = inflight.get(token) ?? new Set(); inflight.set(token, set.add(p));
      try { return await p; } catch (e) {
        if (e?.code !== 'itmaru_unauthorized') throw e;
        const now = cred(userId);
        if (std(c) && std(now) && now.token !== token) continue;
        e.token = token; throw e; // 어느 열쇠가 거절됐는지
      } finally { set.delete(p); if (!set.size) inflight.delete(token); }
    }
  }
  const forLink = (l, fn) => withToken(l.userId, fn, () => tokenOf(l));
  async function idle(token) { while (inflight.get(token)?.size) await Promise.allSettled([...inflight.get(token)]); }
  const alive = () => { if (closed) throw new Superseded(); };
  const backoff = (tries) => Math.min(T.retryMs * 2 ** Math.min(tries, 10), T.retryMaxMs);
  const callNames = (l) => l.callName.split(',').filter(Boolean);
  const names = (id) => ({ name: t(`assistants.name.${id}`), callName: t(`assistants.alias.${id}`).split(',').map(normalizeCallName).filter(validCallName).join(',') });

  async function once(key, fn) {
    if (closed || active.has(key)) return;
    active.add(key);
    try { await fn(); } catch (e) { if (!closed && !(e instanceof Superseded)) log({ event: 'assistant_error', error: String(e?.message ?? e).slice(0, 80) }); } finally { active.delete(key); }
  }
  const sleep = (key, ms) => new Promise((r) => {
    if (closed) return r();
    const done = () => { clearTimeout(timer); if (wakers.get(key) === done) wakers.delete(key); r(); };
    const timer = setTimeout(done, ms); timer.unref?.();
    wakers.set(key, done);
  });
  const poke = (requestId) => { for (const [name, w] of [...wakers]) if (name === requestId || name.startsWith(`${requestId}:`)) w(); };
  const pokeAll = () => { for (const w of [...wakers.values()]) w(); };
  // 그사이 해제가 시작됐으면 이전 진행이 상태를 되돌리지 못하게 한다
  const save = (l, fields) => {
    alive();
    const cur = A.link(l.linkId);
    if (!cur || (cur.state === 'removing') !== (l.state === 'removing')) throw new Superseded();
    return A.saveLink(l.linkId, fields);
  };

  // --- 잇마루 짝맺기 ---
  // 거절된 열쇠가 지금 열쇠일 때만 끊는다(늦게 온 옛 열쇠의 거절이 새 열쇠를 지우지 않게)
  const revoked = (userId, used) => { if (!used || cred(userId)?.token !== used) return; A.saveAccount(userId, { state: 'revoked', error: joined(userId) ? 'itmaru_link_lost' : std(cred(userId)) ? 'itmaru_key_revoked' : 'itmaru_unauthorized' }); secrets.drop(acctKey(userId)); log({ event: 'itmaru_account', state: 'revoked' }); };
  const starting = new Map(); // 비서 둘을 연달아 연결해도 허용 창은 하나
  function startAccount(userId) {
    if (!starting.has(userId)) starting.set(userId, openPairing(userId).finally(() => starting.delete(userId)));
    return starting.get(userId);
  }
  async function openPairing(userId) {
    if (paired(userId)) return A.account(userId);
    const cur = A.account(userId);
    if (cur?.state === 'pairing' && cur.pairingId && Date.parse(cur.expiresAt) > Date.now()) return cur; // 이미 열어 둔 허용 창
    try {
      const base = baseUrl();
      const p = await client.startPairing(base, t('assistants.pair_name'));
      alive();
      secrets.set(pairKey(userId), { base, secret: p.deviceSecret });
      return A.saveAccount(userId, { state: 'pairing', pairingId: p.pairingId, approveUrl: p.approveUrl, userCode: p.userCode, expiresAt: p.expiresAt, error: null, nextAt: 0, tries: 0 });
    } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      return A.saveAccount(userId, { state: 'failed', error: e.code, approveUrl: null, userCode: null, pairingId: null });
    }
  }
  // 전용 API: 짝이 끊겼다 다시 맺어지면 이전 연결 열쇠는 무효다 → 새로 받고 다시 확인한다
  function reconnect(userId, step) {
    for (const l of A.links(userId)) if (l.state === 'ready' || l.state === 'checking') A.saveLink(l.linkId, { state: 'connecting', step, seq: l.seq + 1, verifyId: null, verifyTask: null, verifyContext: null, nextAt: 0, tries: 0 }); else A.saveLink(l.linkId, { nextAt: 0 });
  }
  // 표준 길에서 열쇠를 바꿈: 같은 카드가 있으면 연결·대화를 그대로 두고(확인 의뢰 없음), 없는 카드의 연결만 멈춘다
  function keepLinks(userId, list) {
    for (const l of A.links(userId)) {
      if (l.state === 'removing' || !l.connectionId) { A.saveLink(l.linkId, { nextAt: 0 }); continue; }
      if (!list.some((x) => x.cardUrl === l.connectionId)) { A.saveLink(l.linkId, { state: 'failed', error: 'assistant_not_registered', nextAt: 0, tries: 0 }); log({ event: 'assistant_link', assistant: l.assistant, state: 'failed', error: 'assistant_not_registered' }); } else if (waits(l)) revive(l);
      else A.saveLink(l.linkId, { nextAt: 0 });
    }
  }
  // 짝을 맺은 뒤에 등록된 비서: 전에 확인까지 마친 연결이면 의뢰 없이 다시 쓴다
  const waits = (l) => l.state === 'failed' && l.error === 'assistant_not_registered' && Boolean(l.verifiedAt);
  const revive = (l) => A.saveLink(l.linkId, { state: 'ready', step: 'ready', error: null, nextAt: 0, tries: 0 });
  // 새로 읽은 카드의 등급을 연결에도 적는다(읽지 못한 카드는 전에 읽은 값 그대로)
  const keepGrades = (userId, list) => { for (const l of A.links(userId)) { const x = list.find((i) => i.cardUrl && i.cardUrl === l.connectionId); if (x?.grade !== undefined) A.saveLink(l.linkId, { grade: x.grade }); } };
  // A2A 표준 길: 잇마루에서 받은 호출 열쇠 하나로. 열쇠로 카드 목록을 실제로 읽어 본 뒤에만 저장한다.
  async function useKey(userId, raw) {
    const token = String(raw ?? '').trim().replace(/^Bearer\s+/i, '');
    if (!/^[\x21-\x7e]{8,4000}$/.test(token)) return { http: 400, code: 'a2a_bad_key' };
    if (cred(userId) && (!std(cred(userId)) || joined(userId))) return { http: 409, code: 'itmaru_already_paired' };
    const base = baseUrl(); let list;
    try { list = await client.standard.catalog(base, token); } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      return { http: e.definite ? 422 : 502, code: e.code === 'itmaru_unauthorized' ? 'a2a_key_rejected' : e.code === 'itmaru_unreachable' ? 'a2a_unreachable' : e.code };
    }
    alive();
    secrets.drop(nextKey(userId), madeKey(userId));
    return adoptKey(userId, { base, token }, null, list);
  }
  function adoptKey(userId, { base, token, link }, credentialId, list) {
    secrets.set(acctKey(userId), { base, token, mode: 'a2a', ...(link ? { link } : {}) }); secrets.drop(pairKey(userId));
    A.saveAccount(userId, { state: 'paired', mode: 'a2a', credentialId, organization: null, account: null, error: null, approveUrl: null, userCode: null, pairingId: null });
    const items = identify(list);
    catalogs.set(userId, { at: Date.now(), list: items, error: null });
    log({ event: 'itmaru_account', state: 'paired', mode: 'a2a' });
    keepLinks(userId, items); keepGrades(userId, items); followCatalog(userId, items);
    setImmediate(tick);
    return { http: 200, count: list.length };
  }
  // --- 잇마루와 직접 잇기(F67) ---
  const YEAR = 365 * 86_400_000; const yearFrom = () => new Date(Date.now() + YEAR).toISOString();
  const retire = ({ base, token }) => orphans.save([...orphans.list(), { id: randomUUID().slice(0, 8), base, token, link: true, n: 0, at: 0 }]);
  const joins = createLinks({ secrets, client, timing: T, alive, backoff, retire,
    adopt(userId, j, list) {
      secrets.drop(nextKey(userId), madeKey(userId));
      for (const l of A.links(userId)) { A.forgetRemote(l.linkId); ownerOnly(l); } // 새 호출자에게는 지난 업무와 대화가 없다
      adoptKey(userId, { ...j, link: { salt: randomBytes(32).toString('base64url'), expiresAt: j.expiresAt ?? yearFrom() } }, j.id, list);
    },
    failed(userId, code) { if (!cred(userId)) A.saveAccount(userId, { state: 'failed', error: code, approveUrl: null, userCode: null, pairingId: null }); } });
  const regroup = (linkId) => { for (const r of A.roomsOf(linkId)) if (r.kind === 'group') A.addRoom(A.link(linkId), { ...r, platform: r.roomKey.split(':')[0] }); }; // 이미 더한 단체방에도 바로
  // 이은 계정은 주인의 지시만 보내고 1:1과 단체방을 나눈다. 전에 정한 것도 되돌린다
  function ownerOnly(l) {
    for (const r of A.roomsOf(l.linkId)) for (const id of A.guests(r.roomKey, l.linkId)) A.setGuest(r.roomKey, l.linkId, id, false);
    if (l.settings.groupContext !== 'separate') { A.saveLink(l.linkId, { settings: { ...l.settings, groupContext: 'separate' } }); regroup(l.linkId); }
  }
  // 이은 계정은 잇마루의 목록이 곧 내 비서다: 새 비서는 저절로 연결하고(사람이 해제한 것은 빼고), 다른 주소로 돌아온 비서는 방 설정을 두고 새 대화로 잇는다
  function followCatalog(userId, list) {
    if (!joined(userId)) return;
    for (const x of list) {
      const l = A.links(userId).find((i) => i.assistant === x.assistant);
      if (!l) { if (!skipped(userId).includes(x.assistant)) once(`join:${userId}:${x.assistant}`, () => self.connect(userId, x.assistant)); } else if (l.state === 'failed' && ['assistant_gone', 'assistant_not_registered'].includes(l.error) && l.connectionId !== x.cardUrl) {
        A.forgetRemote(l.linkId); A.saveLink(l.linkId, { state: 'connecting', step: 'account', connectionId: null, error: null, nextAt: 0, tries: 0 });
      }
    }
  }
  // 끝나기 30일 전부터 스스로 바꾼다. 거절되면 지금 열쇠를 계속 쓰고 나중에 다시 한다
  const renewAt = new Map();
  const renewDue = (userId, now) => { const x = joined(userId); return Boolean(x) && Date.parse(x.expiresAt) - now < T.renewMs && (renewAt.get(userId) ?? 0) <= now && !secrets.get(nextKey(userId)) && !joins.busy(userId); };

  // --- 사람마다 열쇠 하나(F52): 열쇠는 이어온이 만들고 원문은 밖으로 내보내지 않는다. 잇마루에는 번호와 지문만 등록된다 ---
  const credentialOf = (userId) => (paired(userId) ? A.account(userId).credentialId : null);
  const newToken = (id) => `itm_${id}.${randomBytes(32).toString('base64url')}`;
  const print = (token) => createHash('sha256').update(token.slice(41)).digest('hex');
  const answered = (e) => { if (!(e instanceof ItmaruError)) throw e; return e.definite && !TRANSIENT.has(e.code); }; // 분명한 답인가. 아니면 다시 해 볼 것
  const RETRY = { http: 502, code: 'itmaru_unreachable' };
  // 잇마루가 이 열쇠를 받는가: true | false(분명한 401) | null(아직 모름)
  const accepts = async (base, token) => { try { await client.standard.probe(base, token); return true; } catch (e) { if (!(e instanceof ItmaruError)) throw e; return e.code === 'itmaru_unauthorized' ? false : null; } };
  // 지문을 한 번이라도 알려 준 첫 열쇠는 모두 남겨 둔다(만든 순서). 요청이 늦게·거꾸로 와도 어느 지문이 등록될지 이어온은 모르고, 잇마루는 첫 지문을 한 번만 받는다.
  // 하나를 쓰기 시작하거나 본인이 연결을 끊으면 모두 지운다
  const madeKeys = (userId) => [].concat(secrets.get(madeKey(userId)) ?? []);
  const madeOf = (userId, id) => madeKeys(userId).find((m) => m.id === id) ?? null;
  // 운영자가 등록할 첫 열쇠를 만들어 둔다. 등록된 뒤 activateKey로 쓰기 시작한다. 같은 번호로 다시 부르면 같은 열쇠다
  async function createKey(userId, id) {
    const out = (m) => ({ http: 200, credentialId: m.id, digest: print(m.token) });
    const made = madeOf(userId, id); if (made) return out(made);
    if (credentialOf(userId) === id) return out({ id, token: cred(userId).token }); // 이미 쓰기 시작한 뒤 같은 요청이 또 옴
    if (secrets.get(nextKey(userId)) && !(await finishKey(userId))) return RETRY;
    const c = cred(userId);
    if (c && !std(c)) return { http: 409, code: 'already_paired' };
    if (c) { // 살아 있는 열쇠를 버리지 않는다
      try { await client.standard.probe(c.base, c.token); return { http: 409, code: 'already_paired' }; } catch (e) { if (!answered(e) || e.code !== 'itmaru_unauthorized') return RETRY; }
      alive(); revoked(userId, c.token); if (cred(userId)) return { http: 409, code: 'already_paired' }; // 확인하는 사이 다른 열쇠가 들어옴
    }
    alive(); const m = { id, base: baseUrl(), token: newToken(id) }; secrets.set(madeKey(userId), [...madeKeys(userId), m]); return out(m);
  }
  async function activateKey(userId, id) {
    if (credentialOf(userId) === id) return { http: 200, count: catalogs.get(userId)?.list?.length ?? null }; // 저장한 뒤 꺼졌다 켜짐
    const m = madeOf(userId, id); if (!m) return { http: 409, code: 'no_pending_key' };
    let list; try { list = await client.standard.catalog(m.base, m.token); } catch (e) { return answered(e) ? { http: 422, code: e.code === 'itmaru_unauthorized' ? 'key_rejected' : e.code } : RETRY; }
    alive(); if (!madeOf(userId, id)) return { http: 409, code: 'no_pending_key' }; // 그사이 본인이 연결을 끊었거나 다른 열쇠를 넣음
    A.addKeyEvent(userId, id, A.account(userId)?.credentialId ? 'recovered' : 'registered');
    for (const l of A.links(userId)) A.forgetRemote(l.linkId); // 새 호출자에게는 지난 업무와 대화가 없다
    const r = adoptKey(userId, m, id, list); secrets.drop(madeKey(userId)); return r;
  }
  async function rotateKey(userId, id) {
    if (credentialOf(userId) === id) return { http: 200, movedTasks: null };
    const n = secrets.get(nextKey(userId)); if (n && n.id !== id && !(await finishKey(userId))) return RETRY; // 앞서 시작한 교체부터
    if (!paired(userId) || !std(cred(userId))) return { http: 409, code: 'not_paired' };
    if (n?.id !== id) secrets.set(nextKey(userId), { id, base: cred(userId).base, token: newToken(id) });
    const r = await finishKey(userId); return !r ? RETRY : r.error ? { http: 409, code: r.error } : { http: 200, movedTasks: r.movedTasks };
  }
  // 시작한 교체를 끝낸다: { movedTasks } | { error } | null(잇마루에 닿지 않아 아직 모름 → 새 열쇠를 남겨 두고 다시 한다)
  const settling = new Map(); const settleAt = new Map();
  const finishKey = (userId) => { if (!settling.has(userId)) settling.set(userId, finishSwap(userId).finally(() => settling.delete(userId))); return settling.get(userId); };
  async function finishSwap(userId) {
    const n = secrets.get(nextKey(userId)); const c = cred(userId); if (!n) return { movedTasks: null };
    const stop = (error) => { secrets.drop(nextKey(userId)); settleAt.delete(userId); return { error }; };
    const done = (movedTasks = null, expiresAt = null) => {
      secrets.set(acctKey(userId), { base: n.base, token: n.token, mode: 'a2a', ...(c.link ? { link: c.token === n.token ? c.link : { ...c.link, expiresAt: expiresAt ?? yearFrom() } } : {}) });
      A.addKeyEvent(userId, n.id, 'replaced'); A.saveAccount(userId, { state: 'paired', credentialId: n.id, error: null });
      secrets.drop(nextKey(userId)); settleAt.delete(userId); log({ event: 'itmaru_account', state: 'key_replaced' }); return { movedTasks };
    };
    if (!c) return stop('key_lost');
    if (c.token === n.token) return done();
    // 기다리는 사이 본인이 연결을 끊었거나 다른 열쇠가 들어왔으면 아무것도 쓰지 않는다
    const held = () => { alive(); return secrets.get(nextKey(userId))?.id === n.id && cred(userId)?.token === c.token; }; const GONE = { error: 'key_changed' };
    await idle(c.token); if (!held()) return GONE;
    if (n.sent) { // 앞서 보낸 교체가 잇마루에 닿았으면 새 열쇠가 이미 통한다
      const now = await accepts(n.base, n.token); if (!held()) return GONE;
      if (now === null) return null;
      if (now) return done();
    }
    secrets.set(nextKey(userId), { ...n, sent: true });
    let r; let refused; try { r = await client.standard.replaceKey(n.base, c.token, { id: n.id, digest: print(n.token) }); } catch (e) { refused = e; }
    if (!held()) { if (c.link) retire(n); return GONE; } // 그사이 끊었으면 방금 등록된 열쇠도 없앤다
    if (r) return done(r.movedTasks, r.expiresAt);
    if (!answered(refused)) return null;
    // 거절로 보여도 두 열쇠를 다 물어본 뒤에만 새 열쇠를 버린다. 하나라도 모르면 둘 다 두고 다시 한다
    const now = await accepts(n.base, n.token); if (!held()) return GONE;
    if (now !== false) return now ? done() : null;
    const old = await accepts(n.base, c.token); if (!held()) return GONE;
    if (old === null) return null;
    if (old) return refused.code === 'itmaru_unauthorized' ? null : stop(refused.code);
    const lost = stop('key_lost'); revoked(userId, c.token); return lost;
  }
  // 대기 열쇠가 여럿이면 잇마루가 받는 것(지문이 등록된 것)을 알린다. 받는 것이 없으면 마지막 것, 닿지 않아 모르면 null
  async function keyState(userId) {
    const list = madeKeys(userId); let hit = list.length < 2 ? list[0] : null; let unknown = false;
    if (!hit) for (const m of [...list].reverse()) { const ok = await accepts(m.base, m.token); if (ok) { hit = m; break; } unknown ||= ok === null; }
    if (!hit && unknown) return null;
    alive(); const now = credentialOf(userId); const id = (hit ?? list.at(-1))?.id ?? null; // 물어보는 사이 쓰기 시작했거나 연결을 끊었으면 그 상태로 답한다
    return { credentialId: now, pendingId: id !== now && madeOf(userId, id) ? id : null };
  }
  // 카드 이름으로 다섯 비서를 알아본다. 그 밖의 카드도 그 이름 그대로 고를 수 있다.
  function identify(cards) {
    const words = (s) => String(s ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const taken = new Set();
    return cards.map((c) => {
      const w = new Set([...words(c.name), ...words(c.alias)]);
      const known = ASSISTANTS.find((a) => !taken.has(a) && [a, ...words(t(`assistants.alias.${a}`))].some((x) => w.has(x)));
      if (known) taken.add(known);
      return { assistant: known ?? `x_${createHash('sha256').update(c.cardUrl).digest('hex').slice(0, 12)}`, name: c.name, status: 'available', reason: null, path: c.path, cardUrl: c.cardUrl, grade: c.grade, settings: [],
        capabilities: { originalConversation: 'unverified', multiTurn: 'unverified', taskStatus: 'unverified', cancel: 'unverified', collaboration: 'unverified', approvals: 'unverified', files: 'unverified' } };
    });
  }
  async function pollAccount(acc) {
    const p = secrets.get(pairKey(acc.userId));
    const fail = (error) => { secrets.drop(pairKey(acc.userId)); A.saveAccount(acc.userId, { state: 'failed', error, approveUrl: null, userCode: null, pairingId: null }); };
    if (!p || !(Date.parse(acc.expiresAt) > Date.now())) return fail('itmaru_pair_expired');
    try {
      const r = await client.pollPairing(p.base, acc.pairingId, p.secret);
      alive();
      if (A.account(acc.userId)?.pairingId !== acc.pairingId) return;
      if (!r) return A.saveAccount(acc.userId, { nextAt: Date.now() + T.pairMs, tries: 0 });
      secrets.set(acctKey(acc.userId), { base: p.base, token: r.credential, extensions: r.extensions });
      secrets.drop(pairKey(acc.userId));
      A.saveAccount(acc.userId, { state: 'paired', mode: 'api', organization: r.organization, account: r.account, error: null, approveUrl: null, userCode: null, pairingId: null });
      log({ event: 'itmaru_account', state: 'paired' });
      reconnect(acc.userId, 'register');
      await loadCatalog(acc.userId);
    } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      if (e.definite && !TRANSIENT.has(e.code)) return fail(e.code);
      A.saveAccount(acc.userId, { nextAt: Date.now() + backoff(acc.tries), tries: acc.tries + 1 });
    }
  }
  async function loadCatalog(userId) {
    if (!cred(userId)) return null;
    try {
      let used; const raw = await withToken(userId, (c, token) => { used = c; return via(c).catalog(c.base, token); });
      if (cred(userId)?.token !== used.token) return catalogs.get(userId)?.list ?? null; // 그사이 열쇠가 바뀜 → 새 열쇠로 읽은 목록을 쓴다
      const list = std(used) ? identify(raw) : raw; if (std(used)) { keepGrades(userId, list); for (const l of A.links(userId)) if (waits(l) && list.some((x) => x.cardUrl === l.connectionId)) revive(l); }
      catalogs.set(userId, { at: Date.now(), list, error: null }); followCatalog(userId, list);
      return list;
    } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      if (e.code === 'itmaru_unauthorized') revoked(userId, e.token);
      catalogs.set(userId, { at: Date.now(), list: catalogs.get(userId)?.list ?? null, error: e.code });
      return null;
    }
  }
  const catalog = (userId) => {
    const c = catalogs.get(userId);
    if (paired(userId) && (!c || Date.now() - c.at > T.catalogMs)) once(`catalog:${userId}`, () => loadCatalog(userId));
    return c?.list ?? null;
  };

  // 봇마다 1:1에서 이야기하는 상대(assistant.bots: 사용자 → 봇 → 비서 또는 '')
  const botKey = (b) => `${b.platform}:${b.botId}`;
  const talk = (userId) => store.getSetting('assistant.bots')?.value?.[userId] ?? {};
  const setTalk = (userId, bot, assistant) => { const { [botKey(bot)]: old, ...rest } = talk(userId); if (old !== assistant) store.setSetting('assistant.bots', { ...(store.getSetting('assistant.bots')?.value ?? {}), [userId]: assistant === undefined ? rest : { ...rest, [botKey(bot)]: assistant } }); };
  const linkNamed = (userId, assistant) => A.links(userId).find((l) => l.assistant === assistant && l.state !== 'removing');
  const dmRooms = (userId, bot) => A.ownDms(userId, bot.platform, bot.botId);
  function sameName(userId, bot) {
    if (bot.botId === DEFAULT_BOT) return null;
    const list = [bot.botId, bot.name, ...(bot.callNames ?? [])].filter(Boolean).map(normalizeCallName);
    const hits = A.links(userId).filter((l) => l.state !== 'removing' && [l.assistant, l.name, ...callNames(l)].some((n) => list.includes(normalizeCallName(n)))); return hits.length === 1 ? hits[0] : null;
  }
  // 이 방에 저절로 더할 비서. 이미 있거나 사람이 뺐으면 없음
  function autoLink(userId, roomKey, bot) {
    if (!bot) return null;
    const chosen = talk(userId)[botKey(bot)]; const has = A.roomLinks(roomKey);
    const l = chosen !== undefined ? chosen && linkNamed(userId, chosen) : has.length ? null : sameName(userId, bot);
    return !l || has.some((x) => x.linkId === l.linkId) || A.roomOff(userId, roomKey, l.assistant) ? null : l;
  }
  function putRoom(userId, linkId, roomKey) {
    const l = A.link(linkId); if (l.state !== 'ready') return { http: 409, code: 'assistant_not_ready' };
    const room = A.knownRoom(userId, roomKey);
    return room?.byOwner ? { http: 200, room: A.addRoom(l, room) } : { http: 404, code: 'unknown_room' };
  }
  // 비서 탭에서 1:1 방을 직접 넣고 뺐으면 봇의 상대도 그것을 따른다(여럿이면 정하지 않은 것으로 둔다)
  function followRooms(userId, bot) { const now = [...new Set(dmRooms(userId, bot).flatMap((r) => A.roomLinks(r.roomKey)).filter((l) => l.userId === userId).map((l) => l.assistant))]; setTalk(userId, bot, now.length > 1 ? undefined : now[0] ?? ''); }

  const skipped = (userId) => store.getSetting('assistants.skipped')?.value?.[userId] ?? [];
  const setSkipped = (userId, list) => { const all = store.getSetting('assistants.skipped')?.value ?? {}; const next = [...new Set(list)].slice(-50); if (next.join() !== skipped(userId).join()) store.setSetting('assistants.skipped', { ...all, [userId]: next }); };

  // --- 연결 진행 ---
  const failLink = (l, error) => { log({ event: 'assistant_link', assistant: l.assistant, state: 'failed', error }); return save(l, { state: 'failed', error, nextAt: 0, tries: 0 }); };
  // 잇마루의 연결 상태를 이어온 단계로 옮긴다
  function applyConnection(l, c) {
    const f = { connectionId: c.connectionId, consentUrl: null, error: null, tries: 0, remoteSettings: c.settings, ...(c.grade !== undefined ? { grade: c.grade } : {}), streaming: c.streaming ? '1' : null, origin: c.origin ? '1' : null, inputModes: c.inputModes ?? [], ...(Object.keys(c.capabilities).length ? { capabilities: c.capabilities } : {}) };
    if (c.state === 'provisioning') return save(l, { ...f, state: 'connecting', step: 'register', nextAt: Date.now() + T.stepMs });
    if (c.state === 'needs_consent') return save(l, { ...f, state: 'consent', step: 'register', consentUrl: c.consentUrl, nextAt: Date.now() + T.stepMs });
    if (c.state === 'failed') return failLink(save(l, f), 'assistant_setup_failed');
    if (c.state === 'suspended') return failLink(save(l, f), 'assistant_suspended');
    if (c.state === 'removed') { save(l, { connectionId: null, seq: l.seq + 1 }); A.forgetRemote(l.linkId); return failLink(l, 'assistant_gone'); }
    return save(l, { ...f, a2aUrl: c.a2aUrl, primaryContext: c.primaryContextId, state: 'checking', step: 'credential', nextAt: 0 });
  }
  async function step(l) {
    const c = cred(l.userId);
    if (l.step === 'account') {
      if (!paired(l.userId)) return save(l, { nextAt: Date.now() + T.stepMs });
      const has = (x) => x.assistant === l.assistant; const kept = catalogs.get(l.userId)?.list;
      const list = kept?.some(has) ? kept : await loadCatalog(l.userId); // 전에 읽은 목록에 없으면 그사이 등록됐을 수 있으니 새로 읽는다
      alive();
      if (!list) throw new ItmaruError(catalogs.get(l.userId)?.error ?? 'itmaru_unreachable', { definite: !TRANSIENT.has(catalogs.get(l.userId)?.error ?? 'itmaru_unreachable') });
      const item = list.find(has);
      if (!item || item.status === 'unsupported') return failLink(l, 'assistant_unsupported');
      return save(l, { step: 'register', path: item.path, ...(std(c) ? { connectionId: item.cardUrl } : {}), capabilities: item.capabilities, remoteSettings: Object.fromEntries(item.settings.map((d) => [d['key'], d.default])), nextAt: 0 });
    }
    if (!c || (std(c) && !l.connectionId)) return save(l, { step: 'account', nextAt: 0 });
    if (l.step === 'register') {
      return applyConnection(l, l.connectionId ? await withToken(l.userId, (x, token) => via(x).connection(x.base, token, l.connectionId))
        : await client.connect(c.base, c.token, { assistant: l.assistant, externalRef: l.linkId, settings: l.remoteSettings, idem: `${l.linkId}_r${l.seq}` }));
    }
    if (l.step === 'credential') {
      if (!std(c)) {
        const token = await client.credential(c.base, c.token, l.connectionId, `${l.linkId}_c${l.seq}`);
        save(l, {}); // 그사이 해제됐으면 열쇠를 남기지 않는다
        secrets.set(linkKey(l.linkId), token);
      }
      // 표준 길은 카드를 읽은 것으로 끝낸다(2026-12-24 신산님: 불필요한 확인 의뢰를 보내지 않음). 이어지는 대화가 되는지는 카드에 적힌 대로
      if (std(c)) return ready(l, ({ confirmed: 'verified', unsupported: 'unsupported' })[featureOf(l, 'multi-turn')] ?? 'unverified');
      return save(l, { step: 'verify', verifyId: null, verifyTask: null, verifyContext: null, nextAt: 0 });
    }
    if (std(c)) return save(l, { step: 'credential', nextAt: 0 }); // 예전 판에서 확인하던 중이던 연결
    return verify(l, c);
  }
  // 연결 끝 → 대화를 연다. multiTurn: 표준 길에서 카드에 적힌 것
  function ready(l, multiTurn) {
    l = save(l, { state: 'ready', step: 'ready', error: null, tries: 0, verifyContext: null, verifiedAt: new Date().toISOString(), nextAt: Date.now() + T.healthMs, ...(multiTurn ? { capabilities: { ...l.capabilities, multiTurn, taskStatus: 'unverified' } } : {}) });
    A.openPrimary(l);
    log({ event: 'assistant_link', assistant: l.assistant, state: 'ready' });
    return l;
  }
  // 연결 관리 API 길: 등록됐다는 말만 믿지 않고 실제 A2A로 표식을 보내 답을 받는다(표준 길은 카드로 끝나므로 여기 오지 않는다).
  async function verify(l, c) {
    if (!tokenOf(l)) return save(l, { step: 'credential', seq: l.seq + 1, nextAt: 0 });
    if (!l.verifyId) l = save(l, { verifyId: `chk_${randomUUID()}`, verifyNonce: `IEON-${randomBytes(6).toString('hex')}`, verifyTask: null, verifySince: Date.now() });
    if (Date.now() - l.verifySince > T.verifyMs) return failLink(l, 'assistant_check_timeout');
    let v;
    if (l.verifyTask) v = await forLink(l, (x, token) => via(x).getTask(l, token, l.verifyTask));
    else {
      try {
        v = await forLink(l, (x, token) => via(x).sendMessage(l, token, { messageId: l.verifyId, text: t('assistants.check_text', { code: l.verifyNonce }), metadata: { 'itmaru.purpose': 'connection_check' } }));
      } catch (e) {
        if (!(e instanceof ItmaruError) || e.definite) throw e;
        if (!has(c, 'lookup')) { if (dedupes(l, c)) throw e; return failLink(l, 'assistant_check_failed'); } // 잇마루는 같은 번호를 한 번만 실행하므로 그대로 다시 묻는다
        const f = await client.lookup(c.base, c.token, l.connectionId, l.verifyId);
        return save(l, f.found ? { verifyTask: f.remoteId, nextAt: 0 } : { verifyId: null, nextAt: Date.now() + T.stepMs });
      }
      if (v.remoteId) l = save(l, { verifyTask: v.remoteId });
    }
    if (v.state === 'completed') return v.text.includes(l.verifyNonce) ? ready(l) : failLink(l, 'assistant_check_mismatch');
    if (v.state === 'auth_required') return save(l, { step: 'register', nextAt: Date.now() + T.stepMs });
    if (['failed', 'rejected', 'canceled', 'unknown', 'input_required'].includes(v.state)) return failLink(l, 'assistant_check_failed');
    return save(l, { nextAt: Date.now() + T.stepMs });
  }
  async function health(l) {
    const c = cred(l.userId);
    if (!c) return save(l, { nextAt: Date.now() + T.healthMs });
    let r;
    try { r = await withToken(l.userId, (x, token) => via(x).connection(x.base, token, l.connectionId)); } catch (e) {
      // 카드가 읽히지 않으면 다시 읽힐 때까지 다른 사람에게는 열지 않는다(assistant-access)
      if (std(c) && l.grade && !l.grade.unread && e instanceof ItmaruError && !['itmaru_busy', 'itmaru_unauthorized'].includes(e.code)) { alive(); A.saveLink(l.linkId, { grade: { ...l.grade, unread: true } }); }
      throw e;
    }
    if (r.state !== 'ready') return applyConnection(l, r);
    return save(l, { a2aUrl: r.a2aUrl, ...(r.grade !== undefined ? { grade: r.grade } : {}), streaming: r.streaming ? '1' : null, origin: r.origin ? '1' : null, inputModes: r.inputModes ?? [], capabilities: std(c) ? l.capabilities : r.capabilities, remoteSettings: r.settings, error: null, tries: 0, nextAt: Date.now() + T.healthMs });
  }
  // 해제 2단계: 잇마루에서 지우고(닿을 때까지) 이어온 기록·열쇠를 지운다. 짝이 이미 끊겼으면 잇마루의 열쇠도 이미 무효다.
  async function removeRemote(l) {
    const c = cred(l.userId);
    if (c) {
      const cid = l.connectionId ?? (await via(c).findConnection(c.base, c.token, l.linkId))?.connectionId;
      if (cid) await via(c).remove(c.base, c.token, cid);
      alive();
    }
    secrets.drop(linkKey(l.linkId));
    A.purgeLink(l.linkId);
    log({ event: 'assistant_link', assistant: l.assistant, state: 'removed' });
  }
  async function advance(id) {
    const l = A.link(id);
    if (!l) return;
    const c0 = cred(l.userId);
    try {
      if (l.state === 'removing') await removeRemote(l);
      else if (l.state === 'ready') await health(l);
      else await step(l);
      if (A.link(id)?.nextAt === 0) setImmediate(tick); // 바로 할 다음 단계가 있으면 쉬지 않는다
    } catch (e) {
      if (closed || e instanceof Superseded) return;
      const cur = A.link(id);
      if (!(e instanceof ItmaruError)) { if (cur) A.saveLink(id, { nextAt: Date.now() + backoff(cur.tries), tries: cur.tries + 1 }); throw e; } // 이어온 안의 오류도 쉬었다가
      if (!cur) return;
      if (e.code === 'itmaru_unauthorized') {
        // 확인 단계의 401은 연결 열쇠, 그 밖은 짝맺기 열쇠의 문제다. 짝이 끊기면 다시 맺을 때까지 기다린다.
        if (cur.step === 'verify' && cur.state === 'checking' && cur.tries < 3 && !std(cred(cur.userId))) return void save(cur, { step: 'credential', seq: cur.seq + 1, verifyId: null, verifyTask: null, tries: cur.tries + 1, nextAt: Date.now() + T.stepMs });
        revoked(cur.userId, std(c0) ? e.token : c0?.token);
        return void save(cur, { nextAt: cur.state === 'removing' ? 0 : Date.now() + T.stepMs });
      }
      if (cur.state === 'removing' || TRANSIENT.has(e.code)) return void save(cur, { error: e.code, tries: cur.tries + 1, nextAt: Date.now() + (e.retryAfter ? e.retryAfter * 1000 : backoff(cur.tries)) });
      if (e.code === 'assistant_gone') { save(cur, { connectionId: null, seq: cur.seq + 1 }); A.forgetRemote(id); }
      failLink(cur, e.code);
    }
  }

  // --- 질문 실행 ---
  const report = (l, requestId, outcome) => {
    alive();
    const r = store.report(l.hostId, requestId, outcome);
    if (r) { setImmediate(tick); notify(store.requestConversation(requestId), { type: 'request', requestId, status: r.status }); log({ event: 'assistant_request', status: r.status, ...(r.errorCode ? { code: r.errorCode } : {}) }); }
  };
  const failed = (l, id, errorCode) => report(l, id, { status: 'failed', errorCode });
  const unknown = (l, id, errorCode) => {
    report(l, id, { status: 'unknown', errorCode });
    // 이은 계정: 비서 쪽도 결과를 모른다고 끝낸 일은 다시 보내지 않고 닫아, 다음 글을 새 대화로 시작하게 한다(여럿을 부른 일은 assistant-calls가 닫는다)
    if (RECONCILABLE.includes(errorCode) || !joined(l.userId) || A.callTurn(id) || store.scheduled(id) /* 예약은 사람이 확인할 때까지 멈춘다 */ || A.request(id)?.status !== 'unknown') return;
    const conversationId = store.requestConversation(id); A.clearContext(conversationId); store.closeUnknown(id, { drop: false, code: 'assistant_outcome_unknown' });
    notify(conversationId, { type: 'request', requestId: id, status: 'abandoned' });
  };
  const linkByConnection = (userId, cid) => A.links(userId).find((x) => x.connectionId === cid)?.name ?? '?';
  const stateWord = (s) => (t.has(`assistants.step.${s}`) ? t(`assistants.step.${s}`) : s);
  const answerOf = (l, v, task) => {
    const steps = task?.steps.length ? task.steps.map((s) => t('assistants.collab_step', { from: l.name, to: s.name, state: stateWord(s.state) }))
      : v.steps.filter((s) => s.from && s.to).map((s) => t('assistants.collab_step', { from: linkByConnection(l.userId, s.from), to: linkByConnection(l.userId, s.to), state: stateWord(s.state) }));
    return (v.text || (v.files?.length ? t('assistants.files_only', { names: v.files.map((f) => f.name).join(', ') }) : t('assistants.empty_answer'))) + (steps.length ? '\n\n' + t('assistants.collab_steps', { steps: steps.join(', ') }) : '');
  };
  const get = (l, task, c) => (isCollab(task, c) ? withToken(l.userId, (x, token) => client.getCollab(x.base, token, task.remoteId)) : forLink(l, (x, token) => via(x).getTask(l, token, task.remoteId)));

  async function runJob(l, job) {
    const { requestId } = job;
    const conversationId = store.requestConversation(requestId);
    const conv = A.conv(conversationId);
    let task = A.task(requestId) ?? A.addTask({ requestId, linkId: l.linkId, conversationId });
    const c = cred(l.userId);
    if (!c || !tokenOf(l)) return failed(l, requestId, 'assistant_not_ready');
    let v; A.markSent(requestId);
    try {
      if (plain(task, c)) {
        A.setSent(requestId, { question: task.participants.length ? job.question : ownText(requestId, job.question), at: Date.now() });
        v = await sendStandard(l, requestId);
        if (!v) return;
      } else if (task.kind === 'collaboration') {
        const others = task.participants.map((id) => A.link(id)).filter(available).map((x) => x.connectionId);
        if (others.length !== task.participants.length) return failed(l, requestId, 'assistant_not_ready');
        v = await withToken(l.userId, (x, token) => client.collaborate(x.base, token, { messageId: requestId, initiatorConnectionId: l.connectionId, participantConnectionIds: others, message: job.question, ...(conv.contextId ? { contextId: conv.contextId } : {}), maxSteps: l.settings.maxSteps }));
      } else v = await forLink(l, (_, token) => client.sendMessage(l, token, { messageId: requestId, text: ownText(requestId, job.question), files: filesFor(requestId), contextId: conv.contextId, taskId: pendingOf(conv, task) }));
    } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      alive();
      if (!e.definite) return recover(requestId);
      if (e.code === 'itmaru_unauthorized') badCredential(l, task, e.token);
      return failed(l, requestId, refused(task, e.code, c));
    }
    alive();
    if (v.remoteId) { A.setRemote(requestId, v.remoteId); task = A.task(requestId); }
    if (!task) return; // 그사이 해제됨
    if (store.markRunning(l.hostId, requestId)) notify(conversationId, { type: 'request', requestId, status: 'running' });
    return follow(requestId, v);
  }
  // 실행하지 않았다는 거절. 이어 가던 업무·대화가 상대에 없으면 다음 글부터 새로 시작하게 하고 그렇게 알린다(몰래 새 대화로 바꿔 보내지 않는다)
  const pendingOf = (conv, task) => (conv?.pendingBy === task.askedBy ? conv.pendingTask : null); // 되물음의 답은 물음을 받은 사람 것만
  function refused(task, code, c) {
    const { conversationId } = task; const conv = A.conv(conversationId);
    if (conv && pendingOf(conv, task) && ['assistant_task_gone', 'assistant_unsupported_op'].includes(code)) { A.setPendingTask(conversationId, null, task.askedBy); return code; }
    if (!std(c) || code !== 'assistant_task_gone') return code;
    if (!conv?.contextId) return 'assistant_policy'; // 새 업무인데 "없음" = 이 열쇠에 허용되지 않은 업무
    A.clearContext(conversationId); return 'assistant_context_gone';
  }
  // 표준 길로 보내기: 함께 부른 비서가 있으면 먼저 각자에게 묻고, 그 답을 모아 맡은 비서에게 맡긴다. 모두 잇마루를 지나는 실제 A2A 업무다.
  // 번호가 요청에서 정해지므로(요청 ID, 요청 ID_p1…) 다시 불러도 같은 업무를 잇는다.
  // resend=false: 보냈는지 모르는 의뢰는 다시 보내지 않는다(번호를 받은 것만 조회)
  // 글 없이 파일만 보냈으면 화면에 보이는 "보낸 파일: …"은 비서에게 보내지 않는다
  const ownText = (requestId, question) => (A.uploads(requestId)[0]?.alone ? '' : question);
  // 내용을 이미 지웠으면 보내지 않는다(글만 보내 다른 일이 되지 않게)
  const filesFor = (requestId) => { const f = A.uploadBytes(requestId); if (!f) throw new ItmaruError('assistant_outcome_unknown', { definite: true }); return f; };
  // F60 누가 쓴 글인지: 의뢰 글에서 남이 쓴 자리(origin.cuts)를 빼 참고 자료로 옮긴다. 머리말(방 안내)이 앞에 붙으므로 자리는 글 끝에서 잰다
  function marked(task, text, more = []) {
    const { cuts = [], len, by = 'owner', place = 'web', ...who } = task.origin; const shift = text.length - len; const references = []; let out = ''; let at = 0;
    if (shift >= 0) for (const c of cuts) { out += text.slice(at, shift + c.at) + t('assistants.see_reference'); at = shift + c.at + c.len; references.push({ author: c.author, by: c.by, text: text.slice(shift + c.at, at) }); }
    references.push(...more);
    const x = joined(A.link(task.linkId)?.userId); // 이은 계정: 사람과 방의 번호. 장소는 쓴 곳이 아니라 대화를 따른다(단체방 대화를 웹에서 이어 써도 그 방)
    if (x) {
      const group = A.conv(task.conversationId)?.kind === 'group' ? task.conversationId.split('_g')[1] : null;
      Object.assign(who, { room: group ? 'group' : who.room === 'group' ? 'direct' : who.room, authorRef: refOf(x.salt, 'person', by), roomRef: refOf(x.salt, 'room', group ? `g:${A.conv(task.conversationId).roomRef ?? group}` : place) });
    }
    // 참고 글을 쓴 비서를 알면 그 번호도(이은 계정만). 함께 부른 답이든 방에서 넘긴 답이든 같은 비서는 같은 번호다
    const refs = references.map(({ by: from, ...r }) => (x && from && r.author === 'agent' ? { ...r, authorRef: refOf(x.salt, 'agent', A.conv(from)?.linkId ?? from) } : r));
    return { text: out + text.slice(at), origin: { ...who, ...(refs.length ? { references: refs } : {}) } };
  }
  // 표시를 붙인 글이 거절되면 카드가 바뀐 것일 수 있다: 다시 보내지 않고 카드를 바로 다시 읽는다
  const post = (l, message) => forLink(l, (c, token) => via(c).sendMessage(l, token, message)).catch((e) => {
    if (message.origin && e instanceof ItmaruError && e.code === 'itmaru_rejected' && A.link(l.linkId)?.state === 'ready') A.saveLink(l.linkId, { nextAt: 0 });
    throw e;
  });
  async function sendStandard(l, requestId, { resend = true, again = false } = {}) {
    let task = A.task(requestId); const { conversationId } = task;
    if (task.participants.length && !task.sent.text) {
      if (store.markRunning(l.hostId, requestId)) notify(conversationId, { type: 'request', requestId, status: 'running' });
      if (!await gather(l, requestId, resend)) return null;
      task = A.task(requestId);
    }
    const conv = A.conv(conversationId); const turn = A.callTurn(requestId); // turn: 방에서 여럿을 부른 일의 한 차례(F70)
    if (typeof task.sent.text !== 'string') {
      const heard = task.steps.map((s) => ({ author: s.text ? 'agent' : 'automatic', by: s.linkId, text: `[${s.name}] ${s.text ? s.text.slice(0, 1500) + (s.text.length > 1500 ? t('assistants.cut') : '') : t('assistants.collab_none', { state: stateWord(s.state) })}` }));
      const { question } = task.sent; const m = task.origin && A.link(l.linkId)?.origin ? marked(task, question, [...heard, ...(turn?.refs ?? [])]) : null; // 카드에 밝힌 비서에게만
      let text = !heard.length ? m?.text ?? question : m ? t('assistants.collab_final_ref', { question: m.text }) : t('assistants.collab_final', { question, answers: heard.map((x) => x.text).join('\n\n') });
      if (turn && A.call(turn.callId)?.kind === 'each') text = [text, t('assistants.calls.rules')].filter(Boolean).join('\n\n');
      if (turn && m) fit(text, m.origin.references ?? []);
      const sent = { ...task.sent, text, ...(m ? { origin: m.origin } : {}), // 다시 보낼 때도 처음과 같은 표시
        at: heard.length ? Date.now() : task.sent.at, contextId: l.capabilities.multiTurn === 'unsupported' ? null : conv.contextId, taskId: pendingOf(conv, task) };
      A.setSent(requestId, sent); task = A.task(requestId);
    }
    const { text, contextId, taskId, origin } = task.sent; const files = filesFor(requestId);
    const once1 = (ctx) => post(l, { messageId: requestId, text, files, contextId: ctx, taskId, origin });
    // 잇마루는 큰 요청을 동시에 몇 건만 받는다. 429는 받지 않았다는 답이므로, 이은 계정이거나 파일이 있으면 기다리라는 만큼 기다렸다 같은 번호로 이어 보낸다
    const linked = Boolean(joined(l.userId));
    const send = async (ctx) => {
      for (const until = Date.now() + (linked ? T.askMaxMs + 10_000 : T.fileBusyMs); ;) {
        if (!['dispatching', 'running', 'unknown'].includes(A.request(requestId)?.status)) return null; // 그사이 그만 기다리기로 했다: 보내지 않는다
        if (A.task(requestId).sent?.busy) A.setSent(requestId, { ...A.task(requestId).sent, busy: undefined });
        try { return await once1(ctx); } catch (e) {
          const wait = Math.min(Math.max((e.retryAfter ?? 1) * 1000, T.pollMs), linked ? T.askMaxMs : 30_000);
          if ((!files.length && !linked) || !(e instanceof ItmaruError) || e.code !== 'itmaru_busy' || Date.now() + wait > until) throw e;
          if (!again) A.setSent(requestId, { ...A.task(requestId).sent, busy: true }); // 아직 받지 않은 일: 취소를 모르는 비서여도 멈출 수 있다
          if (!A.request(requestId)?.stopRequested) await sleep(requestId, wait);
          alive(); const cur = A.link(l.linkId); if (!cur || cur.state === 'removing') return null;
          if (!A.request(requestId)?.stopRequested) continue;
          if (again) throw turn ? new ItmaruError('assistant_outcome_unknown', { definite: true }) : e; // 앞서 보낸 것이 닿았는지 모른다
          report(l, requestId, { status: 'cancelled' }); return null; // 받지 않은 일이라 시작하지 않고 멈춘다
        }
      }
    };
    try { return await send(contextId); } catch (e) {
      // 이은 계정: 잇던 대화가 상대에 없으면(실행하지 않았다는 답) 새 대화로 한 번 보낸다
      if (linked && e instanceof ItmaruError && e.definite && e.code === 'assistant_task_gone' && contextId && !taskId) { A.clearContext(conversationId); A.setSent(requestId, { ...task.sent, contextId: null }); return send(null); }
      // 이어지는 대화를 받지 않는 비서(실행 전에 분명히 거절): 그렇게 적어 두고 새 대화로 한 번 보낸다
      if (!(e instanceof ItmaruError) || !e.definite || e.code !== 'assistant_unsupported_op' || !contextId || taskId || !std(cred(l.userId))) throw e;
      A.saveLink(l.linkId, { capabilities: { ...A.link(l.linkId).capabilities, multiTurn: 'unsupported' } }); A.setSent(requestId, { ...task.sent, contextId: null });
      return send(null);
    }
  }
  // 의뢰 글과 참고를 합쳐 잇마루가 받는 크기까지. 넘으면 다른 비서의 답을 앞부분만 남긴다
  function fit(text, refs) {
    let room = 20_000 - text.length - refs.filter((r) => r.author !== 'agent').reduce((n, r) => n + r.text.length, 0);
    for (const r of refs) if (r.author === 'agent') { const cut = t('assistants.cut'); if (r.text.length > room) r.text = r.text.slice(0, Math.max(room - cut.length, 1)).replace(/[\uD800-\uDBFF]$/, '') + cut; room -= r.text.length; }
  }
  async function gather(l, requestId, resend) {
    const task = A.task(requestId);
    const steps = task.steps.length ? task.steps : task.participants.map((id) => ({ linkId: id, name: A.link(id)?.name ?? '?', remoteId: null, state: 'submitted', text: '', ...(task.origin && A.link(id)?.origin ? { marked: true } : {}) }));
    if (!resend && task.steps.length) for (const s of steps) if (!s.remoteId && !DONE.has(s.state)) s.state = 'unknown';
    const put = () => A.setSteps(requestId, steps);
    put();
    const stopped = () => { const r = A.request(requestId); return r?.stopRequested === true || r?.status === 'abandoned'; };
    await Promise.all(steps.map(async (s, i) => {
      const beat = pacer(requestId); const eye = watcher(`${requestId}:${i}`);
      try { while (!DONE.has(s.state)) {
        const p = A.link(s.linkId);
        if (!available(p)) { s.state = s.remoteId ? 'unknown' : 'failed'; break; }
        if (stopped()) { if (s.remoteId) await forLink(p, (c, token) => via(c).cancelTask(p, token, s.remoteId)).catch(() => {}); s.state = 'canceled'; break; }
        try {
          const m = s.marked ? marked(task, task.sent.question) : { text: task.sent.question };
          const v = s.remoteId ? await forLink(p, (c, token) => via(c).getTask(p, token, s.remoteId))
            : await post(p, { messageId: `${requestId}_p${i + 1}`, text: t('assistants.collab_ask', { name: l.name, question: m.text }), files: filesFor(requestId), origin: m.origin });
          beat.ok(); s.remoteId = v.remoteId ?? s.remoteId; s.state = v.state;
          A.addNames(requestId, v.names); if (DONE.has(v.state)) { s.text = v.text; keepFiles(p, task, v); }
          put(); waitingFor(task, steps.some((x) => x.state === 'auth_required'));
        } catch (e) {
          if (!(e instanceof ItmaruError)) throw e;
          const misses = beat.miss(e);
          if (e.code === 'itmaru_unauthorized') { badCredential(p, null, e.token); s.state = s.remoteId ? 'unknown' : 'failed'; } else if (e.definite && !TRANSIENT.has(e.code)) s.state = s.remoteId ? 'unknown' : 'failed';
          else if (misses >= T.misses || (!s.remoteId && !dedupes(p, cred(l.userId)) && !e.definite)) s.state = 'unknown'; // 한 번 실행을 보장하지 않는 상대에게는 다시 보내지 않는다
        }
        alive(); put();
        if (!DONE.has(s.state)) { eye.start(p, s.remoteId, s.state); await eye.wait(beat); alive(); }
      } } finally { eye.stop(); }
    }));
    alive(); put(); waitingFor(task, false);
    const cur = A.link(l.linkId);
    if (!cur || cur.state === 'removing') return false;
    if (stopped()) { report(l, requestId, { status: 'cancelled' }); return false; }
    return true;
  }
  // 열쇠가 거절됨: 협업은 짝맺기 열쇠, 업무는 연결 열쇠
  const badCredential = (l, task, used) => {
    const c = cred(l.userId);
    if (!c) return;
    if (std(c) || isCollab(task, c)) return revoked(l.userId, used);
    const cur = A.link(l.linkId);
    if (tokenOf(l) === used && cur?.state === 'ready') A.saveLink(l.linkId, { state: 'checking', step: 'credential', seq: cur.seq + 1, nextAt: 0, tries: 0 });
  };

  // 보낸 응답을 잃었거나 다시 켰을 때: 다시 보내지 않고 그 번호의 업무가 있는지 묻는다
  async function recover(requestId) {
    let task = A.task(requestId);
    const l = task && A.link(task.linkId); const c = l && cred(l.userId);
    if (!l || l.state === 'removing') return;
    if (!c) { if (A.request(requestId)?.status !== 'unknown') unknown(l, requestId, 'itmaru_unreachable'); return; } // 다시 짝맺으면 조회로 정리
    let v;
    try {
      if (!task.remoteId && plain(task, c)) {
        // 표준에는 "이 번호를 받았나"를 묻는 길이 없다. 잇마루는 같은 번호·같은 글을 한 번만 실행하므로 같은 번호로 되묻는다.
        // 오래 지났거나 그 보장이 없는 상대면 뒤늦게 실행될 수 있어 되묻지 않고 사람이 확인하게 둔다.
        // 함께 부른 비서를 기다리던 중이면 맡은 비서에게는 아직 보내지 않았으므로, 얼마나 지났든 이어 간다.
        const resend = dedupes(l, c) && Boolean(task.sent) && Date.now() - task.sent.at <= T.resendMs; const gathering = task.participants.length > 0 && task.sent && !task.sent.text;
        if (A.request(requestId)?.stopRequested && A.callTurn(requestId)) throw new ItmaruError('assistant_outcome_unknown', { definite: true }); // 방에서 멈추라고 한 차례는 다시 보내지 않는다
        if (!resend && !gathering) throw new ItmaruError('assistant_outcome_unknown', { definite: true });
        if (gathering && A.request(requestId)?.status === 'unknown') { // 오래 기다릴 수 있으므로 결과 모름이 아니라 진행 중으로 보인다
          if (!A.reopen(requestId)) return;
          store.markRunning(l.hostId, requestId); notify(task.conversationId, { type: 'request', requestId, status: 'running' });
        }
        try { v = await sendStandard(l, requestId, { resend, again: true }); } catch (e) {
          if (!(e instanceof ItmaruError) || notYet(e)) throw e;
          throw new ItmaruError('assistant_outcome_unknown', { definite: true });
        }
        alive();
        if (!v) return;
        if (v.remoteId) A.setRemote(requestId, v.remoteId);
        task = A.task(requestId);
      } else if (!task.remoteId) {
        const f = await client.lookup(c.base, c.token, l.connectionId, requestId);
        alive();
        if (!f.found) { A.reopen(requestId); return failed(l, requestId, 'itmaru_not_sent'); }
        A.setRemote(requestId, f.remoteId); task = A.task(requestId);
      }
      v ??= await get(l, task, c);
      alive();
    } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      alive();
      if (e.code === 'itmaru_unauthorized') { if (task.remoteId) badCredential(l, task, e.token); else revoked(l.userId, e.token ?? c.token); }
      nextReconcile.set(requestId, { at: Date.now() + backoff(nextReconcile.get(requestId)?.n ?? 0), n: (nextReconcile.get(requestId)?.n ?? 0) + 1 });
      const st = A.request(requestId);
      const gone = ['assistant_task_gone', 'assistant_outcome_unknown'].includes(e.code);
      if (st?.status !== 'unknown') unknown(l, requestId, gone ? e.code : 'itmaru_unreachable');
      else if (gone && A.reopen(requestId)) unknown(l, requestId, e.code); // 업무가 사라져 더 물을 곳이 없음
      return;
    }
    nextReconcile.delete(requestId);
    const st = A.request(requestId);
    if (st?.status === 'abandoned' || (st?.status === 'unknown' && !A.reopen(requestId))) return; // 그사이 사람이 정리함
    store.markRunning(l.hostId, requestId);
    notify(task.conversationId, { type: 'request', requestId, status: 'running' });
    return follow(requestId, v);
  }

  async function follow(requestId, first) { const eye = watcher(requestId); try { return await followWith(requestId, first, eye); } finally { eye.stop(); } }
  async function followWith(requestId, first, eye) {
    let v = first; const beat = pacer(requestId); let cancelled = false;
    for (;;) {
      alive();
      const task = A.task(requestId); const l = task && A.link(task.linkId); const st = A.request(requestId);
      if (!l || l.state === 'removing' || !['dispatching', 'running'].includes(st?.status)) return;
      const c = cred(l.userId);
      if (v) {
        if (std(c)) waitingFor(task, v.state === 'auth_required');
        if (settle(l, task, v, st)) return;
        await approvals(l, task, v, c);
        alive();
      }
      if (st.stopRequested && !cancelled && task.remoteId && c && featureOf(l, 'cancel') !== 'unsupported') {
        cancelled = true;
        try {
          v = isCollab(task, c) ? await client.cancelCollab(c.base, c.token, task.remoteId) : await forLink(l, (x, token) => via(x).cancelTask(l, token, task.remoteId));
          if (!DONE.has(v.state)) refusedCancel(task); // 받았다고 하지만 아직 멈추지 않음
          continue;
        } catch (e) { if (!(e instanceof ItmaruError)) throw e; if (notYet(e)) cancelled = false; else refusedCancel(task); } // 멈출 수 없다고 하면 끝까지 지켜본다
      }
      const waiting = Object.values(A.task(requestId)?.approvals ?? {}).some((a) => !a.sent);
      if (c && std(c)) eye.start(l, task.remoteId, v?.state);
      await eye.wait(beat, waiting);
      alive();
      const c2 = cred(l.userId);
      if (!c2) return unknown(l, requestId, 'itmaru_unreachable');
      try { v = await get(l, task, c2); beat.ok(); } catch (e) {
        if (!(e instanceof ItmaruError)) throw e;
        alive(); v = null;
        if (e.code === 'itmaru_unauthorized') { badCredential(l, task, e.token); return unknown(l, requestId, 'itmaru_unreachable'); }
        if (e.definite && e.code !== 'itmaru_busy') return unknown(l, requestId, e.code);
        if (beat.miss(e) >= T.misses) return unknown(l, requestId, 'itmaru_unreachable'); // 닿으면 조회로 정리(toReconcile)
      }
    }
  }
  // 승인 대기 표시를 바꾸고 화면에 알린다
  const waitingFor = ({ requestId, conversationId }, on) => { if (A.setWaiting(requestId, on ? 'approval' : null)) notify(conversationId, { type: 'request', requestId, status: A.request(requestId)?.status }); };
  // 완료 즉시 알림(F52-g): 카드가 구독을 지원하면 일 하나에 하나를 열어 두고, 상태가 바뀌거나 닫히면 기다리던 조회를 깨운다. 알림은 신호일 뿐이고 결과는 언제나 조회가 정한다.
  // withToken을 지나지 않는다: 열쇠 교체가 열린 알림을 기다리지 않고, 알림의 거절(401)이 열쇠를 끊지 않게 한다.
  const streams = new Set();
  function watcher(key) {
    let stream = null; let live = false; let news = false; let last = null; let tries = 0; let nextTry = 0; let holding = false;
    const hit = () => { news = true; if (!holding) wakers.get(key)?.(); };
    async function open(l, token, remoteId, ac) {
      const at = Date.now(); let ask = 0; let heard = false;
      try {
        await client.standard.subscribe(l, token, remoteId, { signal: ac.signal, idleMs: T.subIdleMs, onState: (raw) => {
          if (ac.signal.aborted) return;
          heard = live = true; const s = raw === 'submitted' ? 'working' : raw;
          if (s !== last) { last = s; hit(); }
        } });
      } catch (e) { if (!(e instanceof ItmaruError)) throw e; ask = Math.min((e.retryAfter ?? 0) * 1000, T.askMaxMs); } finally { streams.delete(ac); }
      if (ac.signal.aborted) return;
      stream = null; live = false; tries = heard && Date.now() - at >= T.subGoodMs ? 0 : tries + 1;
      nextTry = Date.now() + Math.max(ask, tries ? backoff(tries - 1) : 0);
      hit(); // 어떻게 닫혔든 한 번 확인한다
    }
    return {
      start(l, remoteId, state) {
        if (stream || closed || !remoteId || !l.streaming || Date.now() < nextTry || secrets.get(nextKey(l.userId)) || !std(cred(l.userId))) return;
        last ??= state === 'submitted' || !state ? 'working' : state;
        const ac = stream = new AbortController(); streams.add(ac);
        open(l, tokenOf(l), remoteId, ac).catch((e) => log({ event: 'assistant_error', error: String(e?.message ?? e).slice(0, 80) }));
      },
      // 다음 조회까지 기다린다. 알림이 살아 있으면 예비 간격으로 늘리고, 바쁘다고 했거나 닿지 않은 뒤에는 알림이 와도 그 시간을 지킨다
      async wait(beat, waiting = false) {
        holding = beat.missed(); const ms = beat.next(waiting);
        if (!news || holding) await sleep(key, live && !waiting ? Math.max(ms, T.livePollMs) : ms);
        news = false; holding = false;
      },
      stop() { stream?.abort(); stream = null; live = false; },
    };
  }
  // 얼마 뒤에 다시 물을지(2026-12-24 신산님 "답변 속도"): 처음 3분은 1초마다, 그 뒤 15초까지 늘리고, 10분이 지나면 1분마다(다시 켜도 처음 보낸 시각부터).
  // 닿지 않거나 바쁘면 1초를 고집하지 않고 두 배씩 늘린다. 상대가 기다리라고 한 시간은 그대로 지킨다.
  function pacer(requestId) {
    let steady = T.pollMs; let misses = 0; let busy = 0; let asked = 0;
    return {
      ok() { misses = 0; }, missed: () => misses > 0,
      miss(e) {
        misses += 1; asked = Math.min((e.retryAfter ?? 0) * 1000, T.askMaxMs);
        if (e.code === 'itmaru_busy') busy = Math.min(Math.max(busy, T.pollMs) * 2, T.pollMaxMs); // 바쁘다고 한 뒤로는 이 일이 끝날 때까지 천천히
        return misses;
      },
      next(waiting = false) {
        const age = Date.now() - Date.parse(A.task(requestId)?.sentAt ?? '');
        if (age > T.quickMs) steady = Math.min(steady * 1.5, waiting ? T.pollMs * 2 : T.pollMaxMs);
        const gap = Math.max(age > T.slowAfterMs && !waiting ? T.slowPollMs : steady, busy, misses ? Math.min(T.pollMs * 2 ** misses, T.pollMaxMs) : 0, asked);
        asked = 0; return gap;
      },
    };
  }
  // 비서가 취소를 거절함 → 기다리기를 그만둘 수 있게 한다
  const refusedCancel = ({ requestId, conversationId }) => { alive(); if (A.setCancelRefused(requestId)) notify(conversationId, { type: 'request', requestId, status: 'running' }); };
  // 만든 파일을 적어 둔다(답이 끝났다고 알리기 전에). 비서의 주소가 아닌 곳의 파일은 받지 않는다
  const keepFiles = (l, task, v) => { if (v.state === 'completed' && v.files?.length) A.addFiles(task, l.linkId, v.files.map((f) => (f.url && new URL(f.url).origin !== new URL(l.a2aUrl).origin ? { ...f, url: null, reason: 'not_allowed' } : f))); };
  // 서로 주고받는 차례(F70): 답의 마지막 줄 [끝]·[질문]을 떼고 그 뜻을 먼저 적는다
  const MARK = /(?:^|\n)[ \t*_`>]*\[\s*(끝|질문|end|question)\s*\][ \t*_`.。]*\s*$/i;
  function turnMark(requestId, v, question) {
    const turn = A.callTurn(requestId); if (!turn || A.call(turn.callId)?.kind !== 'each') return v;
    const hit = MARK.exec(v.text ?? ''); const text = hit ? v.text.slice(0, hit.index).trimEnd() : v.text; const asks = question || /질문|question/i.test(hit?.[1] ?? '');
    if (asks || hit) A.markTurn(requestId, asks ? 'question' : 'end');
    if (hit && !asks && !text && !v.files?.length) A.tellTurn(turn.callId, turn.n, 'empty'); // 보일 것이 없다
    return { ...v, text, asks };
  }
  // 끝난 상태면 결과를 남기고 true
  function settle(l, task, v, st) {
    const { requestId, conversationId } = task;
    A.setContext(conversationId, v.contextId); A.addNames(requestId, v.names);
    if (std(cred(l.userId)) && ['failed', 'rejected', 'canceled'].includes(v.state)) A.setReason(requestId, reasonOf(v.note));
    for (const r of v.approvalResults) { const a = task.approvals[r.approvalId]; if (a) store.reportApprovalResult(l.hostId, a.id, { outcome: r.outcome }); }
    const question = v.state === 'input_required' && !v.approval;
    if (v.state === 'completed' || question) v = turnMark(requestId, v, question);
    if (v.state === 'completed' || question) {
      A.setPendingTask(conversationId, question && !isCollab(task, cred(l.userId)) ? v.remoteId : null, task.askedBy); // 되물음이면 다음 글을 같은 업무로
      keepFiles(l, task, v);
      report(l, requestId, { status: 'completed', answer: (question || v.asks) && !v.text ? t('assistants.question_lost') : answerOf(l, v, task) });
    } else if (v.state === 'failed') failed(l, requestId, 'assistant_failed');
    else if (v.state === 'rejected') failed(l, requestId, 'assistant_rejected');
    else if (v.state === 'canceled') { if (st.stopRequested) report(l, requestId, { status: 'cancelled' }); else failed(l, requestId, 'assistant_canceled'); } else if (v.state === 'unknown') unknown(l, requestId, 'assistant_outcome_unknown');
    else if (v.state === 'auth_required' && !v.approval && !std(cred(l.userId))) { failed(l, requestId, 'assistant_consent_needed'); A.saveLink(l.linkId, { nextAt: 0 }); } else return false;
    if (v.state !== 'input_required') A.setPendingTask(conversationId, null, task.askedBy);
    if (task.sent && A.task(requestId)) { A.setSent(requestId, null); A.setSteps(requestId, task.steps.map((s) => ({ ...s, text: '' }))); }
    return true;
  }
  // 비서가 물은 승인을 이어온 승인 카드로, 사람의 결정을 잇마루로
  async function approvals(l, task, v, c) {
    const map = task.approvals;
    const a = v.approval;
    if (a && !map[a.approvalId]) {
      const r = store.addApproval(l.hostId, { requestId: task.requestId, kind: 'other', summary: [a.summary, a.target].filter(Boolean).join(' · '), cwd: null, itemId: a.approvalId });
      if (r.http === 201) { map[a.approvalId] = { id: r.approvalId, sent: false }; A.setApprovals(task.requestId, map); notify(task.conversationId, { type: 'approval', approvalId: r.approvalId, status: 'pending' }); }
    }
    for (const [remote, x] of Object.entries(map)) {
      if (x.sent || !c) continue;
      const cur = store.approvalStatus(x.id, { ttlMs: approvalTtl() });
      if (!cur || cur.status === 'pending') continue;
      try { await client.decide(c.base, c.token, { connectionId: l.connectionId, kind: task.kind, remoteId: task.remoteId, approvalId: remote, decision: cur.status === 'allowed' ? 'allow' : 'deny' }); } catch (e) {
        if (!(e instanceof ItmaruError)) throw e;
        if (notYet(e)) continue; // 같은 결정을 다음 차례에 다시 알린다(두 번 닿아도 같은 결과)
      }
      alive();
      if (cur.status === 'allowed') store.markApprovalPicked(x.id);
      x.sent = true; A.setApprovals(task.requestId, map);
    }
  }

  let swept = 0;
  function tick() {
    if (closed) return;
    const now = Date.now();
    if (now - swept >= T.sweepMs) { swept = now; A.sweepUploads(now - 3600_000); }
    for (const id of store.expireWaits(new Date(now - T.abandonMs).toISOString())) { nextReconcile.delete(id); poke(id); notify(store.requestConversation(id), { type: 'request', requestId: id, status: 'abandoned' }); log({ event: 'assistant_request', status: 'abandoned', code: 'assistant_wait_expired' }); }
    for (const a of A.accounts()) if (a.state === 'pairing' && a.nextAt <= now) once(`acct:${a.userId}`, () => pollAccount(a));
    for (const a of A.accounts()) if ((settleAt.get(a.userId)?.at ?? 0) <= now && secrets.get(nextKey(a.userId))) once(`swap:${a.userId}`, async () => { if (!(await finishKey(a.userId))) { const tries = settleAt.get(a.userId)?.tries ?? 0; settleAt.set(a.userId, { at: Date.now() + backoff(tries), tries: tries + 1 }); } });
    for (const u of joins.due(now)) once(`join:${u}`, () => joins.run(u));
    for (const a of A.accounts()) if (renewDue(a.userId, now)) { renewAt.set(a.userId, now + T.renewRetryMs); once(`renew:${a.userId}`, () => rotateKey(a.userId, randomUUID())); }
    for (const l of A.links()) {
      if (waits(l)) catalog(l.userId);
      if (l.state !== 'failed' && l.nextAt <= now) once(`link:${l.linkId}`, () => advance(l.linkId));
      if (l.state !== 'removing' && !available(l)) store.failQueued(l.hostId, 'assistant_not_ready');
      if (l.state === 'removing' || !cred(l.userId)) continue;
      if (available(l)) for (let job = store.claim(l.hostId); job; job = store.claim(l.hostId)) { const j = job; once(`req:${j.requestId}`, () => runJob(l, j)); }
      if (tokenOf(l)) for (const id of A.toReconcile(l.linkId)) if ((nextReconcile.get(id)?.at ?? 0) <= now) once(`req:${id}`, () => recover(id));
    }
    for (const m of store.takeMoved()) notify(m.conversationId, { type: 'request', requestId: m.requestId, status: m.status });
    for (const name of starts.due(now)) once(name, () => starts.check(name));
    // 짝을 끊을 때 잇마루에 닿지 않았던 열쇠: 닿을 때까지 무효로 만들기를 다시 한다
    for (const o of orphans.list()) if (o.at <= now) once(`orphan:${o.id}`, () => dropOrphan(o));
  }
  const orphans = {
    list: () => secrets.get('orphans') ?? [],
    save: (list) => (list.length ? secrets.set('orphans', list) : secrets.drop('orphans')),
  };
  async function dropOrphan(o) {
    let done = true;
    try { await (o.link ? client.standard.endLink(o.base, o.token) : client.unpair(o.base, o.token)); } catch (e) { if (!(e instanceof ItmaruError)) throw e; done = e.definite && e.code !== 'itmaru_busy'; }
    alive();
    orphans.save(done ? orphans.list().filter((x) => x.id !== o.id) : orphans.list().map((x) => (x.id === o.id ? { ...x, n: x.n + 1, at: Date.now() + backoff(x.n) } : x)));
  }
  for (const l of A.links()) if (std(cred(l.userId))) secrets.drop(linkKey(l.linkId)); // 예전 판이 연결마다 남긴 사본
  joins.sweep();
  const timer = setInterval(tick, T.tickMs); timer.unref?.();
  // F61: 비서 앱에서 허용이 끝남 → 연결이 없으면 만들고, 못 했던 것은 다시 한다. 쓰던 연결은 그대로 둔다
  const starts = createStarts({ secrets, client, timing: T, onError: (e) => log({ event: 'assistant_error', error: String(e?.message ?? e).slice(0, 80) }), onJoined: async (userId, assistant) => {
    if (closed) return;
    const l = linkNamed(userId, assistant); log({ event: 'assistant_app', assistant, state: 'joined' });
    if (!l) await self.connect(userId, assistant); else if (l.state === 'failed') await self.retry(userId, l.linkId);
  } });
  const own = (userId, linkId) => { const l = A.link(linkId); return l && l.userId === userId ? l : null; };

  const self = {
    // 보낼 수 없는 까닭: 열쇠가 끊겼으면 관리자에게 알리라고 한다
    notReady(hostId) { const l = A.link(String(hostId).slice(HOST_PREFIX.length)); const a = l && A.account(l.userId); return a?.state === 'revoked' && ['itmaru_key_revoked', 'itmaru_link_lost'].includes(a.error) ? a.error : 'assistant_not_ready'; },
    expected(hostId) { const l = A.link(String(hostId).slice(HOST_PREFIX.length)); const s = l?.grade?.expectedWaitSeconds; return s ? { expectedWaitSeconds: s, assistantName: l.name } : {}; },
    joined, callNames, tick, poke, pokeAll, recheck: (requestId) => { nextReconcile.delete(requestId); poke(requestId); setImmediate(tick); }, available: (hostId) => available(A.link(String(hostId).slice(HOST_PREFIX.length))), isAssistantHost, startAccount, useKey, createKey, activateKey, rotateKey, finishKey, keyState, idle, baseUrl, publicOrigin,
    // 이 대화를 이 메신저 방에서 볼 때 붙는 정보(부르는 이름·방 종류)
    roomView(principal, conversationId) {
      const g = principal.room ? A.roomGrant(principal.room, conversationId) : null; const l = g && A.link(g.linkId);
      return l ? { name: l.name, callNames: callNames(l), kind: g.kind, grantId: g.grantId } : null;
    },
    // 메신저가 "이 글은 내가 받을 것이 아니다"를 가리는 데만 쓴다: 이 방에 더한 비서의 부르는 이름과 대화 번호
    reserved: (roomKey) => A.roomLinks(roomKey).map((l) => ({ callNames: callNames(l), conversationIds: A.convsOf(l.linkId) })),
    // 잇마루와 직접 잇기: 열 주소를 내고, 돌아온 답으로 마무리한다. 열쇠로 이미 이은 계정은 그대로 둔다(F69까지)
    async linkStart(userId, login) { return cred(userId) && !joined(userId) ? { http: 409, code: 'itmaru_already_paired' } : joins.start(userId, { login, base: baseUrl(), origin: publicOrigin() }); },
    async linkFinish(userId, login, b) { return cred(userId) && !joined(userId) ? { http: 409, code: 'itmaru_already_paired' } : joins.finish(userId, { login, state: b.state, code: b.code, iss: b.iss, error: b.error }); },
    // 접수된 질문에 비서 정보를 붙이고 바로 보낸다
    accepted(requestId, conversationId, { participants = [], room = null, askedBy = null, origin = null } = {}) {
      const l = A.linkOf(conversationId);
      A.addTask({ requestId, linkId: l.linkId, conversationId, participants, askedBy, origin });
      if (room) A.addDelivery(requestId, conversationId, room);
      setImmediate(tick);
    },
    // 파일을 받는 비서인가 / 이 종류들을 모두 받는가(F52-k). 보낼 수 있으면 null, 아니면 까닭
    takesFiles: (hostId) => Boolean(A.link(String(hostId).slice(HOST_PREFIX.length))?.inputModes?.length),
    refusesFiles(hostId, types, participants = []) {
      const links = [A.link(String(hostId).slice(HOST_PREFIX.length)), ...participants.map((id) => A.link(id))];
      if (links.some((l) => !l?.inputModes?.length) || (participants.length && !std(cred(links[0].userId)))) return 'assistant_no_files';
      return types.every((x) => links.every((l) => takesType(l.inputModes, x))) ? null : 'assistant_file_type';
    },
    // 함께 부른 비서들(대화 ID) → 연결 ID. 하나라도 이 자리에서 쓸 수 없으면 null
    participants(principal, conversationId, list) {
      const visible = store.conversations(principal);
      const ids = [...new Set((Array.isArray(list) ? list : []).map(String))].filter((id) => id !== conversationId);
      const links = ids.map((id) => (visible.some((c) => c.conversationId === id && isAssistant(c)) ? A.linkOf(id) : null));
      return links.every(available) && links.length <= 4 ? [...new Set(links.map((l) => l.linkId))] : null;
    },
    async connect(userId, assistant) {
      if (!ASSISTANTS.includes(assistant) && !catalog(userId)?.some((x) => x.assistant === assistant)) return { http: 404, code: 'not_found' };
      const item = catalog(userId)?.find((x) => x.assistant === assistant);
      if (item?.status === 'unsupported') return { http: 422, code: 'assistant_unsupported' };
      if (A.links(userId).some((l) => l.assistant === assistant)) return { http: 409, code: 'assistant_exists' };
      const n = ASSISTANTS.includes(assistant) ? names(assistant) : { name: item.name ?? assistant, callName: [normalizeCallName(item.name ?? assistant)].filter((n) => validCallName(n) && !roomWord(n)).join(',') };
      const l = A.addLink({ userId, assistant, ...n }); setSkipped(userId, skipped(userId).filter((id) => id !== assistant));
      if (!paired(userId)) await startAccount(userId);
      setImmediate(tick);
      return { http: 201, link: l };
    },
    // 읽어 온 비서를 한 번에: 화면에서 고른 것을 모두 연결한다. 이미 있는 연결은 그대로 둔다
    // 고르지 않은 것·해제한 것은 적어 두어 다음에 미리 골라 두지 않는다
    async connectAll(userId, list, skip) {
      if (Array.isArray(skip)) setSkipped(userId, [...skipped(userId), ...skip.map(String).filter((id) => id.length <= 60).slice(0, 50)]);
      const ids = [...new Set((Array.isArray(list) ? list : []).map(String))].slice(0, 50); const results = [];
      for (const id of ids) { const r = await this.connect(userId, id); results.push({ assistant: id, ok: r.http === 201 || r.code === 'assistant_exists', error: r.http === 201 || r.code === 'assistant_exists' ? null : r.code }); }
      return ids.length ? { http: 200, results } : { http: 400, code: 'not_found' };
    },
    // 화면에 내기 전에 밖에 물어볼 것들. 늦으면 기다리지 않고 아는 대로 낸다
    async freshApps(userId) {
      let timer; const look = cred(userId) || !publicOrigin() ? null : joins.supported(baseUrl());
      await Promise.all([joined(userId) ? null : starts.fresh(userId, ASSISTANTS), look && Promise.race([look, new Promise((r) => { timer = setTimeout(r, T.startPeekMs); })])]); clearTimeout(timer);
    },
    registerStart(userId, assistant, url) {
      const base = validBaseUrl(url); return ASSISTANTS.includes(assistant) && base ? starts.register(userId, assistant, base) : { http: 400, code: 'bad_request' };
    },
    // 비서 앱과 잇기: { url } = 주인이 열 허용 창, { connected } = 이미 이어져 있어 바로 연결함
    async start(userId, assistant) {
      if (!ASSISTANTS.includes(assistant) || !starts.view(userId, assistant)) return { http: 404, code: 'not_found' };
      if (!paired(userId) || joined(userId)) return { http: 409, code: 'assistant_not_ready' }; // 이은 계정의 비서는 잇마루에서 연결한다
      return starts.open(userId, assistant, [...String(who(userId)).replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 80).join(''));
    },
    async retry(userId, linkId) {
      const l = own(userId, linkId);
      if (!l) return { http: 404, code: 'not_found' };
      if (l.state !== 'failed') return { http: 409, code: 'assistant_not_failed' };
      if (!paired(userId)) await startAccount(userId);
      const c = cred(userId);
      if (c && l.connectionId && l.error === 'assistant_setup_failed') { try { await via(c).retry(c.base, c.token, l.connectionId); } catch (e) { if (!(e instanceof ItmaruError)) throw e; if (e.code !== 'assistant_closed') return { http: 502, code: e.code }; } }
      A.saveLink(linkId, { state: 'connecting', step: c && !std(c) && l.capabilities && l.step !== 'account' ? 'register' : 'account', error: null, verifyId: null, verifyTask: null, verifyContext: null, nextAt: 0, tries: 0 });
      catalogs.delete(userId);
      setImmediate(tick);
      return { http: 200 };
    },
    async saveSettings(userId, linkId, b) {
      const l = own(userId, linkId);
      if (!l || l.state === 'removing') return { http: 404, code: 'not_found' };
      const next = { ...l.settings };
      if (b.groupContext !== undefined) { if (!['separate', 'shared'].includes(b.groupContext)) return { http: 400, code: 'bad_settings' }; if (b.groupContext === 'shared' && joined(userId)) return { http: 409, code: 'bad_settings' }; next.groupContext = b.groupContext; }
      if (b.groupTold === true) next.groupTold = true;
      if (b.maxSteps !== undefined) { if (!Number.isInteger(b.maxSteps) || b.maxSteps < 1 || b.maxSteps > 20) return { http: 400, code: 'bad_settings' }; next.maxSteps = b.maxSteps; }
      let callName = l.callName;
      if (b.callNames !== undefined) {
        const list = [...new Set((Array.isArray(b.callNames) ? b.callNames : []).map(normalizeCallName))];
        if (!list.length || list.length > 5 || !list.every(validCallName)) return { http: 400, code: 'bad_call_name' };
        if (list.some((n) => roomWord(n) && !callNames(l).includes(n))) return { http: 400, code: 'call_name_reserved' };
        if (A.links(userId).some((x) => x.linkId !== linkId && callNames(x).some((n) => list.includes(n)))) return { http: 409, code: 'call_name_taken' };
        callName = list.join(',');
      }
      if (b.remoteSettings !== undefined) {
        const c = cred(userId);
        if (!c || !l.connectionId) return { http: 409, code: 'assistant_not_ready' };
        const defs = catalog(userId)?.find((x) => x.assistant === l.assistant)?.settings ?? [];
        const ok = b.remoteSettings && typeof b.remoteSettings === 'object' && Object.entries(b.remoteSettings).every(([k, v]) => { const d = defs.find((x) => x['key'] === k); return d && (d.type === 'boolean' ? typeof v === 'boolean' : typeof v === 'string' && v.length <= 500 && (d.type !== 'select' || d.options.some((o) => o.value === v))); });
        if (!ok) return { http: 400, code: 'bad_settings' };
        try { const r = await client.saveSettings(c.base, c.token, l.connectionId, { ...l.remoteSettings, ...b.remoteSettings }); A.saveLink(linkId, { remoteSettings: r.settings }); } catch (e) { if (!(e instanceof ItmaruError)) throw e; return { http: 502, code: e.code }; }
      }
      A.saveLink(linkId, { settings: next, callName });
      if (next.groupContext !== l.settings.groupContext) regroup(linkId);
      return { http: 200 };
    },
    disconnect(userId, linkId) {
      const l = own(userId, linkId);
      if (!l) return { http: 404, code: 'not_found' };
      starts.stop(userId, l.assistant);
      if (l.state !== 'removing') { A.blockLink(linkId); setSkipped(userId, [...skipped(userId), l.assistant]); A.saveLink(linkId, { state: 'removing', step: 'removing', error: null, nextAt: 0, tries: 0 }); }
      setImmediate(tick);
      return { http: 202 };
    },
    // 잇마루와 연결 끊기(모든 비서 해제). 여기서는 바로 지우고, 잇마루의 열쇠는 닿을 때까지 무효로 만든다.
    unpair(userId, { gone = false } = {}) {
      if (gone) starts.forget(userId, ASSISTANTS); else starts.stop(userId); // 시작 열쇠는 연결기의 것이라 사람을 지울 때만 지운다
      const c = cred(userId); joins.cancel(userId);
      if (c?.link) { retire(c); const n = secrets.get(nextKey(userId)); if (n?.sent) retire(n); } // 바꾸던 새 열쇠도
      if (c && !std(c)) orphans.save([...orphans.list(), { id: randomUUID().slice(0, 8), ...c, n: 0, at: 0 }]);
      setSkipped(userId, []);
      for (const l of A.links(userId)) { A.blockLink(l.linkId); secrets.drop(linkKey(l.linkId)); A.purgeLink(l.linkId); }
      secrets.drop(acctKey(userId), pairKey(userId), madeKey(userId), nextKey(userId)); A.dropAccount(userId); catalogs.delete(userId);
      setImmediate(tick);
    },
    names: (userId) => A.links(userId).filter((l) => l.state !== 'removing').map((l) => ({ assistant: l.assistant, name: l.name, ready: l.state === 'ready' })),
    canTalk: (userId, assistant) => assistant === '' || Boolean(linkNamed(userId, assistant)),
    // 이 봇의 1:1에서 이야기하는 상대: 비서, ''(이어온 대화), '*'(여러 비서)
    botAssistant(userId, bot) {
      const chosen = talk(userId)[botKey(bot)]; if (chosen !== undefined) return chosen && linkNamed(userId, chosen) ? chosen : '';
      const now = [...new Set(dmRooms(userId, bot).flatMap((r) => A.roomLinks(r.roomKey)).filter((l) => l.userId === userId).map((l) => l.assistant))];
      return now.length > 1 ? '*' : now[0] ?? sameName(userId, bot)?.assistant ?? '';
    },
    setBotAssistant(userId, bot, assistant, moved = false) {
      const l = assistant ? linkNamed(userId, assistant) : null; if (assistant && !l) return { http: 404, code: 'not_found' };
      const rooms = dmRooms(userId, bot); const before = this.botAssistant(userId, bot);
      setTalk(userId, bot, assistant);
      if (l && assistant !== before) A.clearRoomOffs(userId, `${botKey(bot)}:`, l.assistant); // 상대를 직접 골랐으면 뺐던 방에도 다시 더한다. 같은 값을 다시 저장한 것은 고른 것이 아니다
      for (const r of rooms) for (const x of A.roomLinks(r.roomKey)) if (x.userId === userId && (moved || x.linkId !== l?.linkId)) { A.removeRoom(x.linkId, r.roomKey); if (!moved) A.setRoomOff(userId, r.roomKey, x.assistant, true); }
      // 내 계정을 바꿨으면 전 계정의 1:1 방은 더는 내 방이 아니다. 새 계정의 방은 첫 글을 쓸 때 더한다(autoRoom)
      if (moved) { A.forgetDms(userId, bot.platform, bot.botId); return { http: 200 }; }
      if (l?.state === 'ready') for (const r of rooms) if (!A.roomLinks(r.roomKey).some((x) => x.linkId === l.linkId) && !A.roomOff(userId, r.roomKey, l.assistant)) A.addRoom(l, r);
      return { http: 200 };
    },
    // 봇의 1:1 방은 주인이 처음 글을 쓸 때, 단체방은 주인이 봇이나 비서를 부를 때 저절로 더한다: 웹에서 고른 비서, 고르지 않았으면 비서 이름으로 만든 봇(봇 ID·이름·부르는 이름이 같음)의 그 비서. 웹에서 뺀 방은 직접 다시 더할 때까지 더하지 않는다(assistant_room_offs, 지워지지 않음).
    autoRoom(userId, roomKey, bot) {
      const l = autoLink(userId, roomKey, bot); return Boolean(l) && putRoom(userId, l.linkId, roomKey).http === 200;
    },
    // 단체방에서 부르면 저절로 더해질 비서의 부르는 이름(없으면 빈 목록)
    autoNames(userId, roomKey, bot) { const l = autoLink(userId, roomKey, bot); return l?.state === 'ready' ? callNames(l) : []; },
    // 메신저로 나가는 응답: 다른 사람이 있는 방이면 파일에 관한 것을 모두 뺀다
    forRoom: createFilePrivacy({ A, t }).forRoom,
    // 파일 하나의 본문을 잇마루에서 받는다. 이어온에는 저장하지 않는다
    async openFile(f, signal) {
      const l = A.link(f.linkId); if (!available(l)) return { http: 409, code: 'assistant_not_ready' };
      try { return { http: 200, body: await forLink(l, (c, token) => client.download(l, token, f, { signal, maxMs: T.fileMaxMs })) }; } catch (e) {
        if (!(e instanceof ItmaruError)) throw e;
        return e.code === 'assistant_file_gone' ? { http: 404, code: e.code } : { http: 503, code: 'itmaru_unreachable', retryAfter: e.retryAfter };
      }
    },
    setRoom(userId, linkId, roomKey, on) {
      const l = own(userId, linkId);
      if (!l || l.state === 'removing') return { http: 404, code: 'not_found' };
      const [platform, botId] = roomKey.split(':'); const bot = { platform, botId }; const dm = A.knownRoom(userId, roomKey)?.kind === 'dm';
      if (!on) { if (!A.removeRoom(linkId, roomKey)) return { http: 404, code: 'not_found' }; A.setRoomOff(userId, roomKey, l.assistant, true); if (dm) followRooms(userId, bot); return { http: 200 }; }
      const r = putRoom(userId, linkId, roomKey); if (r.http === 200) A.setRoomOff(userId, roomKey, l.assistant, false); if (r.http === 200 && dm) followRooms(userId, bot); return r;
    },
    // 이 방에서 더 허용할 사람(F52). 끄기는 언제나, 켜기는 카드가 "주인이 아닌 사람의 의뢰"를 확인했다고 밝힌 비서만
    setGuest(userId, linkId, roomKey, senderId, on, invitable) {
      const l = own(userId, linkId);
      if (!l || l.state === 'removing') return { http: 404, code: 'not_found' };
      if (!on) { A.setGuest(roomKey, linkId, senderId, false); return { http: 200 }; }
      const g = A.roomsOf(linkId).find((r) => r.roomKey === roomKey);
      if (!g) return { http: 404, code: 'unknown_room' };
      if (joined(userId)) return { http: 409, code: 'assistant_others_unsupported' };
      if (!guestRoom(A, g)) return { http: 409, code: 'guest_group_only' };
      if (featureOf(l, 'others') !== 'confirmed') return { http: 409, code: 'assistant_others_unsupported' };
      if (!invitable()) return { http: 400, code: 'guest_not_allowed' };
      A.setGuest(roomKey, linkId, senderId, true); return { http: 200 };
    },
    view(userId, { people = () => [] } = {}) {
      const named = (roomKey) => (senderId) => ({ senderId, name: A.personName(roomKey, senderId) });
      const list = catalog(userId); const acc = A.account(userId); const links = A.links(userId);
      const ids = [...new Set([...ASSISTANTS, ...(list ?? []).map((x) => x.assistant), ...links.map((l) => l.assistant)])];
      const on = Boolean(joined(userId)); const origin = publicOrigin();
      return {
        account: { link: { can: !cred(userId) && Boolean(origin) && joins.known(baseUrl()) && !joins.busy(userId), on, busy: joins.busy(userId), origin, manage: `${cred(userId)?.base ?? baseUrl()}/my/assistants` }, steps: has(cred(userId), 'collaborations'), mode: paired(userId) ? cred(userId).mode ?? 'api' : acc?.mode ?? null, state: paired(userId) ? 'paired' : acc ? (acc.state === 'paired' ? 'revoked' : acc.state) : 'none', approveUrl: acc?.approveUrl ?? null, userCode: acc?.userCode ?? null, organization: acc?.organization ?? null, account: acc?.account ?? null, keyEvent: A.keyEvent(userId), error: acc?.error ?? catalogs.get(userId)?.error ?? null },
        assistants: ids.map((id) => {
          const item = list?.find((x) => x.assistant === id); const l = links.find((x) => x.assistant === id);
          const grade = l?.grade?.features ? l.grade : item?.grade ?? null; const open = !on && featureOf({ grade }, 'others') === 'confirmed';
          // 파일은 오간 기록으로 보인다. A2A는 파일이 되는지 알려 주지 않으므로 기록이 없으면 아직 모르는 것이다(예전 연결에 "안 됨"으로 저장된 값도 여기서 바로잡힌다)
          const files = l && A.filesSeen(l.linkId) ? 'verified' : std(cred(userId)) && (item || l) ? 'unverified' : null;
          return { assistant: id, app: !on && ASSISTANTS.includes(id) ? starts.view(userId, id) : null, picked: !l && item?.status === 'available' && !skipped(userId).includes(id), grade, checkRequests: cred(userId) && !std(cred(userId)) ? 1 : 0, name: l?.name ?? (ASSISTANTS.includes(id) ? t(`assistants.name.${id}`) : item?.name ?? id), status: item?.status ?? (list ? 'unsupported' : 'unknown'), reason: item?.reason ?? (list && !item && std(cred(userId)) ? t('assistants.not_registered') : null),
            path: item?.path ?? l?.path ?? null, capabilities: { ...item?.capabilities, ...l?.capabilities, ...(files ? { files } : {}) }, settings: item?.settings ?? [],
            link: l ? { linkId: l.linkId, state: l.state === 'ready' && !available(l) ? 'paused' : l.state, step: l.step, error: l.error, consentUrl: l.consentUrl, verifiedAt: l.verifiedAt, callNames: callNames(l), ...(on ? { roomWords: callNames(l).filter(roomWord) } : {}), /* 전부터 이름으로 쓰던 "모두"·"서로": 바꾸라고 알린다 */
              ...l.settings, groupNote: on && !l.settings.groupTold && A.roomsOf(l.linkId).some((g) => g.kind === 'group'), originalConversation: Boolean(l.primaryContext), remoteSettings: l.remoteSettings, conversationId: l.state === 'ready' ? A.primaryConv(l.linkId) : null, rooms: A.roomsOf(l.linkId).map((g) => { const guests = A.guests(g.roomKey, l.linkId); return { roomKey: g.roomKey, kind: g.kind, title: g.title, guests: guests.map(named(g.roomKey)), people: open && guestRoom(A, g) ? people(g.roomKey).filter((x) => !guests.includes(x)).map(named(g.roomKey)) : [] }; }) } : null };
        }),
        rooms: A.knownRooms(userId).filter((r) => r.byOwner),
        talks: on ? A.talkPlaces(userId) : [], // 비서가 둘 이상 있는 방과 주고받는 횟수(F70)
      };
    },
    close() { closed = true; clearInterval(timer); for (const ac of streams) ac.abort(); pokeAll(); },
  };
  return self;
}
