// F52-l: 비서에게 보낼 파일 고르기의 규칙(한도는 서버와 같음 — 마지막 판단은 서버)
import type { Conversation } from "./api";

const MAX = { bytes: 20 * 1024 * 1024, count: 10 };
// 단추: 비서 대화에만. 파일을 받지 못하는 비서면 눌렀을 때 까닭을 알린다. 예전 서버(값 없음)에는 보이지 않는다
export const canAttach = (c: Conversation): "yes" | "no" | "hidden" => (c.takesFiles === undefined ? "hidden" : c.takesFiles ? "yes" : "no");
// 한도를 넘으면 앞서 고른 것을 그대로 둔다
export function addFiles(had: File[], more: File[]): { files: File[]; error: string | null } {
  const files = [...had, ...more];
  const error = more.some((f) => !f.size) ? "file_empty" : files.length > MAX.count ? "assistant_files_many" : files.reduce((n, f) => n + f.size, 0) > MAX.bytes ? "assistant_files_big" : null;
  return error ? { files: had, error } : { files, error };
}
