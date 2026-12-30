// 잇마루 호출. 길은 둘: 연결 관리 API(계약 docs/handoff/ITMARU_API_CONTRACT.md)와, 그 API 없이 A2A 1.0 표준만(standard).
// 업무 의뢰·조회·멈추기는 두 길 모두 A2A 표준이다. 받은 값은 모양을 검사한 것만 쓴다. 질문·답·열쇠는 기록하지 않는다.
// definite: 잇마루가 "실행하지 않음"을 분명히 한 거절. false면 닿았는지 모르므로 다시 보내지 않고 조회한다.
import { fileModes } from './upload-types.mjs';

export class ItmaruError extends Error {
  constructor(code, { definite = false, retryAfter = null } = {}) { super(code); this.code = code; this.definite = definite; this.retryAfter = retryAfter; }
}
const MAX_BODY = 1024 * 1024;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const CAP = new Set(['verified', 'unverified', 'unsupported']);
const CONNECTION_STATES = ['provisioning', 'needs_consent', 'ready', 'failed', 'suspended', 'removed'];
const id = (v) => (typeof v === 'string' && /^[\w.:-]{1,200}$/.test(v) ? v : null);
const text = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const enc = encodeURIComponent;
const dateOf = (v) => (typeof v === 'string' && v.length <= 40 && Date.parse(v) ? new Date(v).toISOString() : null);

// 바탕 주소: https만(이 PC 안 주소는 http도). 경로·계정·물음표는 받지 않는다.
export function validBaseUrl(raw) {
  let u; try { u = new URL(String(raw ?? '').trim()); } catch { return null; }
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') return null;
  return u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname)) ? u.origin : null;
}
const sameOrigin = (raw, base) => { try { return new URL(raw).origin === base ? String(raw) : null; } catch { return null; } };
const webUrl = (raw) => { try { const u = new URL(raw); return u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname)) ? u.href : null; } catch { return null; } };

// 카드의 선택 확장 "비서 등급"(잇마루 연결기가 정함). 모르는 값·형식이 틀린 값은 버리고 null로 둔다 — 부르는 쪽은 null을 "확인 안 됨"으로 본다.
const GRADE_URI = 'https://itmaru.sinsan.kr/a2a/extensions/assistant-grade/v1';
export function gradeOf(card) {
  const list = card?.capabilities?.extensions; const x = (Array.isArray(list) ? list : []).find((e) => e?.uri === GRADE_URI)?.params;
  if (!x || typeof x !== 'object') return null;
  const rows = (Array.isArray(x.features) ? x.features : []).slice(0, 50).filter((v) => text(v?.name, 100));
  const once = (v) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(v) && rows.filter((o) => o.id === v).length === 1; // 같은 id가 둘이면 어느 쪽도 믿지 않는다
  const features = rows.map((v) => ({ id: once(v.id) ? v.id : null, name: text(v.name, 100), state: ['confirmed', 'unverified', 'unsupported'].includes(v.state) ? v.state : 'unverified', reason: text(v.reason, 500) }));
  const grade = ['checking', 'realtime', 'delayed', 'unsupported'].includes(x.grade) ? x.grade : null;
  if (!grade && !features.length) return null;
  return { grade, expectedWaitSeconds: Number.isInteger(x.expectedWaitSeconds) && x.expectedWaitSeconds > 0 && x.expectedWaitSeconds <= 2_592_000 ? x.expectedWaitSeconds : null,
    measuredAt: typeof x.measuredAt === 'string' && x.measuredAt.length <= 40 && Date.parse(x.measuredAt) ? x.measuredAt : null, reason: text(x.reason, 500), features };
}

// 카드의 선택 확장 "누가 쓴 글인지"(F60). 카드에 있을 때만 메시지에 붙인다 — 밝히지 않은 비서에게 붙이면 거절된다
const ORIGIN_URI = 'https://itmaru.sinsan.kr/a2a/extensions/message-origin/v1';
const takesOrigin = (card) => { const list = card?.capabilities?.extensions; return Array.isArray(list) && list.some((e) => e?.uri === ORIGIN_URI); };

const caps = (c) => Object.fromEntries(Object.entries(c && typeof c === 'object' ? c : {}).filter(([k, v]) => /^\w{1,40}$/.test(k) && CAP.has(v)).slice(0, 30));
const settingDef = ({ key, label, type, options, default: value }) => ({ key, label: text(label, 60) ?? key, type, default: value ?? null,
  ...(type === 'select' ? { options: (Array.isArray(options) ? options : []).slice(0, 20).map((o) => ({ value: String(o.value), label: text(o.label, 60) ?? String(o.value) })) } : {}) });
const settingDefs = (list) => (Array.isArray(list) ? list : []).filter((d) => d && /^\w{1,40}$/.test(d['key'] ?? '') && ['select', 'boolean', 'text'].includes(d.type)).slice(0, 20).map(settingDef);

function connection(base, c) {
  const connectionId = id(c?.connectionId);
  if (!connectionId || !CONNECTION_STATES.includes(c.state)) throw new ItmaruError('itmaru_bad_response');
  const a2aUrl = c.a2aUrl ? sameOrigin(c.a2aUrl, base) : null;
  if (c.state === 'ready' && !a2aUrl) throw new ItmaruError('itmaru_bad_response', { definite: true }); // 열쇠를 다른 곳으로 보내지 않는다
  return { connectionId, state: c.state, consentUrl: c.consentUrl ? webUrl(c.consentUrl) : null, a2aUrl, primaryContextId: id(c.primaryContextId),
    capabilities: caps(c.capabilities), settings: c.settings && typeof c.settings === 'object' ? c.settings : {} };
}

// --- A2A 응답을 이어온이 쓰는 모양으로: { remoteId, contextId, state, text, approval, approvalResults, steps } ---
// 파일 이름: 경로·제어 문자·글자 방향 바꾸기를 빼고 확장자를 남겨 줄인다
export function fileName(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/\p{C}/gu, '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(s)?.[0] ?? ''; return [...s.slice(0, s.length - ext.length)].slice(0, 100).join('') + ext || 'file';
}
const LOST_FILE = ['too_large', 'too_many', 'unavailable', 'not_allowed', 'storage_full'];
const MAX_FILES = 50;
// 주소로 온 파일들. 주소는 글로 내보내지 않는다(받을 때만 쓴다)
const filesOf = (parts) => parts.filter((p) => p?.url).slice(0, MAX_FILES).map((p) => ({ name: fileName(p.filename), url: webUrl(p.url), type: /^[\w.+-]+\/[\w.+-]+$/.test(p.mediaType ?? '') ? p.mediaType : 'application/octet-stream',
  size: Number.isSafeInteger(p.metadata?.size) && p.metadata.size >= 0 ? p.metadata.size : null, sha256: /^[0-9a-f]{64}$/.test(p.metadata?.sha256 ?? '') ? p.metadata.sha256 : null, reason: null }));
const lostFiles = (list) => (Array.isArray(list) ? list : []).slice(0, MAX_FILES).map((x) => ({ name: fileName(x?.name), url: null, type: null, size: null, sha256: null, reason: LOST_FILE.includes(x?.reason) ? x.reason : 'unavailable' }));
function partText(p) {
  if (typeof p?.text === 'string') return p.text;
  if (p?.url) return '';
  if (p?.data !== undefined) return JSON.stringify(p.data);
  return p?.filename ? `[${text(p.filename, 80)}]` : '';
}
const partsText = (parts) => (Array.isArray(parts) ? parts : []).map(partText).filter(Boolean).join('\n');
const approvalOf = (a) => (id(a?.approvalId) ? { approvalId: a.approvalId, kind: ['command', 'file', 'permissions'].includes(a.kind) ? a.kind : 'permissions', summary: text(a.summary, 500) ?? '', target: text(a.target, 300) } : null);
const results = (list) => (Array.isArray(list) ? list : []).filter((r) => id(r?.approvalId) && ['completed', 'failed'].includes(r.outcome)).slice(0, 50);
function fromTask(task) {
  if (!id(task?.id)) throw new ItmaruError('itmaru_bad_response');
  const m = task.metadata ?? {}; const lost = m['itmaru.outcome'] === 'unknown' || String(task.status?.state ?? '') === 'TASK_STATE_UNSPECIFIED'; // 잇마루가 비서에게 닿았는지 모르는 업무
  const state = String(task.status?.state ?? '').replace(/^TASK_STATE_/, '').toLowerCase();
  const out = (Array.isArray(task.artifacts) ? task.artifacts : []).map((a) => partsText(a?.parts)).filter(Boolean);
  if (state !== 'completed' || !out.length) out.push(partsText(task.status?.message?.parts));
  const parts = [...(Array.isArray(task.artifacts) ? task.artifacts : []).map((a) => a?.parts), task.status?.message?.parts].flatMap((x) => (Array.isArray(x) ? x : []));
  // 가릴 때 쓰는 원래 이름(개수를 줄이지 않는다)
  const names = [...parts.filter((p) => p?.filename), ...(Array.isArray(m.missingFiles) ? m.missingFiles.map((x) => ({ filename: x?.name })) : [])].map((p) => (typeof p.filename === 'string' ? p.filename.slice(0, 500) : '')).filter(Boolean);
  return { files: [...filesOf(parts), ...lostFiles(m.missingFiles)], names, remoteId: task.id, contextId: id(task.contextId), state: lost ? 'unknown' : state, text: out.filter(Boolean).join('\n\n'), note: partsText(task.status?.message?.parts),
    approval: approvalOf(m['itmaru.approval']), approvalResults: results(m['itmaru.approvalResults']), steps: [] };
}
function fromCollab(c) {
  if (!id(c?.collaborationId)) throw new ItmaruError('itmaru_bad_response');
  return { remoteId: c.collaborationId, contextId: id(c.contextId), state: String(c.state ?? ''), text: typeof c.result?.text === 'string' ? c.result.text : text(c.message, 4000) ?? '',
    approval: approvalOf(c.approval), approvalResults: results(c.approvalResults),
    steps: (Array.isArray(c.steps) ? c.steps : []).slice(0, 50).map((s) => ({ from: id(s?.from), to: id(s?.to), state: String(s?.state ?? '').slice(0, 30) })) };
}

const KNOWN = { assistant_unsupported: 'assistant_unsupported', policy_denied: 'assistant_policy', forbidden: 'assistant_policy', expired: 'itmaru_pair_expired', denied: 'itmaru_pair_denied', closed: 'assistant_closed', not_ready: 'assistant_not_ready' };
const RPC = { '-32001': 'assistant_task_gone', '-32002': 'assistant_not_cancelable', '-32004': 'assistant_unsupported_op', '-32005': 'assistant_file_type' };

export function createItmaruClient({ timeoutMs = 30_000, fetchFn = fetch } = {}) {
  async function send(url, { method = 'GET', token, body, form, headers = {}, waitMs = timeoutMs }) {
    let r; let raw = '';
    try {
      r = await fetchFn(url, { method, redirect: 'manual', signal: AbortSignal.timeout(waitMs),
        headers: { accept: 'application/json', ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
        body: form ? new URLSearchParams(form).toString() : body === undefined ? undefined : JSON.stringify(body) });
      const dec = new TextDecoder(); let n = 0;
      if (r.body) for await (const c of r.body) { n += c.length; if (n > MAX_BODY) throw new ItmaruError('itmaru_bad_response'); raw += dec.decode(c, { stream: true }); }
    } catch (e) { if (e instanceof ItmaruError) throw e; throw new ItmaruError('itmaru_unreachable'); }
    let json = null; try { json = raw ? JSON.parse(raw) : null; } catch { json = null; }
    return { status: r.status, json, retryAfter: Number(r.headers.get('retry-after')) || Number(json?.retryAfterSeconds) || null };
  }
  function check(r, { missing = 'assistant_gone' } = {}) {
    if (r.status >= 200 && r.status < 300) return r.json;
    if (r.status >= 500 || r.status < 400 || r.status === 408) throw new ItmaruError('itmaru_unreachable');
    if (r.status === 401) throw new ItmaruError('itmaru_unauthorized', { definite: true });
    if (r.status === 413) throw new ItmaruError('assistant_files_big', { definite: true });
    if (r.status === 429) throw new ItmaruError('itmaru_busy', { definite: true, retryAfter: r.retryAfter });
    // 연결 관리 API가 없는 판이면 404가 계약의 오류 모양({"error":"not_found"})이 아니다
    if (r.status === 404) throw new ItmaruError(r.json?.error === 'not_found' ? missing : 'itmaru_not_supported', { definite: true });
    throw new ItmaruError(KNOWN[r.json?.error] ?? 'itmaru_rejected', { definite: true });
  }
  const api = async (base, path, { idem, ...o } = {}, opt) => check(await send(`${base}/api/gateway/v1${path}`, { ...o, headers: idem ? { 'idempotency-key': idem } : {} }), opt);
  const post = (base, path, token, body = {}, idem) => api(base, path, { method: 'POST', token, body, idem });

  async function rpc(link, token, method, params, waitMs) {
    const r = await send(link.a2aUrl, { method: 'POST', token, headers: { 'a2a-version': '1.0' }, body: { jsonrpc: '2.0', id: 1, method, params }, waitMs });
    const err = r.json?.error;
    if (err && typeof err === 'object' && r.status < 500) {
      const reason = JSON.stringify(err.data ?? '') + String(err.message ?? '');
      if (r.status === 401) throw new ItmaruError('itmaru_unauthorized', { definite: true });
      if (r.status === 413) throw new ItmaruError('assistant_files_big', { definite: true });
      if (r.status === 429) throw new ItmaruError('itmaru_busy', { definite: true, retryAfter: r.retryAfter }); // 받지 않았다는 답이 먼저다(본문의 오류 번호는 내부 오류 -32603으로 온다)
      if (err.code === -32603 || /DELIVERY_OUTCOME_UNKNOWN|WAIT_DEADLINE_EXCEEDED/.test(reason)) throw new ItmaruError('itmaru_unreachable'); // 결과 모름 → 조회
      if (/FILE_LIMIT_EXCEEDED/.test(reason)) throw new ItmaruError('assistant_files_limit', { definite: true });
      throw new ItmaruError(RPC[err.code] ?? 'itmaru_rejected', { definite: true });
    }
    const body = check(r);
    if (!body?.result) throw new ItmaruError('itmaru_unreachable');
    return body.result;
  }

  // 비서 연결기의 시작 주소와 상태(F61). 잇마루가 아니라 비서마다 있는 연결기에, 그 연결기 전용 시작 열쇠로 묻는다
  async function starter(base, path, o) {
    const r = await send(base + path, { ...o, waitMs: 15_000 });
    if (r.status >= 200 && r.status < 300 && r.json) return r.json;
    if (r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status)) throw new ItmaruError('assistant_app_not_ready', { definite: true }); // 아직 켜지 않았거나 지문이 등록되지 않음
    throw new ItmaruError('assistant_app_unreachable');
  }
  const app = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { throw e instanceof ItmaruError && !e.code.startsWith('assistant_app_') ? new ItmaruError('assistant_app_unreachable') : e; } };
  const linkState = app(async (base, token) => { const r = await starter(base, '/link/state', { token }); return { connected: r.connected === true, subscribed: r.subscribed === true }; });
  const linkStart = app(async (base, token, account) => {
    const { url } = await starter(base, '/link/start', { method: 'POST', token, body: { account } });
    if (!sameOrigin(url, base) || !new URL(url).pathname.startsWith('/link/')) throw new ItmaruError('assistant_app_unreachable'); // 다른 곳으로는 보내지 않는다
    return url;
  });

  // 업무 구독(A2A SubscribeToTask). 상태가 올 때마다 onState(상태)를 부르고, 닫히면 돌아온다. 결과는 여기서 읽지 않는다(부르는 쪽이 GetTask로 확인).
  // idleMs 동안 아무것도 오지 않으면 끊긴 것으로 본다(잇마루는 15초마다 ":"를 보낸다).
  async function subscribe(link, token, taskId, { signal, idleMs, onState }) {
    const quiet = new AbortController(); let timer; const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), idleMs); };
    heard();
    try {
      const r = await fetchFn(link.a2aUrl, { method: 'POST', redirect: 'manual', signal: AbortSignal.any([signal, quiet.signal]), headers: { accept: 'text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${token}`, 'a2a-version': '1.0' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SubscribeToTask', params: { id: taskId } }) });
      if (r.status !== 200 || !/^text\/event-stream/i.test(r.headers.get('content-type') ?? '')) {
        await r.body?.cancel(); throw new ItmaruError('itmaru_no_stream', { definite: true, retryAfter: Number(r.headers.get('retry-after')) || null });
      }
      const dec = new TextDecoder(); let buf = '';
      for await (const c of r.body) {
        heard(); buf += dec.decode(c, { stream: true });
        const events = buf.split(/\r?\n\r?\n/); buf = events.pop();
        if (buf.length > MAX_BODY) throw new ItmaruError('itmaru_bad_response');
        for (const e of events) {
          const data = e.split(/\r?\n/).filter((x) => x.startsWith('data:')).map((x) => x.slice(5)).join('\n'); if (!data) continue;
          const v = JSON.parse(data)?.result; const state = (v?.task ?? v?.statusUpdate)?.status?.state;
          if (typeof state === 'string') onState(state.replace(/^TASK_STATE_/, '').toLowerCase());
        }
      }
    } catch (e) { if (e instanceof ItmaruError) throw e; throw new ItmaruError('itmaru_unreachable'); } finally { clearTimeout(timer); }
  }

  // 파일 하나를 받는다: 본문 흐름을 그대로 돌려준다. 열쇠는 비서의 주소와 같은 곳에만 보내고, 다른 곳으로 넘기는 응답은 따라가지 않는다
  async function download(link, token, file, { signal, maxMs }) {
    if (!file.url || !sameOrigin(file.url, new URL(link.a2aUrl).origin)) throw new ItmaruError('assistant_file_gone', { definite: true });
    const slow = new AbortController(); const timer = setTimeout(() => slow.abort(), timeoutMs); let r;
    try { r = await fetchFn(file.url, { redirect: 'manual', signal: AbortSignal.any([signal, slow.signal, AbortSignal.timeout(maxMs)]), headers: { authorization: `Bearer ${token}` } }); } catch { throw new ItmaruError('itmaru_unreachable'); } finally { clearTimeout(timer); }
    if (r.status === 200) return r.body ?? [];
    await r.body?.cancel().catch(() => {});
    if (r.status === 401) throw new ItmaruError('itmaru_unauthorized', { definite: true });
    if (r.status === 429 || r.status >= 500) throw new ItmaruError('itmaru_busy', { retryAfter: Number(r.headers.get('retry-after')) || null });
    throw new ItmaruError('assistant_file_gone', { definite: true });
  }

  async function sendA2a(link, token, { messageId, text: body, files = [], contextId, taskId, metadata, origin }) {
    // 파일은 A2A 표준의 raw 파트로 메시지 안에 담는다(F52-k). 이어온이 밖에서 닿지 않는 PC에만 있어도 된다
    const parts = [...(body || !files.length ? [{ text: body }] : []), ...files.map((f) => ({ raw: f.bytes.toString('base64'), filename: f.name, mediaType: f.type }))];
    const message = { messageId, role: 'ROLE_USER', parts, ...(contextId ? { contextId } : {}), ...(taskId ? { taskId } : {}), ...(origin ? { extensions: [ORIGIN_URI], metadata: { ...metadata, [ORIGIN_URI]: origin } } : metadata ? { metadata } : {}) };
    const r = await rpc(link, token, 'SendMessage', { message, configuration: { returnImmediately: true } }, files.length ? Math.max(timeoutMs, 180_000) : undefined);
    if (r.task) return fromTask(r.task);
    if (r.message) return { remoteId: null, contextId: id(r.message.contextId), state: 'completed', text: partsText(r.message.parts), approval: null, approvalResults: [], steps: [] };
    throw new ItmaruError('itmaru_unreachable');
  }

  // --- A2A 표준만으로 연결 ---
  // 카드 찾기: 잇마루의 허용 카드 목록(/a2a/cards), 없으면 표준 위치(/.well-known/agent-card.json) 하나.
  // 열쇠는 그 서버(같은 출처)에만 보낸다 — 카드가 다른 곳을 가리키면 쓰지 않는다.
  const card = async (url, token) => {
    const r = await send(url, { token });
    if (r.status === 404) throw new ItmaruError('assistant_gone', { definite: true });
    const c = check(r);
    const i = (Array.isArray(c?.supportedInterfaces) ? c.supportedInterfaces : []).find((x) => x?.protocolBinding === 'JSONRPC' && /^1\./.test(String(x.protocolVersion ?? '')));
    const a2aUrl = i && sameOrigin(i.url, new URL(url).origin);
    if (!text(c?.name, 60) || !a2aUrl) throw new ItmaruError('a2a_bad_card', { definite: true });
    return { name: text(c.name, 60), a2aUrl, grade: gradeOf(c), streaming: c.capabilities?.streaming === true, origin: takesOrigin(c), inputModes: fileModes(c.defaultInputModes) };
  };
  // 목록의 카드에서 등급을 읽는다(한 번에 5개, 모두 합쳐 10초까지). 읽지 못한 카드는 grade 없이 둔다(null은 "등급을 밝히지 않음")
  async function readGrades(items, token) {
    const queue = [...items]; let timer;
    const worker = async () => { for (let it = queue.shift(); it; it = queue.shift()) { try { it.grade = (await card(it.cardUrl, token)).grade; } catch (e) { if (!(e instanceof ItmaruError)) throw e; } } };
    const work = Promise.all(Array.from({ length: 5 }, worker)); work.catch(() => {});
    try { await Promise.race([work, new Promise((r) => { timer = setTimeout(r, 10_000); })]); } finally { clearTimeout(timer); queue.length = 0; }
    return items.map((it) => ({ ...it }));
  }
  const standardRpc = async (link, token, params) => { const v = await sendA2a(link, token, params); return { ...v, approval: null, approvalResults: [] }; };
  const standard = {
    async catalog(base, token) {
      const r = await send(`${base}/a2a/cards`, { token });
      const item = (c, cardUrl, path) => ({ cardUrl, name: text(c?.name, 30), alias: text(c?.alias, 30), path });
      if (r.status !== 404 && r.status !== 405) {
        const list = check(r)?.cards;
        if (!Array.isArray(list)) throw new ItmaruError('itmaru_bad_response');
        return readGrades(list.slice(0, 50).map((c) => item(c, sameOrigin(c?.url, base), 'itmaru_a2a')).filter((c) => c.cardUrl && c.name), token);
      }
      const url = `${base}/.well-known/agent-card.json`;
      try { const c = await card(url, token); return [{ ...item(c, url, 'a2a'), grade: c.grade }]; } catch (e) { if (e.code === 'assistant_gone') throw new ItmaruError('a2a_no_card', { definite: true }); throw e; }
    },
    async connection(base, token, cardUrl) { const c = await card(cardUrl, token); return { connectionId: cardUrl, state: 'ready', consentUrl: null, a2aUrl: c.a2aUrl, grade: c.grade, streaming: c.streaming, origin: c.origin, inputModes: c.inputModes, primaryContextId: null, capabilities: {}, settings: {} }; },
    credential: async (base, token) => token,
    // 이 열쇠가 지금 받아들여지는가만 본다
    probe: async (base, token) => { check(await send(`${base}/a2a/cards`, { token }), { missing: 'itmaru_not_supported' }); },
    // 지금 열쇠로 새 열쇠의 번호와 지문을 등록한다. 성공한 순간 지금 열쇠는 끊긴다. 원문은 보내지 않는다
    async replaceKey(base, token, { id: newId, digest }) {
      const r = check(await send(`${base}/a2a/key`, { method: 'POST', token, body: { id: newId, digest } }), { missing: 'itmaru_not_supported' });
      if (r?.id !== newId) throw new ItmaruError('itmaru_bad_response');
      return { movedTasks: Number.isInteger(r.movedTasks) ? r.movedTasks : null, expiresAt: dateOf(r.expiresAt) };
    },
    // 직접 잇기(F67): 받는 잇마루인지, 코드 바꾸기, 첫 열쇠 등록, 끊기
    async takesLinks(base) {
      const r = await send(`${base}/.well-known/oauth-authorization-server`, { waitMs: 10_000 }); if (r.status === 404) return false;
      const c = check(r); return c?.issuer === base && Array.isArray(c.scopes_supported) && c.scopes_supported.includes('link');
    },
    async linkToken(base, form) {
      const r = check(await send(`${base}/oauth/token`, { method: 'POST', form }));
      if (r?.token_type !== 'Bearer' || typeof r.access_token !== 'string' || !/^[\x21-\x7e]{8,4000}$/.test(r.access_token)) throw new ItmaruError('itmaru_bad_response', { definite: true });
      return { token: r.access_token, ms: Math.min(Number(r.expires_in) > 0 ? Number(r.expires_in) : 600, 600) * 1000 };
    },
    async registerLink(base, access, { id: newId, digest }) {
      const r = check(await send(`${base}/a2a/key`, { method: 'POST', token: access, body: { id: newId, digest } }), { missing: 'itmaru_not_supported' });
      if (r?.id !== newId) throw new ItmaruError('itmaru_bad_response');
      return { expiresAt: dateOf(r.expiresAt) };
    },
    async endLink(base, token) { check(await send(`${base}/a2a/key`, { method: 'DELETE', token })); },
    findConnection: async () => null, remove: async () => {}, unpair: async () => {}, retry: async () => {},
    sendMessage: standardRpc, subscribe,
    getTask: async (link, token, taskId) => ({ ...fromTask(await rpc(link, token, 'GetTask', { id: taskId })), approval: null, approvalResults: [] }),
    cancelTask: async (link, token, taskId) => ({ ...fromTask(await rpc(link, token, 'CancelTask', { id: taskId })), approval: null, approvalResults: [] }),
  };

  return { download, linkState, linkStart,
    standard,
    async startPairing(base, name) {
      const r = await api(base, '/pairings', { method: 'POST', body: { name, scopes: ['connections', 'tasks', 'collaborations'] } }, { missing: 'itmaru_not_supported' });
      const approveUrl = sameOrigin(r?.approveUrl, base);
      if (!id(r?.pairingId) || !text(r.deviceSecret, 500) || !approveUrl || !Date.parse(r.expiresAt)) throw new ItmaruError('itmaru_bad_response', { definite: true });
      return { pairingId: r.pairingId, deviceSecret: r.deviceSecret, approveUrl, userCode: text(r.userCode, 20), expiresAt: r.expiresAt };
    },
    async pollPairing(base, pairingId, deviceSecret) {
      const r = await send(`${base}/api/gateway/v1/pairings/${enc(pairingId)}/token`, { method: 'POST', body: { deviceSecret } });
      const b = check(r, { missing: 'itmaru_pair_expired' });
      if (b?.state === 'pending') return null;
      if (!text(b?.credential, 4000)) throw new ItmaruError('itmaru_bad_response');
      return { credential: b.credential, extensions: ['lookup', 'collaborations'].filter((x) => Array.isArray(b.extensions) && b.extensions.includes(x)), organization: text(b.organization, 80), account: text(b.account, 80) };
    },
    unpair: (base, token) => api(base, '/pairings/current', { method: 'DELETE', token }),
    async catalog(base, token) {
      const r = await api(base, '/catalog', { token }, { missing: 'itmaru_not_supported' });
      return (Array.isArray(r?.assistants) ? r.assistants : []).filter((a) => /^[a-z0-9_-]{1,40}$/.test(a?.assistant ?? '') && ['available', 'needs_consent', 'unsupported'].includes(a.status)).slice(0, 50)
        .map((a) => ({ assistant: a.assistant, name: text(a.name, 30), status: a.status, reason: text(a.reason, 200), path: text(a.path, 40), capabilities: caps(a.capabilities), settings: settingDefs(a.settings) }));
    },
    connect: async (base, token, { assistant, externalRef, settings, idem }) => connection(base, await post(base, '/connections', token, { assistant, externalRef, settings }, idem)),
    async findConnection(base, token, externalRef) {
      const r = await api(base, `/connections?externalRef=${enc(externalRef)}`, { token });
      const c = (Array.isArray(r?.connections) ? r.connections : []).find((x) => x?.externalRef === externalRef);
      return c ? connection(base, c) : null;
    },
    connection: async (base, token, cid) => connection(base, await api(base, `/connections/${enc(cid)}`, { token })),
    retry: async (base, token, cid) => connection(base, await post(base, `/connections/${enc(cid)}/retry`, token)),
    saveSettings: async (base, token, cid, settings) => connection(base, await api(base, `/connections/${enc(cid)}/settings`, { method: 'PUT', token, body: { settings } })),
    async credential(base, token, cid, idem) {
      const r = await post(base, `/connections/${enc(cid)}/credentials`, token, {}, idem);
      if (!text(r?.token, 4000)) throw new ItmaruError('itmaru_bad_response');
      return r.token;
    },
    async remove(base, token, cid) { try { await api(base, `/connections/${enc(cid)}`, { method: 'DELETE', token }); } catch (e) { if (e.code !== 'assistant_gone') throw e; } },
    async lookup(base, token, cid, messageId) {
      const r = await post(base, `/connections/${enc(cid)}/tasks/lookup`, token, { messageId, sealIfAbsent: true });
      const remoteId = id(r?.taskId ?? r?.collaborationId);
      if (r?.found === true && remoteId) return { found: true, remoteId };
      if (r?.found === false && r.sealed === true) return { found: false };
      throw new ItmaruError('itmaru_unreachable'); // 막았다는 확답이 없으면 실행 안 됨으로 정하지 않는다
    },
    sendMessage: sendA2a,
    getTask: async (link, token, taskId) => fromTask(await rpc(link, token, 'GetTask', { id: taskId })),
    cancelTask: async (link, token, taskId) => fromTask(await rpc(link, token, 'CancelTask', { id: taskId })),
    collaborate: async (base, token, body) => fromCollab(await post(base, '/collaborations', token, body, body.messageId)),
    getCollab: async (base, token, cid) => fromCollab(await api(base, `/collaborations/${enc(cid)}`, { token }, { missing: 'assistant_task_gone' })),
    cancelCollab: async (base, token, cid) => fromCollab(await post(base, `/collaborations/${enc(cid)}/cancel`, token)),
    decide: (base, token, { connectionId, kind, remoteId, approvalId, decision }) => post(base, kind === 'collaboration'
      ? `/collaborations/${enc(remoteId)}/approvals/${enc(approvalId)}`
      : `/connections/${enc(connectionId)}/tasks/${enc(remoteId)}/approvals/${enc(approvalId)}`, token, { decision }),
  };
}
