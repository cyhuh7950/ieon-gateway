// F52: 메신저에서 비서를 쓸 수 있는 사람. 연결 주인의 메신저 계정에서 온 요청만 받는다(봇에 더한 사람은 봇만 쓴다).
// - 가입자의 계정은 웹에서 연결한 메신저 계정(messenger_links). 허브 관리자의 계정은 메신저마다 하나(설정 assistant.owners).
// - 관리자 계정은 후보가 정확히 한 명일 때만 저절로 정하고, 아니면 웹에서 고른다. 봇에 더한 사람으로는 짐작하지 않는다.
export function createAssistantAccess({ store, adminUserId, ownerCandidates }) {
  const saved = () => store.getSetting('assistant.owners')?.value ?? {};
  const save = (platform, senderId) => store.setSetting('assistant.owners', { ...saved(), [platform]: senderId });
  const unlinked = (platform, list) => [...new Set(list.map(String))].filter((id) => id && !store.linkedUser(platform, id));
  const choices = (platform) => unlinked(platform, [...ownerCandidates(platform), ...store.listBots().filter((b) => b.platform === platform).flatMap((b) => b.extraUsers ?? [])]);

  function ownerSender(platform) {
    const id = saved()[platform]; if (id) return id;
    const list = unlinked(platform, ownerCandidates(platform)); if (list.length !== 1) return null;
    save(platform, list[0]); return list[0];
  }
  // 이 메신저 요청을 보낸 사람이 자기 비서의 주인인가(가입자에 연결된 계정이면 서버가 이미 그 가입자로 바꿔 두었다)
  const isOwner = (principal) => Boolean(principal.bot && principal.sender) && (principal.viaMessenger === true || (principal.userId === adminUserId && ownerSender(principal.bot.platform) === principal.sender));
  return {
    ownerSender, isOwner,
    role: (principal, binding) => (binding.ownerUserId === principal.userId && isOwner(principal) ? 'owner' : null),
    view: () => [...new Set(store.listBots().filter((b) => b.enabled).map((b) => b.platform))].map((platform) => ({ platform, senderId: ownerSender(platform), choices: choices(platform) })),
    chooseOwner(platform, senderId) {
      if (!choices(platform).includes(senderId)) return { http: 400, code: 'owner_not_allowed' };
      save(platform, senderId); return { http: 200 };
    },
  };
}
