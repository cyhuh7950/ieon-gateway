// F52: 잇마루 운영자 명령이 이어온에 가입자의 열쇠를 만들고·쓰고·바꾸게 시키는 보호 폴더. 명령이 requests/<번호>.json을 두면 .working으로 이름을 바꿔 가져오고,
// results/<번호>.json에 결과를 남긴 뒤 지운다. 꺼졌다 켜지면 남은 .working부터 다시 한다(같은 번호는 두 번 해도 결과가 같다).
// 열쇠는 이어온이 만든다. 원문은 이 폴더를 지나지 않고 결과·기록에도 남기지 않는다. 만들기·바꾸기의 파일 번호가 새 열쇠의 번호다.
import { constants, closeSync, existsSync, fstatSync, fsyncSync, lstatSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const FILE = new RegExp(`^(${UUID})\\.(json|working)$`); const ID = new RegExp(`^${UUID}$`);
const MAX = 64 * 1024; const win = process.platform === 'win32';
const own = (s) => win || (!(s.mode & 0o077) && s.uid === process.getuid());
const BAD = { ok: false, error: 'bad_request' };

export function createHandover({ dir, resolveUser, assistants, log, pollMs = 1000 }) {
  const at = (...p) => join(dir, ...p); const busy = new Set();
  let closed = false; let warned = false; let keys = Promise.resolve(); // 열쇠는 한 번에 하나씩

  function safe() {
    const ok = ['', 'requests', 'results'].every((d) => { try { const s = lstatSync(at(d)); return s.isDirectory() && own(s); } catch { return false; } });
    if (!ok && !warned) log({ event: 'handover_folder', error: 'missing_or_not_private' });
    warned = !ok; return ok;
  }
  function read(path) {
    let fd;
    try {
      if (!lstatSync(path).isFile()) return null;
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); const s = fstatSync(fd);
      if (!s.isFile() || !own(s) || s.size > MAX) return null;
      const v = JSON.parse(readFileSync(fd, 'utf8')); return v?.v === 1 && typeof v.user === 'string' ? v : null;
    } catch (e) { if (e instanceof SyntaxError || e.code === 'ELOOP') return null; throw e; } finally { if (fd !== undefined) closeSync(fd); }
  }
  // 결과가 없으면(null) 아직 끝나지 않은 것: .working을 두고 다음 차례에 다시 한다
  async function handle(id, q) {
    if (!['check', 'create', 'activate', 'rotate', 'link'].includes(q?.kind) || (q.kind === 'activate' && !ID.test(q.credentialId))) return BAD;
    const userId = resolveUser(q.user); if (!userId) return { ok: false, error: 'user_not_found' };
    if (q.kind === 'link') { const r = assistants.registerStart(userId, q.assistant, q.url); return r.http === 200 ? { ok: true, userId, digest: r.digest } : BAD; } // F61: 비서 연결기의 시작 열쇠를 만들고 지문만 준다
    if (q.kind === 'check') { const s = (await assistants.finishKey(userId)) && (await assistants.keyState(userId)); return s ? { ok: true, userId, ...s } : null; } // 바꾸다 만 열쇠·대기 열쇠가 여럿이면 어느 쪽인지 정한 뒤에 답한다
    const work = { create: () => assistants.createKey(userId, id), activate: () => assistants.activateKey(userId, q.credentialId), rotate: () => assistants.rotateKey(userId, id) }[q.kind];
    const r = await (keys = keys.catch(() => {}).then(work));
    if (r.http >= 500) return null;
    if (r.http !== 200) return { ok: false, error: r.code };
    return { ok: true, userId, ...(q.kind === 'create' ? { credentialId: r.credentialId, digest: r.digest } : q.kind === 'activate' ? { cards: r.count } : { movedTasks: r.movedTasks }) };
  }
  function write(id, result) {
    const partial = at('results', `.${id}.partial`); rmSync(partial, { force: true });
    const fd = openSync(partial, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({ v: 1, ...result })); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(partial, at('results', `${id}.json`));
  }
  async function take(id) {
    const file = at('requests', `${id}.working`);
    try {
      const q = read(file); const result = await handle(id, q);
      if (closed || !result) return;
      write(id, result); rmSync(file, { force: true });
      log({ event: 'itmaru_handover', id, kind: result === BAD ? null : q.kind, ok: result.ok, error: result.error ?? null });
    } catch (e) { if (!closed) log({ event: 'itmaru_handover', id, ok: false, error: String(e?.code ?? e?.name ?? 'error').slice(0, 40) }); } finally { busy.delete(id); }
  }
  function tick() {
    if (closed || !safe()) return;
    for (const name of readdirSync(at('requests')).sort().reverse()) { // .working이 먼저
      const [, id, kind] = FILE.exec(name) ?? []; if (!id || busy.has(id)) continue;
      // 가져온 것이 남아 있는데 같은 번호가 또 오면 앞의 것부터 끝낸다
      if (kind === 'json') { if (existsSync(at('requests', `${id}.working`))) continue; try { renameSync(at('requests', name), at('requests', `${id}.working`)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; } }
      busy.add(id); take(id);
    }
  }
  const run = () => { try { tick(); } catch (e) { log({ event: 'handover_folder', error: String(e?.code ?? 'error').slice(0, 40) }); } };
  const timer = setInterval(run, pollMs); timer.unref?.();
  return { tick: run, close() { closed = true; clearInterval(timer); } };
}
