// 연결 코드 없이 잇는 비서 연결기(잇마루 samples/assistant-connector의 /link/start·/link/state)를 규약대로 흉내 낸 시험용 서버. 실제 연결기·실제 Dots가 아니다.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

export async function startFakeConnector() {
  const f = { digest: null, connected: false, subscribed: false, off: false, fault: null, url: null, starts: [], states: 0, given: null, seen: [] }; // off: 아직 켜지 않음(404), fault: 상태 번호 또는 'cut', given: 답으로 줄 주소를 바꿔 본다
  const server = createServer(async (req, res) => {
    const json = (status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    let raw = ''; for await (const c of req) raw += c;
    const key = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''; f.seen.push(key);
    if (f.fault === 'cut') return req.socket.destroy();
    if (f.fault) return json(f.fault, {}, { location: 'https://elsewhere.example/' });
    if (f.off) return json(404, {});
    if (!f.digest || createHash('sha256').update(key).digest('hex') !== f.digest) return json(401, {});
    if (req.method === 'GET' && req.url === '/link/state') { f.states++; return json(200, { connected: f.connected, subscribed: f.subscribed }); }
    if (req.method !== 'POST' || req.url !== '/link/start') return json(404, {});
    const b = JSON.parse(raw);
    if (Object.keys(b).join() !== 'account' || typeof b.account !== 'string' || !b.account.trim() || [...b.account].length > 80 || /\p{C}/u.test(b.account)) return json(400, {});
    f.starts.push(b.account);
    json(201, { url: f.given ?? `${f.url}/link/${randomBytes(16).toString('base64url')}`, expires_at: new Date(Date.now() + 600_000).toISOString() });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); f.url = `http://127.0.0.1:${server.address().port}`;
  f.close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  return f;
}
