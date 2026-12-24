// W4: PC 로컬 웹의 기기 설정(설계 WEB_FIRST 원칙 6). 연결부 설정 파일(connector.json)의 안전 설정 —
// 실제 실행(live)·Codex 허용 목록·연결 방식·작업 폴더 — 을 이 PC 화면에서 바꾼다. 허브 웹에서는 바꿀 수 없다.
// 다른 항목(서버 주소·토큰 파일 경로·채널·새 세션)은 그대로 둔다. 임시 파일에 쓴 뒤 바꿔치기한다.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { childEnv } from './parent-watch.mjs';
import { codexAccounts, cleanLabel, MAX_ACCOUNTS, PC_DEFAULT } from './accounts.mjs';
import { claudeAccounts } from './claude-accounts.mjs';
import { agyAccounts } from './agy-accounts.mjs';
import { grokAccounts } from './grok-accounts.mjs';
import { addFolder, removeFolder, attachWorkspace } from './workspaces.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EXCLUDED_THREAD = '01a0dadd-739f-74d2-93c5-9c405cc1019b'; // 업무 대화(AGENTS 안전 규칙)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code) => { throw Object.assign(new Error(code), { http: 400 }); };

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
function write(path, c) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n');
  renameSync(tmp, path);
}

export function readDevice(path) {
  const c = read(path);
  const allow = c.codex?.allowlist ?? [];
  return {
    live: c.live === true,
    codexThreads: allow.map((threadId) => ({ threadId, mode: c.codex?.modes?.[threadId] ?? 'warm', workingDirectory: c.codex?.workingDirectories?.[threadId] ?? null })),
    sharedServer: Boolean(c.codex?.shared?.endpoint),
    codexModel: c.codex?.model ?? null, // 2026-11-23 인수 시험: 이어온이 쓸 Codex 모델(비우면 그 PC의 Codex 기본 모델)
    claudeChannel: Boolean(c.claude?.baseUrl),
    // E1·E2: Antigravity·Grok 세션 허용 목록(세션 쪽). 계정(토큰 쪽)은 지금 PC 기본 로그인
    cliSessions: Object.entries(c.cliEngines ?? {}).flatMap(([engine, e]) => (e.allowlist ?? []).map((id) => ({ engine, sessionId: id, workingDirectory: e.workingDirectories?.[id] ?? null }))),
    // A2: 이어온 전용 Codex 계정(로그인 여부는 서버가 따로 붙인다), 엔진 기본, 대화별 선택
    codexAccounts: codexAccounts(c),
    codexDefaultAccount: c.codex?.defaultAccount ?? PC_DEFAULT,
    // 대화별로 직접 고른 것만(없으면 엔진 기본을 따름)
    codexAccountFor: Object.fromEntries(allow.filter((t) => c.codex?.accountFor?.[t]).map((t) => [t, c.codex.accountFor[t]])),
    // A2-b: 이어온 전용 Claude 계정(PC), 엔진 기본
    claudeAccounts: claudeAccounts(c),
    claudeDefaultAccount: c.claudeAccounts?.defaultAccount ?? PC_DEFAULT,
    claudeAccountFor: { ...(c.claudeAccounts?.accountFor ?? {}) },
    // A3: Antigravity 이어온 전용 계정(새 세션용), 새 세션 기본
    agyAccounts: agyAccounts(c),
    agyDefaultAccount: c.agyAccounts?.defaultAccount ?? PC_DEFAULT,
    // G1: Grok 이어온 전용 계정(새 세션용), 새 세션 기본
    grokAccounts: grokAccounts(c),
    grokDefaultAccount: c.grokAccounts?.defaultAccount ?? PC_DEFAULT,
  };
}

// A2: 계정 등록(이름표만 설정에, 폴더는 accounts.mjs가 만든다). id는 서버가 정한다.
export function addCodexAccount(path, { id, label }) {
  const c = read(path);
  const list = codexAccounts(c);
  if (list.length >= MAX_ACCOUNTS) fail('too_many_accounts');
  const name = cleanLabel(label);
  if (!name) fail('bad_label');
  c.codex ??= {}; c.codex.accounts = [...list, { id, label: name }];
  write(path, c);
}

// A2: 계정 지우기 — 그 계정을 쓰던 대화·기본값은 PC 기본 로그인으로 돌린다(지운 계정을 가리킨 채 남지 않게).
export function removeCodexAccount(path, id) {
  const c = read(path);
  if (!codexAccounts(c).some((a) => a.id === id)) return false;
  c.codex.accounts = codexAccounts(c).filter((a) => a.id !== id);
  if (c.codex.defaultAccount === id) delete c.codex.defaultAccount;
  for (const [t, a] of Object.entries(c.codex.accountFor ?? {})) if (a === id) delete c.codex.accountFor[t];
  write(path, c);
  return true;
}

// A2: 계정 고르기. threadId가 없으면 엔진 기본(새 세션·따로 고르지 않은 대화). 'inherit'는 대화별 선택을 지워 기본을 따르게 한다.
export function useCodexAccount(path, { threadId = null, accountId }) {
  const c = read(path);
  const ok = accountId === PC_DEFAULT || codexAccounts(c).some((a) => a.id === accountId);
  c.codex ??= {};
  if (!threadId) {
    if (!ok) fail('bad_account');
    if (accountId === PC_DEFAULT) delete c.codex.defaultAccount; else c.codex.defaultAccount = accountId;
  } else {
    const id = String(threadId).trim().toLowerCase();
    if (!UUID.test(id) || id === EXCLUDED_THREAD) fail('bad_thread_id');
    if (!c.codex.allowlist?.includes(id)) fail('thread_not_allowed');
    c.codex.accountFor ??= {};
    if (accountId === 'inherit') delete c.codex.accountFor[id];
    else { if (!ok) fail('bad_account'); c.codex.accountFor[id] = accountId; }
  }
  write(path, c);
}

// A2-b: Claude 계정 등록·지우기·고르기(엔진 기본). 지우면 기본은 PC 기본 로그인으로 돌린다.
export function addClaudeAccount(path, { id, label }) {
  const c = read(path);
  const list = claudeAccounts(c);
  if (list.length >= MAX_ACCOUNTS) fail('too_many_accounts');
  const name = cleanLabel(label);
  if (!name) fail('bad_label');
  c.claudeAccounts ??= {}; c.claudeAccounts.accounts = [...list, { id, label: name }];
  write(path, c);
}
export function removeClaudeAccount(path, id) {
  const c = read(path);
  if (!claudeAccounts(c).some((a) => a.id === id)) return false;
  c.claudeAccounts.accounts = claudeAccounts(c).filter((a) => a.id !== id);
  if (c.claudeAccounts.defaultAccount === id) delete c.claudeAccounts.defaultAccount;
  for (const [s, a] of Object.entries(c.claudeAccounts.accountFor ?? {})) if (a === id) delete c.claudeAccounts.accountFor[s];
  write(path, c);
  return true;
}
// sessionId가 있으면 그 Claude 대화만(이어온 새 세션·허용 목록의 대화), 'inherit'는 대화별 선택을 지워 기본을 따르게 한다.
export function useClaudeAccount(path, { sessionId = null, accountId, knownSession = () => true }) {
  const c = read(path);
  const ok = accountId === PC_DEFAULT || claudeAccounts(c).some((a) => a.id === accountId);
  c.claudeAccounts ??= {};
  if (!sessionId) {
    if (!ok) fail('bad_account');
    if (accountId === PC_DEFAULT) delete c.claudeAccounts.defaultAccount; else c.claudeAccounts.defaultAccount = accountId;
  } else {
    const id = String(sessionId).trim().toLowerCase();
    if (!UUID.test(id) || id === EXCLUDED_THREAD) fail('bad_session_id');
    if (!knownSession(id)) fail('session_not_allowed');
    c.claudeAccounts.accountFor ??= {};
    if (accountId === 'inherit') delete c.claudeAccounts.accountFor[id];
    else { if (!ok) fail('bad_account'); c.claudeAccounts.accountFor[id] = accountId; }
  }
  write(path, c);
}

// A3: Antigravity 계정(새 세션용) 등록·지우기·기본 고르기
export function addAgyAccount(path, { id, label }) {
  const c = read(path); const list = agyAccounts(c);
  if (list.length >= MAX_ACCOUNTS) fail('too_many_accounts');
  const name = cleanLabel(label); if (!name) fail('bad_label');
  c.agyAccounts ??= {}; c.agyAccounts.accounts = [...list, { id, label: name }]; write(path, c);
}
export function removeAgyAccount(path, id) {
  const c = read(path); if (!agyAccounts(c).some((a) => a.id === id)) return false;
  c.agyAccounts.accounts = agyAccounts(c).filter((a) => a.id !== id);
  if (c.agyAccounts.defaultAccount === id) delete c.agyAccounts.defaultAccount;
  write(path, c); return true;
}
export function useAgyAccount(path, { accountId }) {
  const c = read(path);
  if (accountId !== PC_DEFAULT && !agyAccounts(c).some((a) => a.id === accountId)) fail('bad_account');
  c.agyAccounts ??= {}; if (accountId === PC_DEFAULT) delete c.agyAccounts.defaultAccount; else c.agyAccounts.defaultAccount = accountId;
  write(path, c);
}

// G1: Grok 계정(새 세션용) 등록·지우기·기본 고르기 — Antigravity와 같은 모양
export function addGrokAccount(path, { id, label }) {
  const c = read(path); const list = grokAccounts(c);
  if (list.length >= MAX_ACCOUNTS) fail('too_many_accounts');
  const name = cleanLabel(label); if (!name) fail('bad_label');
  c.grokAccounts ??= {}; c.grokAccounts.accounts = [...list, { id, label: name }]; write(path, c);
}
export function removeGrokAccount(path, id) {
  const c = read(path); if (!grokAccounts(c).some((a) => a.id === id)) return false;
  c.grokAccounts.accounts = grokAccounts(c).filter((a) => a.id !== id);
  if (c.grokAccounts.defaultAccount === id) delete c.grokAccounts.defaultAccount;
  write(path, c); return true;
}
export function useGrokAccount(path, { accountId }) {
  const c = read(path);
  if (accountId !== PC_DEFAULT && !grokAccounts(c).some((a) => a.id === accountId)) fail('bad_account');
  c.grokAccounts ??= {}; if (accountId === PC_DEFAULT) delete c.grokAccounts.defaultAccount; else c.grokAccounts.defaultAccount = accountId;
  write(path, c);
}

// 2026-11-23 인수 시험(신산님 ①): Codex 앱이 기본 모델을 지금 로그인으로 못 쓰는 모델로 바꾸면 이어온 질문이 모두 막혔음 —
// 이어온이 쓸 모델을 따로 정한다. 비우면 그 PC의 Codex 기본 모델(config.toml)을 따른다.
export function setCodexModel(path, model) {
  const m = String(model ?? '').trim();
  if (m && !/^[A-Za-z0-9][\w.:-]{0,63}$/.test(m)) fail('bad_model');
  const c = read(path); c.codex = c.codex ?? {};
  if (m) c.codex.model = m; else delete c.codex.model;
  write(path, c);
}

export function setLive(path, live) {
  if (typeof live !== 'boolean') fail('bad_live');
  const c = read(path); c.live = live; write(path, c);
}

// 연결 방식만 바꾼다(작업 폴더는 그대로) — 대화 화면 연결 설정에서 고르면 허브가 그 PC에 보낸다(빠른 응답은 PC 연결부가 미리 띄워야 해서).
// 2026-11-24: 예전 기본값(alternate)으로 적힌 대화를 한 번만 빠른 응답으로(연결부가 켜질 때). 동시 사용은 그대로.
export function migrateWarmDefault(path) {
  const c = read(path);
  if (c.codex?.warmDefault || !c.codex?.modes) return false;
  for (const [id, m] of Object.entries(c.codex.modes)) if (m === 'alternate') c.codex.modes[id] = 'warm';
  c.codex.warmDefault = true;
  write(path, c);
  return true;
}

export function setCodexMode(path, threadId, mode) {
  const id = String(threadId ?? '').trim().toLowerCase();
  if (!UUID.test(id) || id === EXCLUDED_THREAD) fail('bad_thread_id');
  if (!['alternate', 'shared_server', 'warm'].includes(mode)) fail('bad_mode');
  const c = read(path);
  if (!(c.codex?.allowlist ?? []).includes(id)) fail('not_found');
  c.codex.modes = { ...(c.codex.modes ?? {}), [id]: mode };
  write(path, c);
}

// mode를 주지 않으면 이미 정한 방식을 그대로, 처음이면 빠른 응답(2026-11-24 신산님 "빠른 응답이 기본")
export function upsertCodexThread(path, { threadId, mode: given = null, workingDirectory = null, warmNow = true }) {
  const id = String(threadId ?? '').trim().toLowerCase();
  if (!UUID.test(id)) fail('bad_thread_id');
  if (id === EXCLUDED_THREAD) fail('excluded_session');
  const c = read(path);
  const mode = given ?? c.codex?.modes?.[id] ?? 'warm';
  if (!['alternate', 'shared_server', 'warm'].includes(mode)) fail('bad_mode');
  if (mode === 'shared_server' && !c.codex?.shared?.endpoint) fail('shared_server_not_configured');
  let dir = workingDirectory ? String(workingDirectory).trim() : null;
  if (dir) {
    if (dir.length > 300 || !isAbsolute(dir)) fail('bad_working_directory');
    try { if (!statSync(dir).isDirectory()) fail('bad_working_directory'); } catch (e) { if (e.http) throw e; fail('working_directory_missing'); }
  }
  c.codex ??= {}; c.codex.allowlist ??= []; c.codex.modes ??= {}; c.codex.workingDirectories ??= {};
  if (!c.codex.allowlist.includes(id)) c.codex.allowlist.push(id);
  // warmNow=false(처음 열 때 저절로 이은 대화): 미리 띄우지 않는다. 사람이 Codex 앱에서 쓰는 중일 수 있어 첫 질문 때부터 잡는다(방식은 서버 기본인 빠른 응답)
  if (warmNow || c.codex.modes[id]) c.codex.modes[id] = mode;
  if (dir) c.codex.workingDirectories[id] = dir.replaceAll('\\', '/'); else delete c.codex.workingDirectories[id];
  write(path, c);
}

// E1·E2: Antigravity·Grok 세션을 허용 목록에(그 PC에서만 실행). 작업 폴더는 그 CLI를 실행할 폴더(선택).
const CLI_ID = { agy_cli: UUID, grok_cli: /^[\w-]{6,80}$/, claude_cli: UUID }; // claude_cli: SV2 서버 칸의 기존 Claude 대화
export function upsertCliSession(path, { engine, sessionId, workingDirectory = null }) {
  if (!CLI_ID[engine]) fail('bad_engine');
  const id = String(sessionId ?? '').trim();
  if (!CLI_ID[engine].test(id)) fail('bad_session_id');
  if (id.toLowerCase() === EXCLUDED_THREAD) fail('excluded_session');
  let dir = workingDirectory ? String(workingDirectory).trim() : null;
  if (dir) {
    if (dir.length > 300 || !isAbsolute(dir)) fail('bad_working_directory');
    try { if (!statSync(dir).isDirectory()) fail('bad_working_directory'); } catch (e) { if (e.http) throw e; fail('working_directory_missing'); }
  }
  const c = read(path);
  c.cliEngines ??= {}; c.cliEngines[engine] ??= { allowlist: [], workingDirectories: {} };
  const e = c.cliEngines[engine]; e.allowlist ??= []; e.workingDirectories ??= {};
  if (!e.allowlist.includes(id)) e.allowlist.push(id);
  if (dir) e.workingDirectories[id] = dir.replaceAll('\\', '/'); else delete e.workingDirectories[id];
  write(path, c);
}
export function removeCliSession(path, { engine, sessionId }) {
  const c = read(path); const e = c.cliEngines?.[engine];
  if (!e?.allowlist?.includes(sessionId)) return false;
  e.allowlist = e.allowlist.filter((x) => x !== sessionId); delete e.workingDirectories?.[sessionId];
  delete c.workspaces?.attach?.[`${engine}:${sessionId}`]; // WS1-a: 허용 목록에서 빠지면 작업 공간도 뗀다
  write(path, c);
  return true;
}

export function removeCodexThread(path, threadId) {
  const id = String(threadId ?? '').trim().toLowerCase();
  const c = read(path);
  if (!c.codex?.allowlist?.includes(id)) return false;
  c.codex.allowlist = c.codex.allowlist.filter((x) => x !== id);
  delete c.codex.modes?.[id]; delete c.codex.workingDirectories?.[id]; delete c.codex.accountFor?.[id];
  delete c.workspaces?.attach?.[`codex_thread:${id}`]; // WS1-a
  write(path, c);
  return true;
}

// WS1-a 작업공간: 폴더 등록·빼기·직원에 붙이기(검사는 workspaces.mjs). 임시 파일에 쓴 뒤 바꿔치기.
export function addWorkspaceFolder(path, args) { const c = read(path); const id = addFolder(c, args); write(path, c); return id; }
export function removeWorkspaceFolder(path, id) { const c = read(path); removeFolder(c, String(id ?? '')); write(path, c); }
export function attachWorkspaceTo(path, args) { const c = read(path); attachWorkspace(c, args); write(path, c); }

// 이 PC 서버가 띄우는 로컬 연결부(설정 manageLocalConnector). 설정이 바뀌면 다시 띄워 새 설정을 읽게 한다.
export function createLocalConnector({ connectorConfigPath, spawnImpl = spawn, log = () => {} }) {
  let child = null; let want = false;
  const start = () => {
    if (child || !connectorConfigPath || !existsSync(connectorConfigPath)) return Boolean(child);
    want = true;
    const c = spawnImpl(process.execPath, ['src/pilot/connector.mjs', connectorConfigPath], { cwd: ROOT, env: childEnv(), stdio: ['ignore', 'ignore', 'inherit'] });
    child = c;
    log({ event: 'local_connector_start' });
    // 지금 연결부의 종료일 때만 처리(늦게 온 이전 연결부의 종료 알림이 새 연결부를 놓치지 않게)
    c.on('exit', (code) => { if (child !== c) return; child = null; log({ event: 'local_connector_exit', code }); if (want) setTimeout(() => { if (want && !child) start(); }, 5000).unref?.(); });
    return true;
  };
  const stop = () => new Promise((ok) => {
    want = false;
    if (!child) return ok();
    const c = child; child = null;
    c.once?.('exit', () => ok()); c.kill('SIGTERM'); setTimeout(ok, 3000).unref?.();
  });
  return { start, stop, async restart() { await stop(); return start(); }, running: () => Boolean(child) };
}
