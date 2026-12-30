// 잇마루 열쇠 보관: DB 옆 비밀 파일(주인만 읽기). 화면·응답·로그·Git에 내보내지 않는다.
import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync, closeSync, fsyncSync, openSync } from 'node:fs';
import { dirname } from 'node:path';

export function createAssistantSecrets(path) {
  const read = () => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
  const write = (v) => {
    const tmp = `${path}.tmp`;
    // 새 열쇠를 잇마루에 등록하기 전에 디스크까지 내려가 있어야 한다. 서버가 갑자기 꺼지면 유일한 사본이다
    const fd = openSync(tmp, 'w', 0o600); try { writeFileSync(fd, JSON.stringify(v)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path); // 쓰다가 꺼져도 이전 파일이 남게
    if (process.platform !== 'win32') { const d = openSync(dirname(path), 'r'); try { fsyncSync(d); } finally { closeSync(d); } }
    try { chmodSync(path, 0o600); } catch { /* Windows는 폴더 권한을 따른다 */ }
  };
  return {
    get: (name) => read()[name] ?? null,
    names: (prefix) => Object.keys(read()).filter((n) => n.startsWith(prefix)),
    set: (name, value) => write({ ...read(), [name]: value }),
    drop: (...names) => {
      const v = read();
      if (!names.some((n) => n in v)) return;
      for (const n of names) delete v[n];
      write(v);
    },
  };
}
