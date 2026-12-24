// L1 라인(LINE) 연결(설계 MESSENGER_EXPANSION A). 라인은 카카오처럼 우리 공개 주소로 webhook을 보내므로 공개 중계(src/relay)나
// 허브 내장 중계가 받아 두고, 이 실행기가 먼저 접속해 가져온다(?channel=line).
// - 중계는 서명을 확인할 비밀 값이 없다. 받은 본문 그대로를 채널 비밀 값으로 HMAC-SHA256 서명 확인하고, 틀리면 버린다.
// - 답하기: 라인은 메시지마다 한 번 쓸 수 있는 답장 표(reply token)를 주지만 쓸 수 있는 시간이 짧다. 그래서 답이 빨리 오면 답장 표로
//   (무료), 늦으면 정해진 시간(replyWaitMs)에 "받았어요"를 답장 표로 보내고 실제 답은 보내기(push — 공식 계정 요금제의 월 건수에 포함)로.
// - 처음에는 1:1 대화만(그룹·여러 사람 방은 안내만). 같은 이벤트가 다시 오면 한 번만 처리(webhookEventId).
// - 토큰·채널 비밀 값·질문·답 원문은 기록하지 않는다(이벤트 종류만).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { splitText, botT } from './bridge.mjs';
import { t } from '../../i18n/index.mjs';

import { grab, incoming, fileError } from './incoming.mjs';

const API = 'https://api.line.me';
const CONTENT = 'https://api-data.line.me';
const KIND = { image: ['photo', 'jpg', 'image/jpeg'], video: ['video', 'mp4', 'video/mp4'], audio: ['voice', 'm4a', 'audio/mp4'], file: ['file', 'bin', null] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const LINE_TEXT_MAX = 4800; // 라인 글 한 칸은 5000자까지
const PER_CALL = 5; // 한 번에 보낼 수 있는 말풍선 수
export const ONLY_DIRECT = t('messenger.line.only_direct');

// 라인 서명: base64(HMAC-SHA256(채널 비밀 값, 받은 본문 그대로)). 길이가 다르면 바로 거절, 같으면 시간 차이 없는 비교.
export function lineSignatureOk(raw, signature, channelSecret) {
  if (typeof raw !== 'string' || !signature || !channelSecret) return false;
  const want = Buffer.from(createHmac('sha256', channelSecret).update(raw, 'utf8').digest('base64'));
  const got = Buffer.from(String(signature));
  return got.length === want.length && timingSafeEqual(got, want);
}

// opts: { relayUrl, relayToken, accessToken, channelSecret, onMessage, log, signal, fetchImpl?, replyWaitMs?, flushMs?, pollTimeoutMs? }
export function runLine(opts) {
  const { relayUrl, relayToken, accessToken, channelSecret, onMessage, log, signal } = opts;
  // 그 봇의 언어(opts.lang — 값 또는 함수), 없으면 서버 기본 언어. 브리지의 중간 안내는 자체 "받았어요"로 대신한다.
  const T = botT(opts.lang);
  const f = opts.fetchImpl ?? fetch;
  const replyWait = opts.replyWaitMs ?? 20_000;
  const flushMs = opts.flushMs ?? 300;
  const seen = new Map(); // webhookEventId → 시각(10분)
  const lineApi = (path, body) => f(`${API}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000) });
  const msgs = (texts) => texts.map((t) => ({ type: 'text', text: t }));

  // 라인 글에 붙은 파일. 영상은 라인이 준비하는 동안 202를 주므로 잠깐 다시 묻는다
  const lineFile = (x) => {
    const k = KIND[x?.type]; if (!k || (x.contentProvider?.type ?? 'line') !== 'line') return null;
    return incoming(x.fileName ?? `${k[0]}_${x.id}.${k[1]}`, k[2], x.fileSize, async () => {
      for (let i = 0; ; i++) {
        try { return await grab(`${CONTENT}/v2/bot/message/${encodeURIComponent(x.id)}/content`, { headers: { authorization: `Bearer ${accessToken}` }, fetchImpl: async (...a) => { const r = await f(...a); if (r.status === 202) throw Object.assign(new Error('wait'), {}); return r; } }); } catch (e) {
          if (e.code !== 'failed' || i >= 4) throw e.code ? e : fileError('failed'); await sleep(opts.contentRetryMs ?? 1500);
        }
      }
    });
  };
  const sets = new Map(); // 한 번에 고른 사진 묶음 → 모으는 중인 파일들
  async function handleEvent(ev) {
    const id = ev?.webhookEventId;
    if (id) { if (seen.has(id)) return log({ platform: 'line', event: 'duplicate' }); seen.set(id, Date.now()); }
    for (const [k, at] of seen) if (Date.now() - at > 10 * 60_000) seen.delete(k);
    const file = ev?.type === 'message' ? lineFile(ev.message) : null;
    if (file && (ev.source?.type !== 'user' || !ev.source.userId)) return;
    if (!file && (ev?.type !== 'message' || ev.message?.type !== 'text' || typeof ev.message.text !== 'string')) return; // 따라 하기·스티커 등은 무시
    const reply = { token: ev.replyToken ?? null, at: Date.now(), used: false };
    const useReply = async (texts) => {
      reply.used = true;
      const r = await lineApi('/v2/bot/message/reply', { replyToken: reply.token, messages: msgs(texts) }).catch(() => null);
      if (!r?.ok) log({ platform: 'line', event: 'reply_failed', status: r?.status ?? 0 });
      return Boolean(r?.ok);
    };
    if (ev.source?.type !== 'user' || !ev.source.userId) {
      if (reply.token) await useReply([T('messenger.line.only_direct')]);
      return log({ platform: 'line', event: 'group_ignored' });
    }
    const user = ev.source.userId; const files = file ? [file] : [];
    const set = file && ev.message.imageSet?.id;
    if (set) { if (sets.has(set)) { sets.get(set).push(file); return; } sets.set(set, files); const until = Date.now() + (opts.albumMs ?? 3000); while (Date.now() < until && files.length < (ev.message.imageSet.total ?? 2)) await sleep(50); sets.delete(set); }
    const out = []; let timer = null; let flushing = Promise.resolve();
    const flush = () => {
      flushing = flushing.then(async () => {
        while (out.length) {
          const batch = out.splice(0, PER_CALL);
          if (reply.token && !reply.used && Date.now() - reply.at < replyWait) { await useReply(batch); continue; }
          const r = await lineApi('/v2/bot/message/push', { to: user, messages: msgs(batch) }).catch(() => null);
          if (!r?.ok) log({ platform: 'line', event: 'push_failed', status: r?.status ?? 0 });
        }
      });
      return flushing;
    };
    const send = async (t) => {
      const s = String(t);
      out.push(...splitText(s, LINE_TEXT_MAX));
      clearTimeout(timer); timer = setTimeout(flush, flushMs);
    };
    try {
      await onMessage({ platform: 'line', userId: user, chatId: user, isGroup: false, called: true, text: file ? '' : ev.message.text, ...(file ? { files, fileOnly: true } : {}), ...(id ? { msgId: `ln-${id}` } : {}) }, send);
    } catch (e) {
      log({ platform: 'line', event: 'handle_error', error: String(e.message).slice(0, 80) });
      out.push(T('messenger.handle_error'));
    } finally {
      clearTimeout(timer);
      await flush();
    }
  }

  async function handleItem(item) {
    if (!lineSignatureOk(item?.raw, item?.signature, channelSecret)) return log({ platform: 'line', event: 'signature_bad' });
    let body;
    try { body = JSON.parse(item.raw); } catch { return log({ platform: 'line', event: 'bad_json' }); }
    for (const ev of Array.isArray(body.events) ? body.events : []) {
      handleEvent(ev).catch((e) => log({ platform: 'line', event: 'handle_error', error: String(e.message).slice(0, 80) }));
    }
  }

  (async () => {
    // 토큰 확인 겸 봇 이름(화면의 "연결됨 · 이름")
    let botName = null;
    try {
      const r = await lineApi('/v2/bot/info');
      if (r.status === 401) { log({ platform: 'line', event: 'open_error', error: 'bad_access_token' }); return; }
      if (r.ok) { const b = await r.json(); botName = b.basicId ? `${b.displayName ?? ''} (${b.basicId})`.trim() : b.displayName ?? null; }
    } catch { /* 라인 서버에 잠깐 못 닿아도 받기는 시작한다 */ }
    let attempt = 0; let announced = false;
    while (!signal?.aborted) {
      try {
        const r = await f(`${relayUrl.replace(/\/$/, '')}/pc/poll?channel=line`, {
          headers: { authorization: `Bearer ${relayToken}` },
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(opts.pollTimeoutMs ?? 40_000)]) : AbortSignal.timeout(opts.pollTimeoutMs ?? 40_000),
        });
        if (r.status === 401) { log({ platform: 'line', event: 'open_error', error: 'relay_unauthorized' }); return; }
        if (!r.ok) throw new Error(`relay_${r.status}`);
        attempt = 0;
        if (!announced) { announced = true; log({ platform: 'line', event: 'started', bot: botName ?? 'line' }); }
        const { items } = await r.json();
        for (const item of items ?? []) handleItem(item).catch(() => {});
      } catch (e) {
        if (signal?.aborted) return;
        if (e.name === 'TimeoutError') continue;
        log({ platform: 'line', event: 'network_error', error: String(e.cause?.code ?? e.message).slice(0, 60) });
        await sleep(Math.min(60_000, 2000 * 2 ** attempt++));
      }
    }
  })();
  // 메신저를 다시 켠 뒤에도 저장한 1:1 방에 먼저 보내기(보내기 — 공식 계정 요금제의 월 건수에 포함)
  async function push(addr, text) {
    const parts = splitText(String(text), LINE_TEXT_MAX);
    for (let i = 0; i < parts.length; i += PER_CALL) {
      const r = await lineApi('/v2/bot/message/push', { to: addr.chatId, messages: msgs(parts.slice(i, i + PER_CALL)) }).catch(() => null);
      if (!r?.ok) { log({ platform: 'line', event: 'push_failed', status: r?.status ?? 0 }); throw new Error(`line_push_${r?.status ?? 0}`); }
    }
  }
  return { push };
}