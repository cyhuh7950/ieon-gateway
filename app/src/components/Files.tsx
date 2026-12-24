import { t } from "../lib/i18n";
// F52-j: 답 아래 비서가 만든 파일. 누르면 저장하고, 안드로이드는 저장한 뒤 같은 버튼으로 연다.
import { useState } from "react";
import type { Client } from "../lib/api";
import { fileLabel, openFile, type AFile } from "../lib/files";

export function Files({ api, files }: { api: Client; files?: AFile[] | null }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  if (!files?.length) return null;
  const tap = async (f: AFile) => {
    setNote("");
    if (saved[f.fileId]) { try { await openFile(saved[f.fileId]); } catch { setNote(t('app.file.no_app', { name: f.name })); } return; }
    setBusy(f.fileId);
    try { const uri = await api.saveFile(f); if (uri) setSaved((x) => ({ ...x, [f.fileId]: uri })); }
    catch (e: any) { setNote(e?.code === "gone" ? t('common.file.gone', { name: f.name }) : t('common.file.failed', { name: f.name })); }
    setBusy(null);
  };
  return (
    <div className="files">
      {files.map((f) => (f.ready === false
        ? <span key={f.fileId} className="muted">{t('common.file.app', { name: f.name, label: f.from || t('common.file.assistant') })}</span>
        : <button key={f.fileId} className="small" disabled={busy === f.fileId} aria-label={saved[f.fileId] ? t('app.file.open', { name: f.name }) : t('common.file.get', { name: f.name })} onClick={() => tap(f)}>
            {saved[f.fileId] ? "✓ " + t('app.file.open', { name: f.name }) : "⬇ " + fileLabel(f)}</button>))}
      {note && <p className="note err" role="alert">{note}</p>}
    </div>
  );
}
