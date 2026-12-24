// F52: 비서를 기다리는 동안의 상태 — 웹 대화 화면과 같은 뜻·문구
import { errText, t } from "./i18n";
import type { RequestView } from "./api";
import type { AFile } from "./files";

export type Progress = { state?: "done" | "failed" | "unknown" | "stopped" | "abandoned"; answer?: string; files?: AFile[] | null; errorCode?: string | null; reason?: string | null; waiting?: boolean; canStopWaiting?: boolean };

export function progressOf(r: RequestView): Progress {
  if (r.status === "completed") return { state: "done", answer: r.answer ?? "", files: r.files };
  if (r.status === "failed") return { state: "failed", errorCode: r.errorCode, reason: r.reason ?? null };
  if (r.status === "unknown") return { state: "unknown", errorCode: r.errorCode };
  if (r.status === "cancelled") return { state: "stopped" };
  if (r.status === "abandoned") return { state: "abandoned" };
  return { waiting: r.waiting === "approval", canStopWaiting: Boolean(r.canStopWaiting) };
}
export const failText = (code?: string | null, reason?: string | null) => errText(code) + (reason ? " " + t('common.wait.reason', { reason }) : "");
export const waitText = (s: number) => (s < 120 ? t('common.wait.seconds', { n: s }) : s < 7200 ? t('common.wait.minutes', { n: Math.ceil(s / 60) }) : t('common.wait.hours', { n: Math.ceil(s / 3600) }));
