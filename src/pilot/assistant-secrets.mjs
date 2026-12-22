// 잇마루 열쇠 보관: DB 옆 비밀 파일(주인만 읽기). 화면·응답·로그·Git에 내보내지 않는다.
import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';

export function createAssistantSecrets(path) {
  const read = () => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
  const write = (v) => {
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(v), { mode: 0o600 });
    renameSync(tmp, path); // 쓰다가 꺼져도 이전 파일이 남게
    try { chmodSync(path, 0o600); } catch { /* Windows는 폴더 권한을 따른다 */ }
  };
  return {
    get: (name) => read()[name] ?? null,
    set: (name, value) => write({ ...read(), [name]: value }),
    drop: (...names) => {
      const v = read();
      if (!names.some((n) => n in v)) return;
      for (const n of names) delete v[n];
      write(v);
    },
  };
}
