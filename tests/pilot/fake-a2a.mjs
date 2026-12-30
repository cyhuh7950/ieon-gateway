// A2A 1.0 표준만 여는 시험용 서버. 잇마루의 실제 중계 코드(src/server/relay-http.ts·relay.ts)가 하는 대로 답한다. 실제 잇마루·실제 비서가 아니다.
// - 카드 목록 /a2a/cards(없앨 수 있음), 카드, JSON-RPC. 이어온 전용 연결 API(/api/gateway/v1)는 없다.
// - metadata는 비서에게 넘기지 않고, 되물음의 글(status.message)도 돌려주지 않는다. 닿았는지 모르면 TASK_STATE_UNSPECIFIED.
// - 같은 messageId·같은 글은 한 번만 실행, 다른 글이면 거절.
// IEON_A2A_SDK=<@a2a-js/sdk 폴더>를 주면 요청·응답을 공식 라이브러리(잇마루가 쓰는 것)로도 검사한다.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const load = async (dir, file) => import(pathToFileURL(`${dir}/dist/${file}`).href);
const SDK = process.env.IEON_A2A_SDK ? { ...(await load(process.env.IEON_A2A_SDK, 'index.js')), ...(await load(process.env.IEON_A2A_SDK, 'server/index.js')), ...(await load(process.env.IEON_A2A_SDK, 'errors/index.js')) } : null;
const CODE = { gone: -32001, notCancelable: -32002, unsupported: -32004, malformed: -32602, type: -32005 };

export async function startFakeA2a({ agents = { dots: 'Dots', duet: '듀엣 비서', travel: '여행 도우미' }, cards = true, multiTurn = true } = {}) {
  const f = {
    tokens: new Set(['itm_test.caller-1']), agents: new Map(), tasks: new Map(), byMessage: new Map(), contexts: new Map(), calls: [], requests: [], executed: [], used: [], gate: null, // used: 어느 열쇠로 왔는지, gate: 붙잡아 두기(열쇠 검사 전)
    origins: new Set(), // 누가 쓴 글인지(message-origin)를 카드에 밝히고 받는 비서
    grades: {}, brokenCards: new Set(), // grades: 비서 → 카드의 등급 확장 값, brokenCards: 읽히지 않는 카드
    prints: new Map(), moved: 0, refuseKey: null, lose: null, // prints: 지문으로 등록된 열쇠(번호 → sha256), refuseKey: 본인 교체를 이 상태 번호로 거절, lose: 참이면 이 요청에 답하지 않는다
    hold: null, // hold(비서, 글): 참이면 비서 앱의 승인을 기다린다
    refuseCancel: false, reasons: {}, // refuseCancel: 취소를 거절, reasons: 상태 → 비서가 붙인 상태 글
    streaming: false, subFault: null, aliveMs: 50, subs: 0, streams: new Set(), // 구독(SubscribeToTask): subFault = 429·500·'silent'(아무것도 안 옴)·'mute'(첫 이벤트 뒤 멈춤)·'close'(첫 이벤트 뒤 끊음)
    makes: null, fileFault: null, fileGets: 0, // makes(비서, 글) → { files: [{ name, type, bytes, url? }], missing, answer }, fileFault: 상태 번호·'corrupt'·'cut'
    service: null, codes: new Map(), grants: new Map(), linked: null, stopped: false, tokenFault: null, // 직접 잇기(F67): service = 잇마루가 확인한 소개 문서, linked = 이은 열쇠의 번호, stopped = 서비스를 잠시 중지(503)
    cards, multiTurn, down: false, fault: null, cardUrl: null, // cardUrl: 카드가 가리키는 주소를 바꿔 본다
  };
  for (const [id, name] of Object.entries(agents)) f.agents.set(randomUUID(), { id, name });
  const rpcError = (kind, message = kind) => Object.assign(new Error(message), { kind });
  const view = (t) => ({ id: t.id, contextId: t.contextId, status: { state: `TASK_STATE_${t.state}`, timestamp: new Date().toISOString(), ...(f.reasons[t.state] ? { message: { messageId: `s-${t.id}`, role: 'ROLE_AGENT', parts: [{ text: f.reasons[t.state] }] } } : {}) }, metadata: { deliveryState: t.state === 'UNSPECIFIED' ? 'unknown' : 'delivered', cancelState: 'none' },
    ...(t.answer || (t.files && t.state === 'COMPLETED') ? { artifacts: [{ artifactId: 'a1', parts: [...(t.answer ? [{ text: t.answer }] : []), ...(t.state === 'COMPLETED' ? t.files ?? [] : []).map((x) => ({ url: x.url ?? `${f.url}/a2a/${t.id}/files/${x.id}`, filename: x.name, mediaType: x.type, metadata: { size: x.bytes.length, sha256: createHash('sha256').update(x.bytes).digest('hex') } }))] }] } : {}),
    ...(t.missing && t.state === 'COMPLETED' ? { metadata: { missingFiles: t.missing } } : {}) });
  // 파일은 raw(메시지 안에 담음)만 받는다. 카드에 없는 종류는 실행하지 않고 -32005
  const CONTENT = (skill, parts) => { const modes = f.modes?.[f.agents.get(skill).id] ?? []; for (const p of parts) if (p.raw !== undefined && !modes.includes(p.mediaType)) throw rpcError('type'); };
  const textOf = (parts) => parts.map((p) => p.text).filter((x) => typeof x === 'string').join('\n');
  // 잇마루 src/server/message-origin.ts와 같은 검사
  const ORIGIN = 'https://itmaru.sinsan.kr/a2a/extensions/message-origin/v1'; const WHO = ['person', 'agent', 'automatic', 'unknown'];
  function originOf(skill, m) {
    if (!m.extensions?.length && !(m.metadata && ORIGIN in m.metadata)) return null;
    const v = m.metadata?.[ORIGIN]; const only = (x, names) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).every((k) => names.includes(k));
    const ok = f.origins.has(f.agents.get(skill).id) && m.extensions?.length === 1 && m.extensions[0] === ORIGIN && only(v, ['author', 'owner', 'authority', 'room', 'authorRef', 'roomRef', 'references']) && WHO.includes(v.author) && typeof v.owner === 'boolean'
      && ['instruct', 'inform'].includes(v.authority) && ['direct', 'group', 'web'].includes(v.room) && (v.authority !== 'instruct' || (v.owner && ['person', 'automatic'].includes(v.author)))
      && [v.authorRef, v.roomRef, ...(v.references ?? []).map((r) => r?.authorRef)].every((x) => x === undefined || /^[\w-]{1,64}$/.test(x))
      && (v.references === undefined || (Array.isArray(v.references) && v.references.length <= 20 && v.references.every((r) => only(r, ['author', 'authorRef', 'text']) && WHO.includes(r.author) && typeof r.text === 'string' && r.text)));
    if (!ok) throw rpcError('malformed'); return v;
  }
  function work(t, text, parts = [], origin = null) {
    const agent = f.agents.get(t.skill); const log = f.contexts.get(t.contextId) ?? []; log.push(text); f.contexts.set(t.contextId, log);
    f.executed.push({ assistant: agent.id, text, contextId: t.contextId, files: parts.filter((p) => p.raw !== undefined).map((p) => [p.filename, p.mediaType, Buffer.from(p.raw, 'base64')]), parts: parts.length, ...(origin ? { origin } : {}) });
    const made = f.makes?.(agent.id, text); if (made) { t.files = (made.files ?? []).map((x) => ({ id: randomUUID(), type: 'text/plain', ...x, bytes: Buffer.from(x.bytes) })); t.missing = made.missing; }
    const done = (answer) => { t.state = 'COMPLETED'; t.answer = made?.answer ?? answer; };
    const ask = text.split('\n\n함께 부른')[0]; // 협업에서 붙은 다른 비서의 답은 낱말로 읽지 않는다
    if (f.hold) { t.state = f.hold(agent.id, text) ? 'AUTH_REQUIRED' : 'WORKING'; return; }
    if (/표식/.test(text)) return done(/IEON-\w+/.exec(log.join('\n'))?.[0] ?? '몰라요');
    if (/느리게/.test(ask)) t.state = 'WORKING';
    else if (/되물음/.test(ask)) t.state = 'INPUT_REQUIRED';
    else if (/로그인필요/.test(ask)) t.state = 'AUTH_REQUIRED';
    else if (/모름/.test(ask)) t.state = 'UNSPECIFIED';
    else if (/실패/.test(ask)) t.state = 'FAILED';
    else done(`${agent.name}#${log.length}: ${text}`);
  }
  function run(skill, method, params, strict = false) {
    if (method === 'SendMessage') {
      const m = params.message; const origin = originOf(skill, m);
      // 이은 계정: 주인의 지시와 두 번호가 있어야 하고, 다른 자리의 대화·업무는 없는 것으로 답한다(잇마루 relay.ts)
      if (strict && !(origin?.authority === 'instruct' && origin.authorRef && origin.roomRef)) throw rpcError('malformed');
      const place = strict ? (origin.room === 'group' ? `group:${origin.roomRef}` : 'own') : null;
      if (strict && ((m.taskId && f.tasks.get(m.taskId)?.place !== place) || (m.contextId && ![...f.tasks.values()].some((x) => x.contextId === m.contextId && x.place === place)))) throw rpcError('gone');
      const print = JSON.stringify([m.parts, m.taskId ?? null, m.contextId ?? null, origin]);
      CONTENT(skill, m.parts);
      const prior = f.byMessage.get(`${skill}|${m.messageId}`);
      if (prior) { if (prior.print !== print) throw rpcError('malformed'); return view(prior.task); }
      if (m.taskId) {
        const t = f.tasks.get(m.taskId); if (!t || t.skill !== skill) throw rpcError('gone');
        if (t.state !== 'INPUT_REQUIRED') throw rpcError('unsupported');
        f.byMessage.set(`${skill}|${m.messageId}`, { print, task: t }); work(t, textOf(m.parts), m.parts, origin); return view(t);
      }
      if (m.contextId && !f.multiTurn) throw rpcError('unsupported');
      if (m.contextId && !f.contexts.has(m.contextId)) throw rpcError('gone');
      const t = { id: randomUUID(), skill, contextId: m.contextId ?? randomUUID(), state: 'WORKING', place };
      f.tasks.set(t.id, t); f.byMessage.set(`${skill}|${m.messageId}`, { print, task: t }); work(t, textOf(m.parts), m.parts, origin);
      return view(t);
    }
    const t = f.tasks.get(params.id); if (!t || t.skill !== skill) throw rpcError('gone');
    if (method === 'CancelTask') { if (f.refuseCancel || !['WORKING', 'INPUT_REQUIRED'].includes(t.state)) throw rpcError('notCancelable'); t.state = 'CANCELED'; }
    return view(t);
  }
  async function answer(skill, rpc, strict) {
    const wrap = (r) => (rpc.method === 'SendMessage' ? { task: r } : r);
    if (!SDK) { try { return { jsonrpc: '2.0', id: rpc.id, result: wrap(run(skill, rpc.method, rpc.params, strict)) }; } catch (e) { if (!e.kind) throw e; return { jsonrpc: '2.0', id: rpc.id, error: { code: CODE[e.kind], message: e.message } }; } }
    const ERR = { gone: SDK.TaskNotFoundError, notCancelable: SDK.TaskNotCancelableError, unsupported: SDK.UnsupportedOperationError, malformed: SDK.RequestMalformedError, type: SDK.ContentTypeNotSupportedError };
    let captured = null; // 라이브러리는 처리기가 던진 오류를 -32603으로 뭉뚱그린다 → 잇마루처럼 따로 잡아 표준 번호로 돌려준다
    const go = async () => { try { return SDK.Task.fromJSON(run(skill, rpc.method, rpc.params, strict)); } catch (e) { const x = e.kind ? new ERR[e.kind]() : e; captured = SDK.toJsonRpcError(x); throw x; } };
    const h = new SDK.JsonRpcTransportHandler({ getAgentCard: async () => SDK.AgentCard.fromJSON(card(skill)), sendMessage: go, getTask: go, cancelTask: go });
    const out = await h.handle(rpc, new SDK.ServerCallContext({ requestedVersion: '1.0' }));
    if (out.error && captured) out.error = captured;
    const task = out.result?.task ?? out.result; if (task?.status && !task.status.state) task.status.state = 'TASK_STATE_UNSPECIFIED'; // 잇마루의 includeUnspecifiedTaskState
    return out;
  }
  const extensions = (id) => { const list = [...(id in f.grades ? [{ uri: 'https://itmaru.sinsan.kr/a2a/extensions/assistant-grade/v1', required: false, params: f.grades[id] }] : []), ...(f.origins.has(id) ? [{ uri: ORIGIN, required: false }] : [])]; return list.length ? { extensions: list } : {}; };
  const card = (skill) => ({ name: f.agents.get(skill).name, description: '', version: '1.0.0', capabilities: { ...(f.streaming ? { streaming: true } : {}), ...extensions(f.agents.get(skill).id) }, supportedInterfaces: [{ url: f.cardUrl ?? `${f.url}/a2a/${skill}`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], defaultInputModes: f.modes?.[f.agents.get(skill).id] ?? ['text/plain'], defaultOutputModes: ['text/plain'], skills: [] });
  // 첫 이벤트는 지금 업무, 그 뒤 상태가 바뀔 때마다 하나, 끝나면 닫는다. 이미 끝났으면 -32004, 모르는 업무는 -32001
  const FINAL = ['COMPLETED', 'FAILED', 'CANCELED', 'REJECTED', 'UNSPECIFIED'];
  function subscribe(req, res, skill, body, send) {
    f.subs += 1; const t = f.tasks.get(body.params.id);
    if (typeof f.subFault === 'number') return send(f.subFault, { jsonrpc: '2.0', id: body.id, error: { code: -32603, message: 'RATE_LIMIT_EXCEEDED' } }, { 'retry-after': '1' });
    if (!t || t.skill !== skill || (FINAL.includes(t.state) && t.state !== 'UNSPECIFIED')) return send(200, { jsonrpc: '2.0', id: body.id, error: { code: t?.skill === skill ? CODE.unsupported : CODE.gone, message: 'x' } });
    res.writeHead(200, { 'content-type': 'text/event-stream', connection: 'close' }); res.flushHeaders();
    const put = (result) => res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\n\n`);
    let last = t.state; let timers = [];
    const end = () => { timers.forEach(clearInterval); f.streams.delete(end); res.end(); }; f.streams.add(end);
    res.on('close', end);
    if (f.subFault === 'silent') return;
    put({ task: view(t) });
    if (f.subFault === 'mute') return;
    if (f.subFault === 'close' || FINAL.includes(last)) return end();
    timers = [setInterval(() => res.write(':\n\n'), f.aliveMs), setInterval(() => {
      if (t.state === last) return;
      last = t.state; if (t.answer) put({ artifactUpdate: { taskId: t.id, contextId: t.contextId, artifact: { artifactId: 'a1', parts: [{ text: t.answer }] } } });
      put({ statusUpdate: { taskId: t.id, contextId: t.contextId, status: { state: `TASK_STATE_${last}` } } });
      if (FINAL.includes(last)) end();
    }, 5)];
  }
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const path = new URL(req.url, 'http://x').pathname; const form = /urlencoded/.test(req.headers['content-type'] ?? ''); const body = form ? Object.fromEntries(new URLSearchParams(raw)) : raw ? JSON.parse(raw) : null; const name = body?.method ?? `${req.method} ${path}`;
    const send = (status, json, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(json)); };
    f.calls.push(name);
    if (f.down) return req.socket.destroy();
    if (path.startsWith('/api/')) return send(404, { error: 'not_found' });
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    f.used.push({ name, token, body });
    await f.gate?.(name, body, token);
    const holds = () => f.tokens.has(token) || (/^itm_[0-9a-f-]{36}\.[\w-]{43}$/.test(token) && f.prints.get(token.slice(4, 40)) === createHash('sha256').update(token.slice(41)).digest('hex'));
    if (name !== 'POST /a2a/key' && f.lose?.(name)) return req.socket.destroy();
    if (path === '/.well-known/oauth-authorization-server') return f.service ? send(200, { issuer: f.url, authorization_endpoint: `${f.url}/oauth/authorize`, token_endpoint: `${f.url}/oauth/token`, scopes_supported: ['assistant', 'link'] }) : send(404, { error: 'not_found' });
    if (name === 'POST /oauth/token') {
      if (f.tokenFault) return f.tokenFault === 'cut' ? req.socket.destroy() : send(f.tokenFault, { error: 'unavailable' });
      const c = f.codes.get(body.code); f.codes.delete(body.code);
      const ok = form && c && body.grant_type === 'authorization_code' && body.client_id === c.client_id && body.redirect_uri === c.redirect_uri && body.resource === c.resource && createHash('sha256').update(body.code_verifier).digest('base64url') === c.code_challenge;
      if (!ok) return send(400, { error: 'invalid_grant' });
      const access = randomUUID().replaceAll('-', '').padEnd(43, 'a'); f.grants.set(access, {}); return send(200, { access_token: access, token_type: 'Bearer', expires_in: 600, scope: 'link' });
    }
    const grant = f.grants.get(token);
    if (name === 'POST /a2a/key' && grant) {
      if (f.stopped) return send(503, { error: 'service_stopped' });
      const how = f.fault?.(name, body); if (how === 'before') return req.socket.destroy();
      if (grant.id && (grant.id !== body.id || grant.digest !== body.digest)) return send(409, { error: 'key_exists' });
      if (!grant.id) { Object.assign(grant, body); if (f.linked) f.prints.delete(f.linked); f.linked = body.id; f.prints.set(body.id, body.digest); } // 앞 연결은 이때 끊긴다
      return how === 'after' ? req.socket.destroy() : send(200, { id: body.id, expiresAt: f.keyUntil ?? new Date(Date.now() + 8760 * 3600_000).toISOString() });
    }
    if (!holds()) return send(401, { error: 'caller_required' });
    const strict = Boolean(f.linked) && token.slice(4, 40) === f.linked; if (strict && f.stopped) return send(503, { error: 'service_stopped' });
    if (name === 'DELETE /a2a/key') { if (!strict) return send(409, { error: 'not_a_service' }); f.prints.delete(f.linked); f.linked = null; return send(200, { ended: true }); }
    const fault = f.fault?.(name, body);
    if (fault === 'before') return req.socket.destroy();
    if (name === 'POST /a2a/key') { // 지금 열쇠를 가진 쪽만 새 지문을 등록한다. 옛 열쇠는 그 자리에서 끊긴다
      if (f.refuseKey) return send(f.refuseKey, { error: 'key_id_taken' });
      f.tokens.delete(token); f.prints.delete(token.slice(4, 40)); f.prints.set(body.id, body.digest); if (strict) f.linked = body.id;
      return fault === 'after' ? req.socket.destroy() : typeof fault === 'number' ? send(fault, {}) : send(200, { id: body.id, expiresAt: new Date(Date.now() + 8760 * 3600_000).toISOString(), movedTasks: f.moved });
    }
    if (fault === 'limit') return send(200, { jsonrpc: '2.0', id: body.id, error: { code: -32602, message: 'Invalid params', data: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'FILE_LIMIT_EXCEEDED', metadata: { maxBytes: '1000', maxFiles: '1' } }] } });
    if (fault === 413) return send(413, { error: 'too_large' });
    if (fault === 429) return send(429, { jsonrpc: '2.0', id: body.id, error: { code: -32603, message: 'RATE_LIMIT_EXCEEDED' } }, { 'retry-after': '1' });
    const got = path.match(/^\/a2a\/([0-9a-f-]{36})\/files\/([0-9a-f-]{36})$/);
    if (got) {
      f.fileGets += 1; const x = f.tasks.get(got[1])?.files?.find((y) => y.id === got[2]);
      if (typeof f.fileFault === 'number') return send(f.fileFault, { error: 'x' }); if (!x) return send(404, { error: 'not_found' });
      if (f.fileFault === 'moved') { res.writeHead(302, { location: f.elsewhere }); return res.end(); }
      res.writeHead(200, { 'content-type': x.type }); if (f.fileFault === 'cut') { res.write(x.bytes.subarray(0, 1)); return setTimeout(() => res.destroy(), 20); }
      return res.end(f.fileFault === 'corrupt' ? Buffer.from(x.bytes).fill(88) : x.bytes);
    }
    const ids = [...f.agents.keys()];
    if (path === '/a2a/cards') return f.cards ? send(200, { cards: ids.map((id) => ({ id, name: f.agents.get(id).name, alias: null, url: `${f.url}/a2a/${id}/agent-card.json` })) }) : send(404, { error: 'not_found' });
    if (path === '/.well-known/agent-card.json') return ids.length === 1 ? send(200, card(ids[0])) : send(ids.length ? 409 : 404, { error: 'card_selection_required' });
    const m = path.match(/^\/a2a\/([0-9a-f-]{36})(\/agent-card\.json)?$/);
    if (!m || !f.agents.has(m[1])) return send(404, { error: 'not_found' });
    if (m[2]) return f.brokenCards.has(f.agents.get(m[1]).id) ? send(500, { error: 'internal' }) : send(200, card(m[1]));
    if (req.headers['a2a-version'] !== '1.0') return send(200, { jsonrpc: '2.0', id: body.id, error: { code: -32009, message: 'version' } });
    f.requests.push(body);
    if (name === 'SubscribeToTask') return subscribe(req, res, m[1], body, send);
    const out = await answer(m[1], body, strict);
    if (f.fault?.(name, body) === 'after') return req.socket.destroy();
    send(200, out);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  f.url = `http://127.0.0.1:${server.address().port}`;
  // 사람이 잇마루에서 [허용]하거나 거부함: 받은 주소를 잇마루처럼 확인하고 돌아갈 주소를 낸다
  f.decide = (raw, { deny = false } = {}) => {
    const u = new URL(raw); const q = Object.fromEntries(u.searchParams); const s = f.service;
    if (u.origin + u.pathname !== `${f.url}/oauth/authorize` || q.response_type !== 'code' || q.client_id !== s.client_id || !s.redirect_uris.includes(q.redirect_uri) || q.scope !== 'link' || q.resource !== `${f.url}/a2a` || q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge) || !q.state) throw new Error('bad authorize request');
    const code = randomUUID(); if (!deny) f.codes.set(code, q);
    return { ...(deny ? { error: 'access_denied' } : { code }), state: q.state, iss: f.url };
  };
  f.cardUrlOf = (id) => `${f.url}/a2a/${[...f.agents].find(([, v]) => v.id === id)[0]}/agent-card.json`;
  f.finish = (word, answerText) => { for (const t of f.tasks.values()) if (t.state === 'WORKING' && f.executed.some((e) => e.contextId === t.contextId && e.text.includes(word))) { t.state = 'COMPLETED'; t.answer = answerText; } };
  f.move = (word, state, answer) => { for (const t of f.tasks.values()) if (f.executed.some((e) => e.contextId === t.contextId && e.text.includes(word))) { t.state = state; if (answer) t.answer = answer; } }; // 비서 앱에서 승인함 등
  f.cut = () => { for (const end of [...f.streams]) end(); }; // 열린 알림을 모두 닫는다
  f.close = () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); };
  return f;
}
