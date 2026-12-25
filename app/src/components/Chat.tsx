import { t } from "../lib/i18n";
// 1:1 대화: 기록·질문·답·카드(허락·확인 필요·상태)·다시 보내기, 머리에서 AI 직원 이름·아이콘 바꾸기(AP-3b).
import { useCallback, useEffect, useRef, useState } from "react";
import { RETRYABLE, newKey, type Card, type Client, type Conversation } from "../lib/api";
import { ROOM_ERR, staffName } from "../lib/rooms";
import { ENGINE, errText } from "../lib/texts";
import { failText, progressOf } from "../lib/wait";
import { Avatar, BLOCKING, CardView, Composer, codeOf, type OnEvent } from "./common";
import { Files } from "./Files";
import type { AFile } from "../lib/files";
import { addFiles, canAttach } from "../lib/attach";
import { LiveBar, MicButton, ReadButton, SpeakerToggle, useAutoRead, useVoice } from "./Voice";

type Item = { id: string; question: string; key: string; requestId?: string; state: "sending" | "queued" | "done" | "failed" | "unknown" | "rejected" | "stopped" | "abandoned"; stopping?: boolean; waiting?: boolean; canStopWaiting?: boolean; reason?: string | null; answer?: string; files?: AFile[] | null; errorCode?: string | null; retried?: boolean; voice?: boolean; attached?: string[]; picked?: File[] };

export function ChatScreen({ api, conv: conv0, onBack, onEvent, onLost }: { api: Client; conv: Conversation; onBack: () => void; onEvent: OnEvent; onLost: () => void }) {
  const [conv, setConv] = useState(conv0);
  const id = conv.conversationId;
  const [items, setItems] = useState<Item[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<File[]>([]); // F52-l: 비서에게 보낼 파일
  const pickRef = useRef<HTMLInputElement>(null);
  const attach = canAttach(conv);
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [byVoice, setByVoice] = useState(false); // 이번 입력에 말로 쓴 글이 들어갔는지(대화에 🎤 표시)
  const voiceAsk = useRef<(q: string) => Promise<string>>(async () => "");
  const v = useVoice({ api, conversationId: id, ask: (q) => voiceAsk.current(q) }); // V2: 실시간 대화가 보낸 질문도 여기 쌓임
  const endRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items); itemsRef.current = items;
  const fail = useCallback((x: unknown) => { const c = codeOf(x); if (c === "unauthorized") onLost(); else setNote(errText(c)); }, [onLost]);
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const loadCards = useCallback(async () => { try { setCards(await api.cards(id)); } catch (x) { fail(x); } }, [api, id, fail]);
  useEffect(() => {
    (async () => {
      try { setItems((await api.messages(id)).map((m) => ({ id: m.requestId, key: m.requestId, requestId: m.requestId, question: m.question, answer: m.answer, files: m.files, attached: m.attached, state: "done" }))); }
      catch (x) { fail(x); }
      setLoaded(true);
      loadCards();
    })();
  }, [api, id, fail, loadCards]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [items, cards]);

  const refresh = useCallback(async (requestId: string) => {
    const it = itemsRef.current.find((x) => x.requestId === requestId);
    if (!it) return;
    try {
      const r = await api.request(requestId);
      patch(it.key, progressOf(r));
      if (r.status !== "queued") loadCards();
    } catch (x) { fail(x); }
  }, [api, loadCards, fail]);

  // 새 소식: 이 대화의 요청·승인만. 놓친 소식에 대비해 처리 중이면 5초마다도 확인.
  useEffect(() => onEvent((e) => {
    if (e.data?.conversationId !== id) return;
    if (e.event === "request" && e.data.requestId && e.data.status !== "queued") refresh(e.data.requestId);
    if (e.event === "approval" || e.data.status === "approval_required") loadCards();
  }), [onEvent, id, refresh, loadCards]);
  useEffect(() => {
    const tv = setInterval(() => { itemsRef.current.filter((x) => x.state === "queued" && x.requestId).forEach((x) => refresh(x.requestId!)); }, 5000);
    return () => clearInterval(tv);
  }, [refresh]);

  const send = async (question: string, key: string, existing?: Item, voice = existing?.voice ?? false, files = existing?.picked ?? []) => {
    if (existing && existing.key === key) patch(key, { state: "sending", errorCode: null });
    else {
      if (existing) patch(existing.key, { retried: true });
      setItems((xs) => [...xs, { id: key, key, question, state: "sending", voice, attached: files.map((f) => f.name), picked: files }]);
    }
    try {
      const ids = files.length ? await api.upload(id, files) : [];
      const requestId = await api.ask(id, question, key, ids);
      patch(key, { requestId, state: "queued", picked: undefined });
    } catch (x) {
      const c = codeOf(x);
      if (c === "unauthorized") return onLost();
      const file = (x as { file?: string }).file;
      if (file && c !== "network" && !existing) { // 올리지 못한 파일이 있음: 아무것도 보내지 않았으므로 쓰던 글과 고른 파일을 돌려놓는다
        setItems((xs) => xs.filter((it) => it.key !== key)); setText((now) => now || question); setPicked(files); setNote(`${errText(c)} (${file})`); return;
      }
      patch(key, { state: "rejected", errorCode: c });
      loadCards();
    }
  };
  // 서버에 닿았는지 모르는 실패(network)는 같은 요청 열쇠로 — 서버가 같은 질문을 두 번 보내지 않는다.
  const retry = (it: Item) => send(it.question, it.errorCode === "network" && it.state === "rejected" ? it.key : newKey(), it);
  const decide = async (approvalId: string, d: "allow" | "deny" | "done" | "drop") => { try { await api.decide(approvalId, d); } catch (x) { fail(x); } loadCards(); };
  // RC2: 이 질문만 멈추기
  const stop = async (it: Item) => {
    if (!it.requestId) return;
    patch(it.key, { stopping: true });
    try { const s = await api.stop(it.requestId); if (s === "cancelled") patch(it.key, { state: "stopped" }); }
    catch (x) { const c = codeOf(x); patch(it.key, { stopping: false, ...(c === "stop_waiting_offered" ? { canStopWaiting: true } : {}) }); setNote(c === "stop_unsupported" ? t('app.chat.14') : c === "not_running" ? t('app.chat.15') : errText(c)); }
    refresh(it.requestId);
  };
  // F52: 비서를 그만 기다리기(되돌릴 수 없어 한 번 묻는다)
  const quit = async (requestId: string) => { if (!confirm(t('common.wait.ask'))) return; try { await api.stopWaiting(requestId); } catch (x) { fail(x); } loadCards(); refresh(requestId); };
  const review = async (requestId: string, executed: boolean) => { try { await api.review(requestId, executed); } catch (x) { fail(x); } loadCards(); refresh(requestId); };
  // V2 실시간 대화(가)의 ask_session: 일반 질문으로 보내고(🎤 표시) 요청 번호를 돌려준다. 처리 중이면 busy
  voiceAsk.current = async (question: string) => {
    if (itemsRef.current.some((x) => x.state === "sending" || x.state === "queued")) throw Object.assign(new Error("busy"), { code: "busy" });
    const key = newKey();
    setItems((xs) => [...xs, { id: key, key, question, state: "sending", voice: true }]);
    try { const requestId = await api.ask(id, question, key); patch(key, { requestId, state: "queued" }); return requestId; }
    catch (x) { const c = codeOf(x); patch(key, { state: "rejected", errorCode: c }); loadCards(); throw Object.assign(new Error(c), { code: c }); }
  };
  useAutoRead(v, items.map((x) => ({ id: x.key, text: x.state === "done" ? x.answer : null })), loaded);
  const blocked = cards.some((c) => BLOCKING.has(c.kind)) || items.some((x) => x.state === "sending" || x.state === "queued");

  return (
    <main className="chat">
      <header className="bar">
        <button className="ghost" onClick={onBack} aria-label={t('app.chat.12')}>‹</button>
        <Avatar c={conv} />
        <span className="who"><b>{staffName(conv)}</b><small>{[conv.staff?.roleName, ENGINE[conv.engine] ?? conv.engine].filter(Boolean).join(" · ")}</small></span>
        <SpeakerToggle v={v} />
        <button className="ghost" onClick={() => setEditing((x) => !x)} aria-label={t('app.chat.13')} aria-expanded={editing}>✎</button>
      </header>
      {editing && <StaffForm api={api} conv={conv} onDone={(c) => { setConv(c); setEditing(false); }} onLost={onLost}
        busy={items.some((x) => x.state === "sending" || x.state === "queued")} onCleared={() => { setItems([]); setEditing(false); }} />}
      <section className="log" aria-live="polite">
        {items.length === 0 && <p className="center muted">{blocked ? t('app.chat.16') : t('app.chat.17')}</p>}
        {items.map((it) => (
          <div key={it.id} className="turn">
            <p className="bubble me">{it.voice && <span className="via">{t('app.chat.2')}</span>}{it.question}{!!it.attached?.length && <span className="sent">📎 {it.attached.join(", ")}</span>}</p>
            {it.state === "sending" && <p className="bubble ai muted">{t('app.chat.3')}</p>}
            {it.state === "queued" && <div className="ai-wrap"><p className="bubble ai muted">{it.waiting ? t('common.wait.approval') : it.stopping && !it.canStopWaiting ? t('app.chat.18') : t('app.chat.19')}</p>{it.canStopWaiting && it.requestId ? <button className="small" onClick={() => quit(it.requestId!)}>{t('common.wait.stop')}</button> : !it.stopping && <button className="small" onClick={() => stop(it)}>{t('app.chat.4')}</button>}</div>}
            {it.state === "stopped" && <p className="bubble ai muted">{t('app.chat.5')}</p>}
            {it.state === "abandoned" && <p className="bubble ai muted">{t('common.wait.stopped')}</p>}
            {it.state === "done" && <div className="ai-wrap"><p className="bubble ai">{it.answer}</p><ReadButton v={v} text={it.answer ?? ""} /><Files api={api} files={it.files} /></div>}
            {it.state === "unknown" && <p className="bubble ai warn">{t('app.chat.23')}</p>}
            {(it.state === "failed" || it.state === "rejected") && (
              <div className="bubble ai err">
                <p>{failText(it.errorCode, it.reason)}</p>
                {RETRYABLE.has(it.errorCode ?? "") && !it.retried && <button className="small" onClick={() => retry(it)}>{t('app.chat.6')}</button>}
              </div>
            )}
          </div>
        ))}
        {cards.map((c, i) => <CardView key={c.approvalId ?? c.kind + i} c={c} decide={decide} review={review} quit={quit} />)}
        {note && <p className="note err" role="alert">{note}</p>}
        <div ref={endRef} />
      </section>
      {v.hint && <p className="note info vhint" role="status">{v.hint} <button className="link" onClick={() => v.setHint("")}>{t('app.chat.7')}</button></p>}
      {v.notice}
      <LiveBar v={v} />
      {picked.length > 0 && <div className="files picked">{picked.map((f, i) => <button key={i + f.name} className="small" aria-label={t('common.attach.remove', { name: f.name })} onClick={() => setPicked((xs) => xs.filter((_, n) => n !== i))}>{f.name} ✕</button>)}</div>}
      <Composer ready={picked.length > 0} value={text} onChange={(x) => { setText(x); if (!x.trim()) setByVoice(false); }} disabled={blocked}
        left={<>
          <MicButton v={v} onText={(s) => { setText((x) => (x.trim() ? x.trim() + " " : "") + s); setByVoice(true); }} />
          {attach !== "hidden" && <button type="button" className="mic" disabled={blocked} aria-label={t('common.attach.add')} onClick={() => { if (attach === "no") setNote(errText("assistant_no_files")); else pickRef.current?.click(); }}>📎</button>}
          <input ref={pickRef} type="file" multiple hidden onChange={(e) => { const r = addFiles(picked, [...(e.target.files ?? [])]); e.target.value = ""; setPicked(r.files); setNote(r.error ? errText(r.error) : ""); }} />
        </>} placeholder={blocked ? t('app.chat.20') : t('app.chat.21')}
        onSubmit={() => { const q = text.trim(); setText(""); setNote(""); setPicked([]); send(q, newKey(), undefined, byVoice, picked); setByVoice(false); }} />
    </main>
  );
}

// 이름(@이름으로 부를 이름)·아이콘. 역할은 웹 화면에서 — 여기서는 지금 역할을 그대로 둔다.
function StaffForm({ api, conv, onDone, onLost, busy: working, onCleared }: { api: Client; conv: Conversation; onDone: (c: Conversation) => void; onLost: () => void; busy: boolean; onCleared: () => void }) {
  const [name, setName] = useState(staffName(conv));
  const [icon, setIcon] = useState(conv.staff?.icon ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const s = await api.setStaff(conv.conversationId, { name: name.trim(), icon: icon.trim() || null, roleId: conv.staff?.roleId ?? null });
      onDone({ ...conv, staff: { ...conv.staff, ...s } });
    } catch (x) { const c = codeOf(x); if (c === "unauthorized") onLost(); else setErr(ROOM_ERR[c] ?? errText(c)); } finally { setBusy(false); }
  };
  return (
    <form className="sheet" onSubmit={save}>
      <div className="grid2">
        <label>{t('app.chat.24')}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required /></label>
        <label>{t('app.chat.8')}<input value={icon} onChange={(e) => setIcon(e.target.value)} placeholder="🛠" className="icon-in" /></label>
      </div>
      <small className="muted">{t('app.chat.9', { role_name: conv.staff?.roleName ? t('app.chat.1', { role_name: conv.staff.roleName }) : "" })}</small>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary" disabled={busy}>{t('app.chat.10')}</button>
      <button type="button" className="link danger" disabled={working} onClick={async () => {
        if (!confirm(t('app.chat.22'))) return;
        try { await api.deleteMessages(conv.conversationId); onCleared(); } catch (x) { const c = codeOf(x); if (c === "unauthorized") onLost(); else setErr(errText(c)); }
      }}>{t('app.chat.11')}</button>
    </form>
  );
}
