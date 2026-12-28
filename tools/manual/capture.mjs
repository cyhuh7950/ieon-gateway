// 사용 설명서 그림 찍기: demo.mjs가 띄운 가짜 환경의 실제 화면을 ego-browser로 열어 번호를 붙여 찍는다.
// 사용: ego-browser nodejs -e "await import('file:///<저장소>/tools/manual/capture.mjs?info=<demo.json 전체 경로>&only=main,login')"
// → docs/images/manual/<ko|en>/<이름>.webp. 번호 설명은 shots.mjs에 있고 설명서의 그림 아래 줄과 같다(manual.test.mjs가 확인).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const q = new URL(import.meta.url).searchParams;
const { SHOTS } = await import('./shots.mjs?' + Date.now());
const info = JSON.parse(readFileSync(q.get('info'), 'utf8')); const EN = info.lang === 'en';
const only = q.get('only')?.split(',').filter(Boolean);
const OUT = q.get('out') ?? join(fileURLToPath(new URL('../../docs/images/manual/', import.meta.url)), info.lang); mkdirSync(OUT, { recursive: true });
// 묶음(화면 주인)마다 주소 이름을 달리해 쿠키가 섞이지 않게(이 PC에서 쓰는 이어온 127.0.0.1과도)
const laneOf = (s) => s.base + (s.as ?? '');
const at = (s) => (s.base === 'app' ? info.app : info[s.base].replace('127.0.0.1', laneOf(s) + '.localhost'));
const NAME = 'ieon manual pictures';
const task = (await listTaskSpaces()).some((s) => s.name === NAME) ? await useTaskSpace(NAME) : await createTaskSpace(NAME);

// 화면 안 도우미: 'css' 또는 'css >> 글자'(글자가 든 가장 안쪽 것)
const HELP = `window.__f = (s) => { const [css, text] = s.split(' >> '); const vis = (e) => e.getClientRects().length > 0; const all = [...document.querySelectorAll(css)].filter((e) => vis(e) && (!text || e.textContent.includes(text))); return text ? all.sort((a, b) => a.textContent.length - b.textContent.length)[0] : all[0]; };
window.__c = (s) => { const e = window.__f(s); if (!e) throw new Error('없음: ' + s); e.click(); return true; };
window.__set = (s, v) => { const e = window.__f(s); if (!e) throw new Error('없음: ' + s); const p = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement : e.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; };
window.__open = (s) => { const d = window.__f(s).closest('details'); d.open = true; return true; };
window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; true`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ev, sel, ms = 6000) => { for (const end = Date.now() + ms; ; await sleep(120)) { if (await ev(`(() => { ${HELP}; return Boolean(window.__f(${JSON.stringify(sel)})); })()`)) return; if (Date.now() > end) throw new Error('기다려도 없음: ' + sel); } };
const fail = [];
async function lane(page, shots) {
 const ev = (js) => page.evaluate(js); let ready = false;
 for (const s of shots) {
  const t0 = Date.now();
  try {
    const [w, h] = s.size ?? [1180, 760];
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s.scale ?? 1.25, mobile: false });
    await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    if (EN) await page.cdp('Emulation.setLocaleOverride', { locale: 'en-US' }).catch(() => {});
    const base = at(s);
    if (!ready) {
      await page.goto(base + (s.base === 'app' ? '/' : '/health'));
      await ev(s.base === 'app' ? `localStorage.clear(); localStorage.setItem('ieon_lang', '${info.lang}'); true` : `(async () => { document.cookie = 'ieon_lang=${info.lang}; path=/'; ${s.as === undefined ? '' : `const r = await fetch('/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(s.as === 'admin' ? { password: info.password } : info.members[s.as]))} }); if (!r.ok) throw new Error('login ' + r.status);`} return true; })()`);
      ready = true;
    } else if (s.path) await page.goto('about:blank'); // 주소의 # 뒤만 다르면 새로 열리지 않으므로
    await page.goto(base + (s.path ?? '/'));
    await sleep(300); await ev(HELP);
    for (const step of s.steps ?? []) {
      const x = typeof step === 'function' ? step({ EN, info }) : step;
      if (typeof x === 'number') await sleep(x); else if (x.startsWith('wait ')) await until(ev, x.slice(5)); else await ev(`(async () => { ${x} ; return true; })()`);
      await ev(HELP);
    }
    await sleep(350);
    // 그림에 이 PC의 폴더·임시 주소·열쇠가 남지 않게 예시 값으로 바꿔 보여 준다
    await ev(`(() => { const fix = (x) => x.replace(/[A-Z]:[\\/](?:Users|Project)[\\/][^\\s"]*?[\\/]work/g, 'D:/work').replace(/http:\\/\\/([a-z.]*localhost|127\\.0\\.0\\.1):\\d+/g, '${s.base === 'pc' && s.itmaru !== false ? 'https://itmaru.example.com' : 'https://hub.example.com'}').replace(/http%3A%2F%2F[a-z.]*localhost%3A\\d+/g, 'https%3A%2F%2Fhub.example.com').replace(/([a-z.]*localhost|127\\.0\\.0\\.1):\\d+/g, 'hub.example.com').replace(/\\b(ieon|iak|key)_[\\w-]{16,}/g, '$1_${EN ? 'example' : '예시'}…').replace(/\\b[0-9a-f]{40,}\\b/g, '${EN ? 'example-key' : '예시-키'}…');
      const say = ${JSON.stringify(EN ? { 승인: 'Approval', '매번 묻기': 'Ask every time', '기본 봇': 'Default bot', 'dots, 도츠': 'dots' } : {})}; const put = (x) => say[x.trim()] ?? fix(x)${EN ? ".replace(/(\\d+)\\. (\\d+)\\. (오전|오후) (\\d+:\\d+)/g, (_, m, d, h, t) => m + '/' + d + ', ' + t + (h === '오전' ? ' AM' : ' PM'))" : ''}; // 가짜 비서가 주는 한국어 이름
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const v = put(n.data); if (v !== n.data) n.data = v; }
      for (const e of document.querySelectorAll('input,textarea')) { const v = put(e.value); if (v !== e.value) e.value = v; } return true; })()`);
    await ev(`document.querySelectorAll('#toast, .toast, #status').forEach((e) => { e.style.display = 'none'; }); true`); // 잠깐 뜨는 안내가 버튼을 가리지 않게
    const marks = (s.marks ?? []).map((m) => (EN && m[3] ? m[3] : m[0]));
    const r = await ev(`(() => { ${HELP}; document.querySelectorAll('.__m').forEach((e) => e.remove()); const missing = [];
      const top = ${JSON.stringify(s.clip ?? null)} ? window.__f(${JSON.stringify(s.clip ?? 'body')}) : null;
      ${JSON.stringify(s.scroll ?? '')} && window.__f(${JSON.stringify(s.scroll ?? 'body')}).scrollIntoView({ block: 'start' });
      const used = [];
      ${JSON.stringify(marks)}.forEach((sel, i) => { const e = window.__f(sel); if (!e) { missing.push(sel); return; } const b = e.getBoundingClientRect(); const d = document.createElement('div'); d.className = '__m'; d.textContent = i + 1;
        let x = Math.max(1, b.left - 11), y = Math.max(1, b.top - 11); while (used.some(([p, q]) => Math.abs(p - x) < 21 && Math.abs(q - y) < 21)) x += 22; used.push([x, y]);
        if (b.bottom < 0 || b.top > innerHeight || b.left > innerWidth) missing.push('화면 밖 ' + sel);
        d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;width:22px;height:22px;border-radius:50%;background:#c62828;color:#fff;font:700 12px/20px sans-serif;text-align:center;border:1.5px solid #fff;left:' + x + 'px;top:' + y + 'px'; (document.querySelector('dialog[open]') ?? document.body).append(d); });
      const c = top?.getBoundingClientRect(); return { missing, clip: c ? { x: Math.max(0, c.left - 14), y: Math.max(0, c.top - 14), width: Math.min(innerWidth, c.width + 28), height: Math.min(innerHeight - Math.max(0, c.top - 14), c.height + 28) } : null, text: document.body.innerText.slice(0, 80) }; })()`);
    if (r.missing.length) fail.push(`${s.name}: ${r.missing.join(' | ')}`);
    const { data } = await page.cdp('Page.captureScreenshot', { format: 'webp', quality: 82, ...(r.clip ? { clip: { ...r.clip, scale: 1 } } : {}) });
    writeFileSync(join(OUT, s.name + '.webp'), Buffer.from(data, 'base64'));
  } catch (e) { fail.push(`${s.name}: ${String(e.message).slice(0, 200)}`); }
  if (Date.now() - t0 > 7000) console.log('느림', s.name, Date.now() - t0);
 }
}
const lanes = Object.values(Object.groupBy(SHOTS.filter((s) => !only || only.includes(s.name)), (s) => laneOf(s) + (s.path?.startsWith('/settings') ? ' 설정' : '')));
const queue = [...lanes].sort((a, b) => b.length - a.length);
const have = await task.pages(); while (have.length < Math.min(6, lanes.length)) have.push(await task.newPage());
await Promise.all(have.slice(0, 6).map(async (page) => { for (let l; (l = queue.shift());) await lane(page, l); }));
console.log(fail.length ? '안 됨\n' + fail.join('\n') : '모두 찍음');
