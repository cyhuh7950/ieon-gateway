// F52-j: 비서가 만든 파일 받기.
// - 안드로이드: 앱 안 IeonFile이 바로 받아 기기의 내려받기 폴더에 저장(큰 파일을 화면 메모리에 올리지 않음)
// - PC 설치형·웹: 받아서 저장(PC 설치형은 electron/main.cjs가 내려받기 폴더에 바로 넣고 그 폴더를 연다)
import { Capacitor, registerPlugin } from "@capacitor/core";

export type AFile = { fileId: string; name: string; size?: number | null; ready?: boolean; from?: string | null };
type Native = { save(o: { url: string; token: string; name: string }): Promise<{ uri: string }>; open(o: { uri: string }): Promise<void> };
const IeonFile = registerPlugin<Native>("IeonFile");

export class FileError extends Error { constructor(public code: "gone" | "failed") { super(code); } }
export const fileLabel = (f: AFile) => f.name + (f.size == null ? "" : " · " + (f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + " KB" : (f.size / 1048576).toFixed(1) + " MB"));

// 돌려주는 값: 이 기기에서 다시 열 수 있는 주소(안드로이드만), 없으면 null
export async function saveFile(url: string, token: string, file: AFile, f: typeof fetch): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try { return (await IeonFile.save({ url, token, name: file.name })).uri; } catch (e: any) { throw new FileError(e?.code === "gone" ? "gone" : "failed"); }
  }
  let blob: Blob;
  try {
    const r = await f(url, { headers: { authorization: "Bearer " + token } });
    if (!r.ok) throw new FileError(r.status === 404 ? "gone" : "failed");
    blob = await r.blob();
  } catch (e) { throw e instanceof FileError ? e : new FileError("failed"); }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return null;
}
export const openFile = (uri: string) => IeonFile.open({ uri });
