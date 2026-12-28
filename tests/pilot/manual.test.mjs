// 사용 설명서(docs/MANUAL.md·영어판) 구성 지키기: 화면마다 여는 법·기능·목적·사용 순서·주요 항목, 안쪽 링크, 화면에 실제로 있는 버튼 이름.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SHOTS } from '../../tools/manual/shots.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8').replace(/\r/g, '');
const BOOKS = [
  { lang: 'ko', file: 'docs/MANUAL.md', part: ['## 2부', '## 3부'], need: ['여는 법', '기능·목적', '사용 순서'] },
  { lang: 'en', file: 'docs/en/MANUAL.md', part: ['## Part 2', '## Part 3'], need: ['How to open', 'What it does', 'Steps'] },
];
const slug = (h) => h.replace(/`/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
const plain = (s) => s.replace(/\{[^}]*\}/g, '…').replace(/["“”`]/g, '').replace(/\s+/g, ' ');
const screens = (b) => { const s = read(b.file); return s.slice(s.indexOf('\n' + b.part[0]), s.indexOf('\n' + b.part[1])).split(/^#### /m).slice(1); };

for (const b of BOOKS) {
  test(`설명서(${b.lang}): 안쪽 링크가 모두 실제 제목으로 감`, () => {
    const s = read(b.file); const ids = new Set([...s.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));
    assert.deepEqual([...s.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]).filter((id) => !ids.has(id)), []);
  });

  test(`설명서(${b.lang}): 2부의 모든 화면에 여는 법·기능·목적·사용 순서·주요 항목 표가 있음`, () => {
    const list = screens(b); assert.ok(list.length >= 30);
    const missing = [];
    for (const s of list) {
      const name = s.split('\n')[0];
      for (const n of b.need) if (!s.includes(`- **${n}:**`)) missing.push(`${name}: ${n}`);
      if (!s.includes('\n| --- |')) missing.push(`${name}: 표`);
    }
    assert.deepEqual(missing, []);
  });

  test(`설명서(${b.lang}): 2부 표의 버튼 이름이 화면 글자에 있음`, () => {
    let ui = ''; const add = (v) => (typeof v === 'string' ? (ui += '\n' + plain(v)) : Object.values(v).forEach(add));
    for (const f of readdirSync(new URL(`locales/${b.lang}/`, ROOT))) add(JSON.parse(read(`locales/${b.lang}/${f}`)));
    const gone = [];
    for (const s of screens(b)) for (const row of s.split('\n').filter((l) => l.startsWith('|'))) {
      for (const m of row.split('|')[1].matchAll(/\*\*([^*]+)\*\*/g)) {
        for (const p of plain(m[1]).split(/ → | \/ |→|…/).map((x) => x.trim()).filter((x) => x.length > 1 && x !== '📎')) if (!ui.includes(p)) gone.push(`${s.split('\n')[0]}: ${p}`);
      }
    }
    assert.deepEqual(gone, []);
  });
  test(`설명서(${b.lang}): 그림이 모두 있고, 그림 아래 번호 줄이 찍을 때 붙인 번호와 같음`, () => {
    const at = new URL(b.file, ROOT); const bad = []; const used = new Set();
    for (const [, src, line] of read(b.file).matchAll(/^!\[[^\]]+\]\(([^)]+\.webp)\)\n\n(.*)$/gm)) {
      const name = src.split('/').pop().replace('.webp', ''); used.add(name);
      if (!existsSync(new URL(src, at))) bad.push(`${name}: 파일 없음`);
      const want = SHOTS.find((s) => s.name === name)?.marks.map((m, i) => `${'①②③④⑤⑥⑦⑧⑨⑩⑪⑫'[i]} ${m[b.lang === 'ko' ? 1 : 2]}`).join(' · ');
      if (line !== want) bad.push(`${name}: 번호 줄이 다름`);
    }
    assert.deepEqual(bad, []); assert.deepEqual(SHOTS.map((s) => s.name).filter((n) => !used.has(n)), []);
  });
}
