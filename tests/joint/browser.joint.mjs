// 브라우저로 직접 눌러 보는 공동 환경. JOINT_NAME 없이 이 파일만 실행하면 JOINT_STOP 파일이 생길 때까지 켜 둔다.
// 화면이 할 수 없는 일(가짜 비서가 답하기, 방 만들기)은 JOINT_BOX 폴더의 명령 파일로 한다.
import test from 'node:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { joint, nap, GROUP, DM } from './joint.mjs';
test('브라우저', { timeout: 3_600_000 }, async (t) => {
  const box = process.env.JOINT_BOX; const j = await joint(t, { people: ['screen_one'], ports: { itmaru: 46801, ieon: 46802 } }); const s = j.services.ieon; const [p] = j.persons;
  await j.connectAt(p, 'alpha'); await j.connectAt(p, 'beta'); const b = s.w.bot('telegram', { waitMs: 60_000 }); await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true });
  const cmd = { state: async () => ({ inbox: j.inbox().map((r) => ({ id: r.id, text: r.text, answer: r.answer ?? null, origin: r.origin })), out: b.out, tasks: j.lab.sql("SELECT string_agg(id::text||' '||state,E'\\n' ORDER BY created_at) FROM itmaru.tasks"), links: j.lab.sql('SELECT count(*) FROM itmaru.service_links WHERE ended_at IS NULL'), held: !!s.held(), errors: j.gate.seen.concat(s.web.seen).filter((x) => x.status >= 400).map((x) => `${x.status} ${x.what}`) }),
    answer: async (a) => { for (const r of j.inbox()) if (r.answer === undefined) r.answer = a; return true; }, dm: async (x) => { b.say(1, x).catch(() => {}); return true; }, group: async (x) => { b.say(-100, x, { isGroup: true }).catch(() => {}); return true; }, rooms: async () => [(await s.room('알파', DM)).status, (await s.room('알파', GROUP)).status] };
  writeFileSync(join(box, 'ready.json'), JSON.stringify({ ieon: s.web.origin, itmaru: j.gate.origin, login: p.account.login, password: p.account.password }), { mode: 0o600 });
  while (!existsSync(join(box, 'stop'))) { const f = join(box, 'cmd.json'); if (existsSync(f)) { const { name, arg } = JSON.parse(readFileSync(f, 'utf8')); rmSync(f); let r; try { r = await cmd[name](arg); } catch (e) { r = { failed: String(e) }; } writeFileSync(join(box, 'out.json'), JSON.stringify(r)); } await nap(150); }
});
