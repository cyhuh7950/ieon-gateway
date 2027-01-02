// 여러 봇(설계: docs/design/MULTI_BOTS.md) 규칙. 토큰은 .env에 규칙 이름으로만 두고, 이 모듈은 값을 기록·출력하지 않는다.
export const PLATFORMS = Object.freeze(['telegram', 'discord', 'slack', 'teams', 'kakao', 'line']);
export const DEFAULT_BOT = 'default';
// 부르는 이름으로 쓸 수 없는 말(명령어와 헷갈림)
const RESERVED = new Set(['help', 'start', 'sessions', 'use', 'status', 'review', 'whoami', 'new', 'sleep', 'archived', 'restore', 'close', 'limits']);

// 봇 ID: 영문 소문자·숫자·- 2~32자(앞뒤는 영문·숫자). 토큰 변수 이름·서버 앱 ID·대화방 키에 쓰므로 한 번 정하면 바꾸지 않는다.
export function validBotId(id) {
  return typeof id === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/.test(id);
}

// 방에서 쓰는 말(F70): 글 맨 앞의 "모두, …"와 부른 이름 뒤의 "서로". 봇 언어와 관계없이 둘 다 알아듣는다. 새 이름으로는 쓸 수 없다
export const ROOM_WORDS = Object.freeze({ all: ['모두', 'everyone'], each: ['서로', 'each other'] });
export const roomWord = (name) => [...ROOM_WORDS.all, ...ROOM_WORDS.each].map(normalizeCallName).includes(normalizeCallName(name));

// 부르는 이름: 한글·영문·숫자 1~20자, 명령어와 같은 말은 불가. 비교는 대소문자·공백 무시.
export const normalizeCallName = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
export function validCallName(name) {
  const n = normalizeCallName(name);
  return /^[0-9a-z가-힣]{1,20}$/.test(n) && !RESERVED.has(n);
}

// 봇의 토큰 변수 이름. default 봇은 기존 이름을 그대로 쓴다(지금 .env를 바꾸지 않아도 되게).
export function tokenEnvNames(platform, id) {
  if (id === DEFAULT_BOT) {
    return { telegram: { token: 'TELEGRAM_BOT_TOKEN' }, discord: { token: 'DISCORD_BOT_TOKEN' },
      slack: { appToken: 'SLACK_APP_TOKEN', botToken: 'SLACK_BOT_TOKEN' },
      teams: { appId: 'TEAMS_APP_ID', appPassword: 'TEAMS_APP_PASSWORD' }, kakao: { token: 'KAKAO_RELAY_TOKEN' },
      line: { accessToken: 'LINE_CHANNEL_ACCESS_TOKEN', channelSecret: 'LINE_CHANNEL_SECRET' } }[platform];
  }
  const ID = id.toUpperCase().replaceAll('-', '_');
  return { telegram: { token: `TELEGRAM_BOT_${ID}_TOKEN` }, discord: { token: `DISCORD_BOT_${ID}_TOKEN` },
    slack: { appToken: `SLACK_BOT_${ID}_APP_TOKEN`, botToken: `SLACK_BOT_${ID}_BOT_TOKEN` },
    teams: { appId: `TEAMS_BOT_${ID}_APP_ID`, appPassword: `TEAMS_BOT_${ID}_APP_PASSWORD` }, kakao: { token: `KAKAO_BOT_${ID}_RELAY_TOKEN` },
    line: { accessToken: `LINE_BOT_${ID}_ACCESS_TOKEN`, channelSecret: `LINE_BOT_${ID}_CHANNEL_SECRET` } }[platform];
}

// 서버 앱 ID. 봇 ID는 메신저마다 따로라 메신저 이름을 넣는다. default 봇도 메신저마다 자기 ID를 쓴다
// (PA-1: 전에는 모든 메신저의 default 봇이 app_messenger 하나를 함께 써서, 한 봇에 고른 대화가 다른 봇에도 보였다).
export const botAppId = (platform, id) => `app_bot_${platform}_${id}`;
export const MESSENGER_APP = 'app_messenger';
// 보이는 범위: selected = 이 봇에 고른 대화만, shared = 메신저에 열어 둔 대화(app_messenger) 모두 + 고른 대화. 추가 봇은 늘 selected.
export const BOT_SCOPES = Object.freeze(['shared', 'selected']);
export const botApps = (bot) => (bot.scope === 'shared' ? { appId: MESSENGER_APP, extraAppIds: [botAppId(bot.platform, bot.botId)] } : { appId: botAppId(bot.platform, bot.botId) });

// 켜진 봇마다 .env에서 토큰을 찾는다. 없으면 token_missing, 같은 토큰 값이 둘 이상의 봇에 있으면 모두 duplicate_token.
// 돌려주는 status·missing에는 토큰 값이 없다. tokens는 연결을 띄우는 쪽에서만 쓴다.
export function resolveBotTokens(bots, env) {
  const out = bots.filter((b) => b.enabled).map((b) => {
    const names = tokenEnvNames(b.platform, b.botId);
    const missing = Object.values(names).filter((n) => !env[n]);
    const tokens = Object.fromEntries(Object.entries(names).map(([k, n]) => [k, env[n]]));
    return { ...b, envNames: names, missing, tokens, status: missing.length ? 'token_missing' : 'ready' };
  });
  const seen = new Map();
  for (const b of out) {
    for (const v of Object.values(b.tokens)) {
      if (!v) continue;
      if (seen.has(v)) { seen.get(v).status = 'duplicate_token'; b.status = 'duplicate_token'; } else seen.set(v, b);
    }
  }
  return out;
}

// rooms.json: 옛 형식 { "<메신저>:<대화방>[:<주제>]": 세션 }을 { _v: 2, rooms: { "<메신저>:default:<대화방>[:<주제>]": 세션 } }로 바꾼다.
export function migrateRooms(data) {
  if (data?._v === 2) return { data, changed: false };
  const rooms = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    const [platform, ...rest] = k.split(':');
    rooms[[platform, DEFAULT_BOT, ...rest].join(':')] = v;
  }
  return { data: { _v: 2, rooms }, changed: true };
}