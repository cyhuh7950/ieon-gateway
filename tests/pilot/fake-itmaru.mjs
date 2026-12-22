// 계약(docs/handoff/ITMARU_API_CONTRACT.md)대로 도는 시험용 잇마루. 실제 잇마루·실제 비서가 아니다.
// 비서는 글의 낱말로 움직인다: 느리게(끝내 줄 때까지 처리 중) · 승인 · 되물음 · 실패. 그 밖은 "<비서>#<대화의 몇 번째 글>: <글>".
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const NAMES = { dots: 'Dots', duet: 'Duet', pickle: '피클', muse: 'Muse', bird: '버드' };

export async function startFakeItmaru({ autoApprove = true, unsupported = ['bird'], consent = [], extensions = ['lookup', 'collaborations'] } = {}) {
  const f = {
    pairings: new Map(), credentials: new Set(), connections: new Map(), tokens: new Map(), tasks: new Map(), collabs: new Map(), byMessage: new Map(), sealed: new Set(),
    idem: new Map(), contexts: new Map(), decisions: [], calls: [], executed: [], // executed: 비서가 실제로 한 일(중복 확인용)
    supported: true, down: false, fault: null, // fault(name) → 'before'(처리 전 끊김) | 'after'(처리 후 응답 유실) | 숫자(그 상태 코드)
    verifyReply: null, autoApprove,
  };
  const uid = (p) => `${p}_${randomUUID().slice(0, 12)}`;
  const err = (status, error, extra = {}) => Object.assign(new Error(error), { status, body: { error, ...extra } });
  const cview = (c) => ({ connectionId: c.connectionId, assistant: c.assistant, externalRef: c.externalRef, name: NAMES[c.assistant], state: c.state, steps: [], consentUrl: c.state === 'needs_consent' ? `${f.url}/consent/${c.connectionId}` : null,
    error: c.state === 'failed' ? { code: 'setup', message: 'setup failed' } : null, a2aUrl: c.state === 'ready' ? `${f.url}/a2a/${c.connectionId}` : null, primaryContextId: c.primaryContextId, capabilities: { originalConversation: 'verified', approvals: 'unverified', files: 'unsupported' }, settings: c.settings });
  const tview = (t) => ({ id: t.id, contextId: t.contextId, status: { state: `TASK_STATE_${t.state}`, timestamp: new Date().toISOString(), ...(t.message ? { message: { parts: [{ text: t.message }] } } : {}) },
    metadata: { ...(t.approval && t.state === 'INPUT_REQUIRED' ? { 'itmaru.approval': t.approval } : {}), ...(t.outcome ? { 'itmaru.outcome': t.outcome } : {}), ...(t.approvalResults ? { 'itmaru.approvalResults': t.approvalResults } : {}) },
    ...(t.answer ? { artifacts: [{ parts: [{ text: t.answer }] }] } : {}) });

  function work(t, text, purpose) {
    const c = f.connections.get(t.connectionId);
    if (purpose !== 'connection_check') {
      const log = f.contexts.get(t.contextId) ?? []; log.push(text); f.contexts.set(t.contextId, log);
      f.executed.push({ assistant: c.assistant, text, contextId: t.contextId });
    } else { t.state = 'COMPLETED'; t.answer = f.verifyReply ?? text.match(/IEON-\w+/)?.[0]; return; }
    const done = () => { t.state = 'COMPLETED'; t.answer = `${NAMES[c.assistant]}#${f.contexts.get(t.contextId).length}: ${text}`; };
    if (/느리게/.test(text)) t.state = 'WORKING';
    else if (/승인/.test(text)) { t.state = 'INPUT_REQUIRED'; t.approval = { approvalId: uid('ap'), kind: 'command', summary: '메일 보내기', target: '보낼 곳' }; t.then = done; }
    else if (/되물음/.test(text)) { t.state = 'INPUT_REQUIRED'; t.message = '몇 시로 할까요?'; }
    else if (/실패/.test(text)) t.state = 'FAILED';
    else done();
  }
  function a2a(cid, token, { method, params }) {
    const c = f.connections.get(cid);
    if (!c || f.tokens.get(cid) !== token) throw err(401, 'unauthorized');
    if (method === 'SendMessage') {
      const m = params.message;
      if (f.sealed.has(m.messageId)) throw Object.assign(new Error('sealed'), { rpc: { code: -32600, message: 'sealed' } });
      const prior = f.byMessage.get(m.messageId);
      if (prior) return { task: tview(f.tasks.get(prior.taskId)) };
      if (m.taskId) {
        const t = f.tasks.get(m.taskId);
        if (!t || t.state !== 'INPUT_REQUIRED') throw Object.assign(new Error('gone'), { rpc: { code: -32001, message: 'TaskNotFound' } });
        f.byMessage.set(m.messageId, { taskId: t.id }); t.message = null; work(t, m.parts[0].text); return { task: tview(t) };
      }
      const t = { id: uid('task'), connectionId: cid, contextId: m.contextId ?? uid('ctx'), state: 'WORKING' };
      f.tasks.set(t.id, t); f.byMessage.set(m.messageId, { taskId: t.id });
      work(t, m.parts[0].text, m.metadata?.['itmaru.purpose']);
      return { task: tview(t) };
    }
    const t = f.tasks.get(params.id);
    if (!t || t.connectionId !== cid) throw Object.assign(new Error('gone'), { rpc: { code: -32001, message: 'TaskNotFound' } });
    if (method === 'CancelTask') { if (t.state === 'COMPLETED') throw Object.assign(new Error('nc'), { rpc: { code: -32002, message: 'TaskNotCancelable' } }); t.state = 'CANCELED'; }
    return tview(t);
  }
  function decide(t, approvalId, decision) {
    if (t.approval?.approvalId !== approvalId) throw err(404, 'not_found');
    if (t.decision && t.decision !== decision) throw err(409, 'closed');
    if (!t.decision) {
      t.decision = decision; f.decisions.push({ approvalId, decision });
      if (decision === 'allow') { t.approvalResults = [{ approvalId, outcome: 'completed' }]; t.then(); } else { t.state = 'COMPLETED'; t.answer = '하지 않았어요'; }
    }
    return { state: decision === 'allow' ? 'allowed' : 'denied' };
  }
  function api(method, path, query, token, body, idem) {
    if (method === 'POST' && path === '/pairings') {
      const p = { pairingId: uid('pair'), deviceSecret: uid('dev'), state: f.autoApprove ? 'approved' : 'pending' };
      f.pairings.set(p.pairingId, p);
      return [201, { pairingId: p.pairingId, deviceSecret: p.deviceSecret, approveUrl: `${f.url}/approve/${p.pairingId}`, userCode: 'ABCD-1234', expiresAt: new Date(Date.now() + 600_000).toISOString(), intervalSeconds: 3 }];
    }
    let m = path.match(/^\/pairings\/([\w-]+)\/token$/);
    if (m) {
      const p = f.pairings.get(m[1]);
      if (!p || p.deviceSecret !== body.deviceSecret) throw err(404, 'not_found');
      if (p.state === 'pending') return [202, { state: 'pending' }];
      if (p.state === 'denied') throw err(403, 'denied');
      p.credential ??= uid('itm'); f.credentials.add(p.credential);
      return [200, { state: 'approved', credential: p.credential, extensions, organization: '시험 조직', account: 'tester' }];
    }
    if (!f.credentials.has(token)) throw err(401, 'unauthorized');
    const key = idem && `${method} ${path} ${idem}`;
    if (key && f.idem.has(key)) { const p = f.idem.get(key); if (p.body !== JSON.stringify(body)) throw err(409, 'idempotency_conflict'); return [200, p.make()]; }
    const remember = (make) => { if (key) f.idem.set(key, { body: JSON.stringify(body), make }); return [201, make()]; };
    if (method === 'DELETE' && path === '/pairings/current') { f.credentials.delete(token); f.tokens.clear(); return [204]; }
    if (path === '/catalog') return [200, { assistants: Object.keys(NAMES).map((a) => ({ assistant: a, name: NAMES[a], status: unsupported.includes(a) ? 'unsupported' : consent.includes(a) ? 'needs_consent' : 'available', reason: unsupported.includes(a) ? '공식 외부 호출 방법이 확인되지 않았어요' : null, path: 'official_api', capabilities: { multiTurn: 'verified' },
      settings: [{ key: 'approvalMode', label: '승인', type: 'select', options: [{ value: 'ask', label: '매번 묻기' }, { value: 'deny', label: '하지 않기' }], default: 'ask' }] })) }];
    if (path === '/connections' && method === 'POST') {
      if (unsupported.includes(body.assistant)) throw err(422, 'assistant_unsupported');
      const c = { connectionId: uid('con'), assistant: body.assistant, externalRef: body.externalRef, settings: body.settings, state: consent.includes(body.assistant) ? 'needs_consent' : 'ready', primaryContextId: uid('orig') };
      f.connections.set(c.connectionId, c);
      return remember(() => cview(c));
    }
    if (path === '/connections') return [200, { connections: [...f.connections.values()].filter((c) => c.externalRef === query.get('externalRef')).map(cview) }];
    if (path === '/collaborations' && method === 'POST') {
      if (f.byMessage.has(body.messageId)) return [200, f.collabs.get(f.byMessage.get(body.messageId).collaborationId)];
      const ids = [body.initiatorConnectionId, ...body.participantConnectionIds];
      if (!ids.every((id) => f.connections.get(id)?.state === 'ready')) throw err(409, 'not_ready');
      const col = { collaborationId: uid('col'), state: 'completed', contextId: body.contextId ?? uid('cctx'), steps: [], result: null, error: null, approval: null };
      for (const to of body.participantConnectionIds) { f.executed.push({ assistant: f.connections.get(to).assistant, text: body.message, by: body.initiatorConnectionId }); col.steps.push({ from: body.initiatorConnectionId, to, taskId: uid('task'), state: 'completed' }); }
      col.result = { text: ids.map((id) => NAMES[f.connections.get(id).assistant]).join('+') + ': ' + body.message };
      f.collabs.set(col.collaborationId, col); f.byMessage.set(body.messageId, { collaborationId: col.collaborationId });
      return [201, col];
    }
    m = path.match(/^\/collaborations\/([\w-]+)$/); if (m && f.collabs.has(m[1])) return [200, f.collabs.get(m[1])];
    m = path.match(/^\/connections\/([\w-]+)(\/.*)?$/);
    const c = m && f.connections.get(m[1]);
    if (m && method === 'DELETE') { f.connections.delete(m[1]); f.tokens.delete(m[1]); return [204]; }
    if (!c) throw err(404, 'not_found');
    if (!m[2]) return [200, cview(c)];
    if (m[2] === '/retry') { c.state = 'ready'; return [200, cview(c)]; }
    if (m[2] === '/settings') { c.settings = body.settings; return [200, cview(c)]; }
    if (m[2] === '/credentials') { const tok = uid('tok'); f.tokens.set(c.connectionId, tok); return remember(() => ({ credentialId: 'cr', token: tok })); }
    if (m[2] === '/tasks/lookup') { const p = f.byMessage.get(body.messageId); if (p) return [200, { found: true, ...p }]; f.sealed.add(body.messageId); return [200, { found: false, sealed: true }]; }
    const ap = m[2].match(/^\/tasks\/([\w-]+)\/approvals\/([\w-]+)$/);
    if (ap && f.tasks.has(ap[1])) return [200, decide(f.tasks.get(ap[1]), ap[2], body.decision)];
    throw err(404, 'not_found');
  }
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let raw = ''; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {}; const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    const rpc = u.pathname.startsWith('/a2a/'); const name = rpc ? body.method : `${req.method} ${u.pathname.replace('/api/gateway/v1', '')}`;
    const send = (status, json, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(json === undefined ? undefined : JSON.stringify(json)); };
    f.calls.push(name);
    if (f.down) return req.socket.destroy();
    // 사람이 브라우저로 보는 허용·동의 화면(시험용): 열면 버튼, 누르면 허용
    const page = u.pathname.match(/^\/(approve|consent)\/([\w-]+)$/);
    if (page) {
      const ok = u.searchParams.has('ok');
      if (ok && page[1] === 'approve' && f.pairings.has(page[2])) f.pairings.get(page[2]).state = 'approved';
      if (ok && page[1] === 'consent' && f.connections.has(page[2])) f.connections.get(page[2]).state = 'ready';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><meta charset="utf-8"><title>시험용 잇마루</title><h1>시험용 잇마루</h1>${ok ? '<p>허용했어요. 이어온으로 돌아가세요.</p>' : '<a href="?ok=1">허용</a>'}`);
    }
    if (!f.supported) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end('<html></html>'); }
    const fault = f.fault?.(name, body);
    if (fault === 'before') return req.socket.destroy();
    if (typeof fault === 'number') return send(fault, { error: fault === 429 ? 'rate_limited' : 'x' });
    try {
      const out = rpc ? [200, { jsonrpc: '2.0', id: body.id, result: a2a(u.pathname.split('/')[2], token, body) }] : api(req.method, u.pathname.replace('/api/gateway/v1', ''), u.searchParams, token, body, req.headers['idempotency-key']);
      if (fault === 'after') return req.socket.destroy();
      send(...out);
    } catch (e) {
      if (e.rpc) return send(200, { jsonrpc: '2.0', id: body.id, error: e.rpc });
      send(e.status ?? 500, e.body ?? { error: 'internal' });
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  f.url = `http://127.0.0.1:${server.address().port}`;
  f.approve = (state = 'approved') => { for (const p of f.pairings.values()) p.state = state; };
  f.finish = (answer = '끝') => { for (const t of f.tasks.values()) if (t.state === 'WORKING') { t.state = 'COMPLETED'; t.answer = answer; } };
  f.close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  return f;
}
