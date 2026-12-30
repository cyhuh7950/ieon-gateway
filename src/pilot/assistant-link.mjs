// F67 잇마루와 직접 잇기: 사용자가 [잇마루 연결]을 누르고 잇마루에서 한 번 허용하면 열쇠까지 스스로 마무리한다(설계 PERSONAL_ASSISTANTS의 F67).
// - 열쇠 원문은 이어온 서버의 비밀 파일에만 둔다. 잇마루에는 번호와 지문(SHA-256)만 보낸다. 주소·코드·열쇠는 기록하지 않는다.
// - 돌아온 답은 시작한 사람·로그인·잇마루의 것일 때 한 번만 받는다. 새 열쇠로 카드를 읽은 뒤에만 앞 열쇠를 버린다.
// - 단계(비밀 파일의 join:<사용자>): asked(허용 기다림) → token(코드 바꾸는 중) → registering(지문 등록) → checking(카드 읽기)
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { t } from '../i18n/index.mjs';
import { ItmaruError } from './itmaru-client.mjs';

export const INTRO_PATH = '/itmaru-client.json';
export const LINK_PAGE = '/assistants';
export const introduction = (origin) => ({ client_id: origin + INTRO_PATH, client_name: t('assistants.pair_name'), client_uri: origin + LINK_PAGE, redirect_uris: [origin + LINK_PAGE], token_endpoint_auth_method: 'none' });
// 사람·방 번호: 이은 연결의 비밀값으로 만들어 메신저의 번호를 알 수 없고, 같은 사람과 방은 늘 같다
export const refOf = (salt, kind, name) => createHmac('sha256', salt).update(`${kind}:${name}`).digest('base64url').slice(0, 32);

const PREFIX = 'join:';
const secret = () => randomBytes(32).toString('base64url');
const digestOf = (token) => createHash('sha256').update(token.slice(41)).digest('hex');
const FAILED = { http: 409, code: 'itmaru_link_failed' };

// adopt(userId, { base, token, id, expiresAt }, list): 새 열쇠를 쓰기 시작한다, retire(열쇠): 잇마루에서 없앤다, failed(userId, code): 화면에 까닭을 남긴다
export function createLinks({ secrets, client, timing: T, alive, backoff, adopt, retire, failed }) {
  const keyOf = (userId) => PREFIX + userId;
  const get = (userId) => secrets.get(keyOf(userId));
  const put = (userId, j) => secrets.set(keyOf(userId), j);
  const support = new Map(); // 잇마루 주소 → { at, ok }
  const running = new Map();

  // 직접 잇기를 받는 잇마루인가: true | false | null(닿지 않아 모름)
  async function supported(base, force = false) {
    const seen = support.get(base); if (seen && (seen.ok || !force) && Date.now() - seen.at < T.supportMs) return seen.ok;
    try { const ok = await client.standard.takesLinks(base); support.set(base, { at: Date.now(), ok }); return ok; } catch (e) { if (!(e instanceof ItmaruError)) throw e; return seen?.ok ?? null; }
  }
  const used = (j) => ['registering', 'checking'].includes(j?.stage); // 잇마루에 등록됐을 수 있는 열쇠
  function cancel(userId) { const j = get(userId); if (!j) return; secrets.drop(keyOf(userId)); if (used(j)) retire(j); }

  const run = (userId) => { if (!running.has(userId)) running.set(userId, complete(userId).finally(() => running.delete(userId))); return running.get(userId); };
  async function complete(userId) {
    let j = get(userId); const { id } = j;
    const held = () => { alive(); return get(userId)?.id === id; };
    const gone = () => { retire(j); return FAILED; }; // 기다리는 사이 끊었거나 다시 시작함
    const later = () => { put(userId, { ...j, n: j.n + 1, at: Date.now() + backoff(j.n) }); return { http: 202 }; };
    const fail = () => { secrets.drop(keyOf(userId)); retire(j); failed(userId, FAILED.code); return FAILED; };
    if (j.stage === 'registering') {
      let expiresAt = null; let sure = false;
      try { ({ expiresAt } = await client.standard.registerLink(j.base, j.access, { id, digest: digestOf(j.token) })); sure = true; } catch (e) {
        if (!(e instanceof ItmaruError)) throw e;
        if (!held()) return gone();
        if (!(e.definite && e.code !== 'itmaru_busy') && Date.now() < j.until) return later(); // 답을 잃음 → 같은 번호와 지문으로 다시
      }
      if (!held()) return gone();
      if (!sure) { // 거절됐거나 기한이 지남: 앞서 보낸 것이 등록됐는지 새 열쇠로 묻는다
        try { await client.standard.probe(j.base, j.token); } catch (e) { if (!(e instanceof ItmaruError)) throw e; if (!held()) return gone(); return e.code === 'itmaru_unauthorized' ? fail() : later(); }
        if (!held()) return gone();
      }
      j = { stage: 'checking', base: j.base, id, token: j.token, expiresAt, n: 0, at: 0 }; put(userId, j);
    }
    let list; try { list = await client.standard.catalog(j.base, j.token); } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      if (!held()) return gone();
      return e.code === 'itmaru_unauthorized' ? fail() : later();
    }
    if (!held()) return gone();
    adopt(userId, j, list); secrets.drop(keyOf(userId));
    return { http: 200, count: list.length };
  }

  return {
    supported, cancel, known: (base) => support.get(base)?.ok === true,
    busy: (userId) => { const s = get(userId)?.stage; return Boolean(s) && s !== 'asked'; },
    async start(userId, { login, base, origin }) {
      const ok = origin ? await supported(base, true) : false; alive();
      if (!ok) return ok === null ? { http: 502, code: 'itmaru_link_off' } : { http: 409, code: 'itmaru_not_supported' };
      cancel(userId);
      const id = randomUUID(); const j = { stage: 'asked', state: secret(), login, base, origin, id, token: `itm_${id}.${secret()}`, verifier: secret(), until: Date.now() + T.linkMs }; put(userId, j);
      const q = new URLSearchParams({ response_type: 'code', client_id: origin + INTRO_PATH, redirect_uri: origin + LINK_PAGE, scope: 'link', resource: `${base}/a2a`, code_challenge: createHash('sha256').update(j.verifier).digest('base64url'), code_challenge_method: 'S256', state: j.state });
      return { http: 200, url: `${base}/oauth/authorize?${q}` };
    },
    async finish(userId, { login, state, code, iss, error }) {
      const j = get(userId); const no = { http: 400, code: 'itmaru_link_mismatch' };
      if (j?.stage !== 'asked' || typeof state !== 'string' || j.state !== state || j.login !== login || Date.now() > j.until) return no;
      put(userId, { stage: 'token', id: j.id }); // 여기서부터 같은 답은 다시 받지 않는다
      const stop = (r) => { if (get(userId)?.id === j.id) secrets.drop(keyOf(userId)); return r; };
      if (iss !== j.base) return stop(no);
      if (error !== undefined || typeof code !== 'string' || !code || code.length > 2000) return stop({ http: 400, code: error === 'access_denied' ? 'itmaru_pair_denied' : FAILED.code });
      let g; try { g = await client.standard.linkToken(j.base, { grant_type: 'authorization_code', code, code_verifier: j.verifier, client_id: j.origin + INTRO_PATH, redirect_uri: j.origin + LINK_PAGE, resource: `${j.base}/a2a` }); } catch (e) {
        if (!(e instanceof ItmaruError)) throw e; alive();
        return stop(e.definite && e.code !== 'itmaru_busy' ? FAILED : { http: 502, code: 'itmaru_link_off' });
      }
      alive(); if (get(userId)?.id !== j.id) return FAILED;
      put(userId, { stage: 'registering', base: j.base, id: j.id, token: j.token, access: g.token, until: Date.now() + g.ms, n: 0, at: 0 });
      return run(userId);
    },
    // 마무리하지 못한 것들. 허용을 기다리다 오래된 것과, 코드를 바꾸다 서버가 꺼진 것은 버린다
    due(now) {
      const out = [];
      for (const name of secrets.names(PREFIX)) {
        const j = secrets.get(name); const userId = name.slice(PREFIX.length);
        if (j.stage === 'asked' && j.until < now) secrets.drop(name); else if (used(j) && j.at <= now && !running.has(userId)) out.push(userId);
      }
      return out;
    },
    run,
    sweep() { for (const name of secrets.names(PREFIX)) if (secrets.get(name).stage === 'token') secrets.drop(name); },
  };
}
