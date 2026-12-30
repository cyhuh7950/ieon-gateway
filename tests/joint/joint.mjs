// F67 공동 시험 환경: 실제 잇마루(빌드한 서버·일회용 Postgres)와 실제 이어온 허브(임시 DB·실제 메신저 브리지)를 https로 붙인다.
// 비서와 메신저만 가짜다. 모델 호출·운영 DB·운영 계정·외부 접속 0. 실행은 run.mjs(WSL·Docker)로만 한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:https';
import { request } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Server } from 'node:http';
import { world, until as soon } from '../pilot/assistants-world.mjs';

// DB를 볼 때마다(docker) 이 프로세스가 잠깐 멈춘다. 바쁜 PC에서도 허브가 돌 틈을 주고, 멈춘 사이 노는 연결이 닫혀 시험의 요청이 끊기지 않게 한다
export const until = (fn, ms = 30_000) => soon(async () => (await fn()) || (await new Promise((r) => setTimeout(r, 200)), false), ms);
const listen = Server.prototype.listen; Server.prototype.listen = function (...a) { this.keepAliveTimeout = 120_000; return listen.apply(this, a); };

const { ITMARU_DIR, JOINT_TLS, NODE_EXTRA_CA_CERTS, JOINT_PUBLIC_IP } = process.env; const tls = JSON.parse(JOINT_TLS);
const at = (p) => pathToFileURL(join(ITMARU_DIR, p)).href;
// 잇마루의 시험 준비를 그대로 쓰되 공개 주소만 https 이름으로 바꾼다(제품 코드는 그대로)
const src = readFileSync(join(ITMARU_DIR, 'tests/f66/lab.mjs'), 'utf8'); const was = "port=await freePort(),base='http://127.0.0.1:'+port;";
if (src.split(was).length !== 2) throw new Error('lab.mjs가 바뀌었습니다');
writeFileSync(join(ITMARU_DIR, 'tests/f66/lab-joint.mjs'), src.replace(was, 'port=extra.JOINT_PORT,base=extra.ITMARU_PUBLIC_ORIGIN;'));
const { createLab, freePort } = await import(at('tests/f66/lab-joint.mjs'));
const { assistant, createConnector } = await import(at('tests/f66/connector.mjs'));
const { assistantApp, install } = await import(at('tests/f66/app.mjs'));
export const nap = (ms) => new Promise((r) => setTimeout(r, ms));
export const MEM = 'u_0123456789abcdef'; export const DM = 'telegram:default:1'; export const GROUP = 'telegram:default:-100';

/** https 앞단. fault(이름)이 'before'면 닿기 전에, 'after'면 처리된 뒤 답을 잃는다. seen에 오간 것을 모두 남긴다. */
async function front(t, name, ip, port, target) {
  const self = { seen: [], fault: null, origin: `https://${name}.localhost:${port}` };
  const server = createServer(tls, async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks); const what = `${req.method} ${req.url.split('?')[0]}`;
    const row = { at: Date.now(), what, url: req.url, headers: req.headers, body: body.toString(), status: null, answer: '' }; self.seen.push(row); const fault = self.fault?.(what, row);
    if (fault === 'before') return req.socket.destroy();
    const to = new URL(target()); const up = request({ host: to.hostname, port: to.port, agent: false, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-for': name === 'itmaru' ? '127.0.0.1' : '198.51.100.9' } }, (r) => {
      row.status = r.statusCode; if (fault === 'after') { r.resume(); r.on('end', () => req.socket.destroy()); return; }
      res.writeHead(r.statusCode, r.headers); r.on('data', (c) => { if (row.answer.length < 200_000) row.answer += c; res.write(c); }); r.on('end', () => res.end());
    });
    up.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end())); res.on('close', () => up.destroy()); up.end(body);
  });
  server.keepAliveTimeout = 120_000;
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, ip, ok); });
  const local = ip === '127.0.0.1' ? null : createServer(tls, (q, s) => server.emit('request', q, s)); // 이 PC의 브라우저용
  if (local) await new Promise((ok) => local.listen(port, '127.0.0.1', ok));
  t.after(() => { for (const s of [server, local]) { s?.closeAllConnections(); s?.close(); } });
  return self;
}

/** 회사가 주소로 등록하는 바깥 비서(지금의 Dots처럼). 회사 관리자가 허락하고 열쇠를 손으로 만든다 */
export async function byHand(t, j, name = 'Dots') {
  const got = []; let at; const server = createServer(tls, async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); const send = (x) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.method === 'GET') return send({ name, description: '시험 비서', version: '1', supportedInterfaces: [{ url: `${at}/rpc`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }], capabilities: {}, defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'], skills: [{ id: 'answer', name: '답하기', description: '답한다', tags: ['text'] }] });
    const { id, params } = JSON.parse(Buffer.concat(chunks)); const text = params.message.parts.map((p) => p.text ?? '').join(''); got.push({ text, origin: params.message.metadata ?? null });
    send({ jsonrpc: '2.0', id, result: { message: { messageId: randomUUID(), role: 'ROLE_AGENT', parts: [{ text: `${name}(${text})` }] } } });
  });
  const port = await freePort(); at = `https://other.localhost:${port}`; await new Promise((ok) => server.listen(port, JOINT_PUBLIC_IP, ok)); t.after(() => { server.closeAllConnections(); server.close(); });
  const admin = await j.lab.company(j.operator, 'joint-co'); const { registered: [card] } = await admin.api('/api/admin/registry/discover', { address: `${at}/.well-known/agent-card.json` });
  const caller = await admin.api('/api/admin/callers', { name: '이어온 수동' }); await admin.api('/api/admin/policies', { callerId: caller.id, skillId: card.skillId, permissions: { send: true, query: true, result: true, cancel: true } });
  await admin.api(`/api/admin/cards/${card.cardId}/check`, {}); await admin.api(`/api/admin/cards/${card.cardId}/activate`, {}); got.length = 0; // 확인하고 켠다
  const { token } = await admin.api(`/api/admin/callers/${caller.id}/credentials`, {}); // 잇마루가 만들어 한 번만 보여 주는 열쇠
  return { got, name, token };
}

export async function joint(t, { hubs = ['ieon'], people = ['person_one'], agents = { alpha: '알파', beta: '베타' }, timing, itmaru: env = {}, ports = {} } = {}) {
  const inner = await freePort(); const port = ports.itmaru ?? await freePort();
  const gate = await front(t, 'itmaru', '127.0.0.1', port, () => `http://127.0.0.1:${inner}`);
  const lab = await createLab(t, { env: { JOINT_PORT: String(inner), ITMARU_PUBLIC_ORIGIN: gate.origin, NODE_EXTRA_CA_CERTS, ITMARU_CONNECTOR_CHECK_SECONDS: '1', ITMARU_CONNECTOR_ANSWER_SECONDS: '2', ...env } });
  const operator = await lab.operator(); const names = Object.keys(agents);
  const home = await createConnector(t, { name: '시험 연결기', assistants: names.map((n) => assistant(n, agents[n])) }); await install(operator, home);
  const persons = []; for (const p of people) persons.push(await lab.person(operator, p));
  const connectAt = async (person, n) => { const app = assistantApp(lab, n); const k = await app.connect(person); const old = home.reply; home.reply = '네'; await app.enter(k.access_token); await until(async () => (await person.api(`/api/my/assistants/${n}`)).state === 'connected', 40_000); home.reply = old; return k; };
  // 비서가 받은 의뢰(연결 확인용은 뺀다). 받은 사람별로 나뉜 자리(where)를 함께 낸다
  const inbox = () => [...home.users].flatMap(([where, u]) => u.requests.map((r) => Object.assign(r, { where }))).filter((r) => r.answer !== '네');
  let auto = null; const answering = (f = (r) => `답(${r.text})`) => { clearInterval(auto); auto = f ? setInterval(() => { for (const r of inbox()) if (r.answer === undefined) { const a = f(r); if (a !== undefined) r.answer = a; } }, 30) : null; auto?.unref(); };
  t.after(() => clearInterval(auto));
  const services = {};
  for (const h of hubs) {
    let w; const web = await front(t, h, JOINT_PUBLIC_IP, ports[h] ?? await freePort(), () => w.base);
    w = await world(t, { start: async () => ({ url: gate.origin, close: async () => {} }), members: [MEM], timing: { catalogMs: 200, pollMs: 250, pollMaxMs: 1000, retryMs: 250, retryMaxMs: 1000, misses: 5, ...timing },
      config: () => ({ publicUrl: web.origin, webAccess: { modes: ['ip_allowlist'], ipAllowlist: ['198.51.100.9'], trustedProxies: ['127.0.0.1'] } }) });
    const given = { address: `${web.origin}/itmaru-client.json` }; const { digest, introduction } = await operator.api('/api/operator/services/inspect', given); await operator.api('/api/operator/services', { ...given, digest });
    const start = async (who = w.web) => { const r = await who('POST', '/v1/assistants/link', {}); if (r.status !== 200) throw new Error(JSON.stringify(r)); return r.body.url; };
    const decide = async (person, url, allow = true) => Object.fromEntries(new URL((await person.api('/api/oauth/decide', { query: new URL(url).search.slice(1), allow })).location).searchParams);
    const finish = (body, who = w.web) => who('POST', '/v1/assistants/link/done', body);
    const file = () => { try { return JSON.parse(readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8')); } catch { return {}; } };
    const find = async (name, who = w.web) => (await who('GET', '/v1/assistants')).body.assistants.find((a) => a.name === name);
    services[h] = { w, web, introduction, start, decide, finish, file, find, held: (u = 'u_sinsan') => file()[`acct:${u}`]?.token ?? null, acc: async (who = w.web) => (await who('GET', '/v1/assistants')).body.account,
      link: async (person, who = w.web) => finish(await decide(person, await start(who)), who),
      ready: (name, who = w.web) => until(async () => { const a = await find(name, who); return a?.link?.state === 'ready' && a.link.conversationId; }, 20_000),
      ask: async (conv, question, who = w.web, key = `k-${randomUUID()}`) => { const r = await who('POST', `/v1/conversations/${conv}/requests`, { question }, { 'idempotency-key': key }); if (r.status !== 202) return r; return until(async () => { const x = (await who('GET', `/v1/requests/${r.body.requestId}`)).body; return ['completed', 'failed', 'cancelled', 'unknown'].includes(x.status) && x; }, 30_000); },
      room: async (name, roomKey, on = true) => w.web('PUT', `/v1/assistants/${(await find(name)).link.linkId}/rooms`, { roomKey, on }) };
  }
  // 실패했을 때 원인을 가리는 자료: 오간 요청의 끝부분과 잇마루의 업무 상태(열쇠·본문은 빼고)
  const trace = () => [...gate.seen.slice(-25).map((x) => `${new Date(x.at).toISOString().slice(11, 23)} ${x.status} ${x.what} ${/"method":"(\w+)/.exec(x.body)?.[1] ?? ''} ${/"error":(\{[^}]*\}|"[^"]*")/.exec(x.answer)?.[1] ?? /TASK_STATE_\w+/.exec(x.answer)?.[0] ?? ''}`), lab.sql('SELECT row_to_json(t) FROM (SELECT id,state,created_at FROM itmaru.tasks ORDER BY created_at) t'), JSON.stringify(inbox().map((r) => [r.text, r.answer ?? null]))].join('\n');
  t.after(() => { if (process.env.JOINT_TRACE) console.log(trace()); });
  const pc = () => world(t, { start: async () => ({ url: gate.origin, close: async () => {} }), timing: { catalogMs: 200, pollMs: 250 } });
  return { pc, trace, lab, gate, operator, home, persons, connectAt, inbox, answering, services, app: (n) => assistantApp(lab, n) };
}
