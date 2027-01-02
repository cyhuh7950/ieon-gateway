// F52: 메신저에서 비서를 쓸 수 있는 사람. 연결 주인의 메신저 계정에서 온 요청만 받는다(봇에 더한 사람은 봇만 쓴다).
// - 주인이 웹에서 방마다 더 허용한 사람(guest)은 그 방에서 의뢰하고 자기 답만 받는다. 카드가 그것을 확인했다고 밝힌 비서만.
// - 가입자의 계정은 웹에서 연결한 메신저 계정(messenger_links). 허브 관리자의 계정은 메신저마다 하나(설정 assistant.owners).
// - 관리자 계정은 후보가 정확히 한 명일 때만 저절로 정하고, 아니면 웹에서 고른다. 공통 후보가 없으면 기본 봇에 더한 사람이 한 명일 때 그 사람(2026-12-24 신산님: 기본값으로 정해 두고 고칠 수 있게).
// 카드가 밝힌 기능의 상태. 밝히지 않았으면 null
export const featureOf = (l, id) => (l?.grade?.features ?? []).find((f) => f.id === id)?.state ?? null;
// 다른 사람에게 열 수 있는 방: 주인의 1:1 대화와 섞이지 않는 단체방
export const guestRoom = (A, grant) => grant.kind === 'group' && A.conv(grant.conversationId)?.kind === 'group';

import { DEFAULT_BOT } from './bots.mjs';

export function createAssistantAccess({ store, adminUserId, ownerCandidates, strangers = () => [], admit = () => ({ http: 404, code: 'not_found' }) }) {
  const saved = () => store.getSetting('assistant.owners')?.value ?? {};
  // 메신저마다 하나가 기본이고, 봇마다 따로 정했으면(같은 메신저 계정이 둘) 그것이 먼저다
  const save = (at, senderId) => store.setSetting('assistant.owners', { ...saved(), [at]: senderId });
  const unlinked = (platform, list) => [...new Set(list.map(String))].filter((id) => id && !store.linkedUser(platform, id));
  const choices = (platform) => unlinked(platform, [...ownerCandidates(platform), ...store.listBots().filter((b) => b.platform === platform).flatMap((b) => b.extraUsers ?? [])]);

  function ownerSender(platform, botId) {
    const id = saved()[`${platform}:${botId}`] ?? saved()[platform]; if (id) return id;
    const common = unlinked(platform, ownerCandidates(platform)); const list = common.length ? common : unlinked(platform, store.bot(platform, DEFAULT_BOT)?.extraUsers ?? []); if (list.length !== 1) return null;
    save(platform, list[0]); return list[0];
  }
  // 번호 대신 보일 이름: 봇이 그 사람과 나눈 1:1 방의 이름이나 단체방에서 본 이름
  const nameOf = (platform, id) => store.assistants.senderName(platform, id);
  // 주인은 자기 봇을 따로 허용하지 않아도 쓴다. 허용 목록에서 모두 빠졌으면(계정을 바꿈) 더는 아니다
  const ownerAllowed = (platform, botId) => { const id = ownerSender(platform, botId); return id && choices(platform).includes(id) ? [id] : []; };
  const allowed = (platform, botId) => [...new Set([...ownerAllowed(platform, botId), ...ownerCandidates(platform), ...(store.linkedSenders()[platform] ?? []), ...(store.bot(platform, botId)?.extraUsers ?? [])].map(String))]; // 그 봇이 받는 사람
  const isSelf = (userId, platform, botId, senderId) => (userId === adminUserId ? ownerSender(platform, botId) === senderId : store.linkedUser(platform, senderId) === userId);
  const splitRoom = (roomKey) => roomKey.split(':', 2);
  function isGuest(principal, binding) {
    const { bot, room, sender } = principal; const A = store.assistants; const g = bot && room && sender ? A.roomGrant(room, binding.conversationId) : null;
    if (!g || !guestRoom(A, g)) return false;
    const l = A.link(g.linkId); return l?.state === 'ready' && !l.grade?.unread && featureOf(l, 'others') === 'confirmed' && A.guests(room, g.linkId).includes(sender) && allowed(bot.platform, bot.botId).includes(sender);
  }
  // 이 메신저 요청을 보낸 사람이 자기 비서의 주인인가(가입자에 연결된 계정이면 서버가 이미 그 가입자로 바꿔 두었다)
  const isOwner = (principal) => Boolean(principal.bot && principal.sender) && (principal.viaMessenger === true || (principal.userId === adminUserId && ownerSender(principal.bot.platform, principal.bot.botId) === principal.sender));
  return {
    ownerSender, ownerAllowed, isOwner,
    // 서버가 이어 가는 차례(F70): 시킨 사람이 지금도 그 봇을 쓸 수 있는 주인인가
    stillOwner: (principal) => isOwner(principal) && allowed(principal.bot.platform, principal.bot.botId).includes(principal.sender),
    role: (principal, binding) => (binding.ownerUserId === principal.userId && isOwner(principal) ? 'owner' : isGuest(principal, binding) ? 'guest' : null),
    // 그 방에서 더 허용할 수 있는 사람: 봇이 받는 사람 가운데 주인이 아닌 사람. 목록으로는 그 방에서 본 사람만 보인다(봇의 다른 사용자를 알리지 않음)
    canInvite: (userId, roomKey, senderId) => { const [platform, botId] = splitRoom(roomKey); return allowed(platform, botId).includes(senderId) && !isSelf(userId, platform, botId, senderId); },
    people(userId, roomKey) { return store.assistants.people(roomKey).filter((id) => this.canInvite(userId, roomKey, id)); },
    sawPerson(principal, name) { const { bot, room, sender } = principal; if (sender && store.assistants.roomLinks(room).length && allowed(bot.platform, bot.botId).includes(sender)) store.assistants.sawPerson(room, sender, name); },
    view: () => [...new Set(store.listBots().filter((b) => b.enabled).map((b) => b.platform))].map((platform) => ({ platform, senderId: ownerSender(platform), choices: choices(platform).map((id) => ({ senderId: id, name: nameOf(platform, id) })) })),
    // 이 봇의 내 계정과 바꿀 수 있는 계정. 이 봇에 글을 보냈지만 아직 허용하지 않은 사람도 고를 수 있다(고르면 허용까지 한 번에)
    botAccounts(platform, botId) {
      const known = choices(platform).map((id) => ({ senderId: id, name: nameOf(platform, id) })); const fresh = strangers(platform, botId).filter((x) => unlinked(platform, [x.senderId]).length && !known.some((k) => k.senderId === x.senderId));
      return { senderId: ownerSender(platform, botId), accounts: [...known, ...fresh.map((x) => ({ senderId: x.senderId, name: x.name ?? null, fresh: true }))] };
    },
    chooseBotOwner(platform, botId, senderId) {
      const x = store.bot(platform, botId) && this.botAccounts(platform, botId).accounts.find((a) => a.senderId === senderId);
      if (!x) return { http: 400, code: 'owner_not_allowed' };
      if (x.fresh) { const r = admit(platform, botId, senderId); if (r.http !== 200) return r; }
      save(`${platform}:${botId}`, senderId); return { http: 200 };
    },
    chooseOwner(platform, senderId) {
      if (!choices(platform).includes(senderId)) return { http: 400, code: 'owner_not_allowed' };
      save(platform, senderId); return { http: 200 };
    },
  };
}
