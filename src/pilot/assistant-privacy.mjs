// 단체방 파일 비공개(2026-12-31 신산님): 다른 사람이 있는 방에는 비서의 파일·파일 이름·받는 주소·미리보기·첨부 정보를 하나도 내보내지 않는다.
// 메신저가 서버에서 읽어 가는 모든 응답을 여기서 거른다. 1:1 방과 웹·앱은 그대로 둔다.
const PUNCT = /[\\/:*?"<>|_]/;
const INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const clean = (s) => String(s ?? '').normalize('NFC').replace(INVISIBLE, '');
const LINKS = /!?\[[^\]\n]{0,300}\]\(([^()\n]{1,2000}(?:\([^()\n]{0,300}\)[^()\n]{0,2000})?)\)/g; // 마크다운 링크·그림
const URLS = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
// 파일 이름처럼 생긴 낱말(글자로 시작하는 확장자)
const FILELIKE = /[^\s"'`()[\]{}<>,]{1,200}\.[a-z][a-z0-9]{0,9}(?![a-z0-9])/i;
const extOf = (name) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1].toLowerCase() ?? null;
const stemOf = (name) => (extOf(name) ? name.slice(0, name.lastIndexOf('.')) : name);
const escape = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 이름 하나를 찾는 식: 마크다운의 \ , 바꿔 적은 기호, 빈칸 수가 달라도 찾는다
function pattern(name) {
  const body = [...name].map((c) => (/\s/.test(c) ? '\\s+' : PUNCT.test(c) ? '\\\\?[\\\\/:*?"<>|_]' : /[\w\uac00-\ud7a3]/.test(c) ? c : `\\\\?${escape(c)}`)).join('');
  return `${/^[a-z0-9]/i.test(name) ? '(?<![a-z0-9])' : ''}${body}${/[a-z0-9]$/i.test(name) ? '(?![a-z0-9])' : ''}`;
}
// 이 의뢰의 파일은 확장자를 뗀 이름도 가린다. 'file'은 이름을 모를 때 이어온이 붙인 이름이라 뺀다
const ownNames = (names) => names.flatMap((n) => { const s = stemOf(n).trim(); return s !== n && ([...s].length >= 5 || ([...s].length >= 3 && /[\d_\-.\s]/.test(s))) && /\p{L}/u.test(s) ? [n, s] : [n]; });
// 전에 오간 파일은 분명히 파일 이름인 것만(흔한 낱말까지 지우지 않게)
const oldNames = (names) => names.filter((n) => extOf(n) || /[\d_]/.test(n));

export function hideFiles(raw, { own = [], known = [], origins = [], word }) {
  let s = clean(raw);
  const mine = own.map(clean).filter((n) => n && n.toLowerCase() !== 'file');
  const hidden = (u) => own.length > 0 || origins.some((o) => u.trim().toLowerCase().startsWith(o.toLowerCase()));
  s = s.replace(LINKS, (all, u) => (hidden(u) ? word : all)).replace(URLS, (u) => (hidden(u) ? word + (u.endsWith(')') && !u.includes('(') ? ')' : '') : u));
  const all = [...new Set([...ownNames(mine), ...oldNames(known.map(clean))].flatMap((n) => [n, encodeURIComponent(n.toWellFormed())]))].filter((n) => n.trim()).sort((a, b) => b.length - a.length);
  for (let i = 0; i < all.length; i += 500) s = s.replace(new RegExp(all.slice(i, i + 500).map(pattern).join('|'), 'gi'), word);
  const exts = [...new Set(mine.map(extOf).filter(Boolean))];
  if (exts.length) s = s.replace(new RegExp(`[^\\s"'\`()[\\]{}<>,]{1,200}\\.(?:${exts.join('|')})(?![a-z0-9])`, 'gi'), word);
  return s;
}

const WHOLE = new Set(['summary', 'reason', 'target']); // 짧은 글: 파일이 나오면 통째로 안내 문구로
const PART = new Set(['answer', 'question', 'text', 'title', 'preview']);
const DROP = new Set(['files', 'attached']);

export function createFilePrivacy({ A, t }) {
  const notice = () => t('assistants.files_private');
  function context(task, conversationId) {
    const link = (task && A.link(task.linkId)) ?? A.linkOf(conversationId ?? ''); if (!link) return null;
    let made = null; // 가릴 글이 있을 때만 이름을 모은다
    return () => {
      if (made) return made;
      const files = task ? A.files(task.requestId) : []; let origin = null; try { origin = new URL(link.a2aUrl).origin; } catch { /* 주소 없음 */ }
      made = { files, own: [...new Set([...(task?.names ?? []), ...files.map((f) => f.name)])], known: A.namesOf(link.userId), origins: origin ? [origin] : [], word: t('assistants.file_hidden') };
      return made;
    };
  }
  function answer(s, c) {
    // 글 없이 파일만 만든 답은 이름을 늘어놓은 글이다
    const only = c.files.length ? t('assistants.files_only', { names: c.files.map((f) => f.name).join(', ') }) : null;
    const out = hideFiles(only && s.startsWith(only) ? t('assistants.files_ready') + s.slice(only.length) : s, c);
    return c.own.length && !c.files.length ? `${out}\n\n${notice()}` : out; // 따로 안내가 가지 않는 파일
  }
  function whole(s, c) { const x = clean(s); return FILELIKE.test(x) || hideFiles(x, c) !== x ? notice() : s; }
  function walk(v, c) {
    if (Array.isArray(v)) return v.map((x) => walk(x, c));
    if (!v || typeof v !== 'object') return v;
    const task = v.requestId ? A.task(v.requestId) : null;
    const here = task ? context(task) : v.conversationId ? context(null, v.conversationId) : c;
    if (!here) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x && typeof x === 'object' ? walk(x, here) : x])); // 비서의 것이 아니다
    return Object.fromEntries(Object.entries(v).filter(([k]) => !DROP.has(k)).map(([k, x]) => [k, typeof x !== 'string' ? walk(x, here)
      : k === 'answer' ? answer(x, here()) : PART.has(k) ? hideFiles(x, here()) : WHOLE.has(k) ? whole(x, here()) : x]));
  }
  return {
    // 메신저로 나가는 응답. roomKey: 받을 방(모르면 다른 사람이 있는 방으로 본다)
    forRoom: (roomKey, body, conversationId = null) => (roomKey && A.privateRoom(roomKey) ? body : walk(body, conversationId ? context(null, conversationId) : null)),
  };
}
