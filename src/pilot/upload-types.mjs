// 비서에게 보내는 파일(F52-k): 종류 정하기와 한도. 서버와 메신저가 함께 쓴다.
export const UPLOAD = Object.freeze({ bytes: 20 * 1024 * 1024, count: 10 }); // 한 의뢰에 합계(텔레그램 봇이 받을 수 있는 가장 큰 파일이 20MB)
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', json: 'application/json', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint', hwp: 'application/x-hwp', hwpx: 'application/hwp+zip' };
const SAME = { 'image/jpg': 'image/jpeg', 'audio/mp3': 'audio/mpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/opus': 'audio/ogg', 'application/ogg': 'audio/ogg', 'text/x-markdown': 'text/markdown' };
// 보낸 쪽이 밝힌 종류를 쓰고, 밝히지 않았으면 확장자로 정한다
export function typeOf(name, given) {
  const g = String(given ?? '').split(';')[0].trim().toLowerCase(); const ok = /^[\w.+-]+\/[\w.+-]+$/.test(g) && g !== 'application/octet-stream' && g !== 'binary/octet-stream';
  return ok ? SAME[g] ?? g : EXT[/\.([a-z0-9]{1,5})$/i.exec(String(name ?? ''))?.[1]?.toLowerCase()] ?? 'application/octet-stream';
}
// 카드가 밝힌 받을 수 있는 종류. 글과 JSON뿐이면 파일을 받지 않는 비서다
export function fileModes(list) {
  const all = [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string').map((x) => x.split(';')[0].trim().toLowerCase()).filter((x) => /^[\w.+-]+\/([\w.+-]+|\*)$/.test(x)))].slice(0, 100);
  return all.some((x) => x !== 'text/plain' && x !== 'application/json') ? all : [];
}
export const accepts = (modes, type) => modes.some((m) => m === type || SAME[m] === type || (m.endsWith('/*') && type.startsWith(m.slice(0, -1))));
