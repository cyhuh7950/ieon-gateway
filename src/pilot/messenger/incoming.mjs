// 메신저에서 받은 파일(F52-k). 받는 일은 비서에게 보낼 때만 하고(get), 주소와 토큰은 오류에도 남기지 않는다.
// 파일 하나: { name, type, size(모르면 null), get() → Buffer }. 실패는 code: too_large | scope(권한 없음) | failed
import { UPLOAD, typeOf } from '../upload-types.mjs';

export const fileError = (code) => Object.assign(new Error(`incoming_file_${code}`), { code });
export const incoming = (name, type, size, get) => ({ name, type: typeOf(name, type), size: Number.isFinite(size) ? size : null, get });

export async function grab(url, { headers, max = UPLOAD.bytes, timeoutMs = 90_000, notHtml = false, fetchImpl = fetch } = {}) {
  let r; try { r = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) }); } catch { throw fileError('failed'); }
  const stop = async (code) => { await r.body?.cancel?.().catch(() => {}); throw fileError(code); };
  if (r.status === 401 || r.status === 403) return stop('scope');
  if (r.status !== 200) return stop('failed');
  if (notHtml && /^text\/html/i.test(r.headers.get('content-type') ?? '')) return stop('scope'); // 권한이 없으면 파일 대신 로그인 화면이 온다
  if (Number(r.headers.get('content-length')) > max) return stop('too_large');
  const chunks = []; let n = 0;
  try { for await (const c of r.body ?? []) { n += c.length; if (n > max) throw fileError('too_large'); chunks.push(c); } } catch (e) { throw e.code === 'too_large' ? e : fileError('failed'); }
  return Buffer.concat(chunks);
}

// 한 번에 고른 여러 장은 메신저가 글 여러 개로 나눠 보낸다. 묶음 번호가 같으면 모아서 한 번만 넘긴다
export function albums(deliver, waitMs = 700) {
  const open = new Map();
  return (key, m, send) => {
    if (!key) return deliver(m, send);
    const had = open.get(key);
    const g = had ?? { m, send };
    if (had) { g.m.files.push(...m.files); g.m.text ||= m.text; g.m.called ||= m.called; g.m.forOther ||= m.forOther; clearTimeout(g.timer); } else open.set(key, g);
    g.timer = setTimeout(() => { open.delete(key); deliver(g.m, g.send); }, waitMs);
    return undefined;
  };
}
