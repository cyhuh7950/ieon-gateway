// F61: 연결 코드 없이 비서 앱과 잇기. 주인이 [연결]을 누르면 비서 연결기(잇마루)에서 10분짜리 한 번 쓰는 주소를 받아 열어 주고, 앱에서 허용이 끝난 것을 스스로 알아챈다.
// - 시작 열쇠는 이어온이 만들어 비밀 파일에만 둔다. 밖으로는 지문(SHA-256)만 나간다. 연결기 하나에 주인 한 명, 열쇠 하나.
// - 주소와 열쇠는 기록하지 않는다. 주소는 누른 사람의 화면에만 답으로 준다. 기다리던 중 서버가 꺼지면 잊는다(다시 누르면 된다).
import { createHash, randomBytes } from 'node:crypto';
import { ItmaruError } from './itmaru-client.mjs';

export function createStarts({ secrets, client, timing: T, onJoined, onError }) {
  const nameOf = (userId, assistant) => `start:${userId}:${assistant}`;
  const seen = new Map(); // 이름 → { at, state }: 마지막으로 본 앱과의 이음. on | part(허용했지만 아직 받을 준비 전) | off | null(모름)
  const waits = new Map(); // 이름 → { userId, assistant, until }
  const looking = new Map();
  const keyOf = (userId, assistant) => secrets.get(nameOf(userId, assistant));

  async function read(name) {
    const key = secrets.get(name); let state = null;
    try { const r = await client.linkState(key.base, key.token); state = !r.connected ? 'off' : r.subscribed ? 'on' : 'part'; } catch (e) {
      if (!(e instanceof ItmaruError)) throw e;
      if (!e.definite) state = seen.get(name)?.state ?? null; // 잠깐 닿지 않은 것으로 끊겼다고 하지 않는다
    }
    seen.set(name, { at: Date.now(), state }); return state;
  }
  const look = (name) => { if (!looking.has(name)) looking.set(name, read(name).finally(() => looking.delete(name))); return looking.get(name); };
  const stop = (userId, assistant) => { for (const [name, w] of waits) if (w.userId === userId && (!assistant || w.assistant === assistant)) waits.delete(name); };

  return {
    look, stop,
    // 운영자 명령(보호 폴더): 연결기 주소를 받고 지문을 돌려준다. 같은 연결기면 같은 열쇠, 다른 연결기면 새 열쇠
    register(userId, assistant, base) {
      let key = keyOf(userId, assistant);
      if (key?.base !== base) { key = { base, token: `ieon_start_${randomBytes(32).toString('base64url')}` }; secrets.set(nameOf(userId, assistant), key); seen.delete(nameOf(userId, assistant)); }
      return { http: 200, digest: createHash('sha256').update(key.token).digest('hex') };
    },
    async open(userId, assistant, account) {
      const name = nameOf(userId, assistant); const key = keyOf(userId, assistant);
      if (!key) return { http: 404, code: 'not_found' };
      if (await look(name) === 'on') { waits.delete(name); await onJoined(userId, assistant); return { http: 200, connected: true }; }
      try {
        const url = await client.linkStart(key.base, key.token, account);
        waits.set(name, { userId, assistant, until: Date.now() + T.startMaxMs }); return { http: 200, url };
      } catch (e) { if (!(e instanceof ItmaruError)) throw e; return { http: e.definite ? 409 : 502, code: e.code }; }
    },
    // 화면에 내기 전에 오래된 상태를 다시 본다. 늦으면 기다리지 않고 아는 대로 낸다
    async fresh(userId, assistants) {
      const old = assistants.map((a) => nameOf(userId, a)).filter((name) => secrets.get(name) && Date.now() - (seen.get(name)?.at ?? 0) > T.startSeenMs);
      if (!old.length) return;
      let timer; await Promise.race([Promise.all(old.map((name) => look(name).catch(onError))), new Promise((r) => { timer = setTimeout(r, T.startPeekMs); })]); clearTimeout(timer);
    },
    view(userId, assistant) {
      const name = nameOf(userId, assistant); if (!keyOf(userId, assistant)) return null;
      return { state: seen.get(name)?.state ?? null, waiting: waits.has(name) };
    },
    // 허용을 기다리는 동안만 묻는다. 끝나면 한 번 알린다
    async check(name) {
      const w = waits.get(name); if (!w) return;
      if (await look(name) === 'on' && waits.get(name) === w) { waits.delete(name); await onJoined(w.userId, w.assistant); }
    },
    due(now) {
      for (const [name, w] of waits) if (w.until <= now) waits.delete(name);
      return [...waits.keys()].filter((name) => now - (seen.get(name)?.at ?? 0) >= T.startLookMs);
    },
    forget(userId, assistants) { stop(userId); secrets.drop(...assistants.map((a) => nameOf(userId, a))); for (const a of assistants) seen.delete(nameOf(userId, a)); },
  };
}
