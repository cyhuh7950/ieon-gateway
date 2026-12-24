// 소유권과 세션 잠금 키. 서버가 검증한 binding만 신뢰한다.
export function canAccess(principal, binding) {
  if (!binding || !principal) return false;
  // PA: 개인비서 대화는 메신저에서는 주인이 더한 "그 봇의 그 방"에서, 주인이 보낸 글에만 보인다(앱 ID로는 열리지 않음). 웹·앱은 방을 보지 않는다.
  if (binding.roomKeys && principal.bot) return Boolean(principal.room) && binding.roomKeys.includes(principal.room) && principal.assistantRole?.(binding) === 'owner';
  return binding.ownerUserId === principal.userId && (binding.appIds.includes(principal.appId) || (principal.extraAppIds ?? []).some((a) => binding.appIds.includes(a)));
}

// F52: 주인이 이 방에서 더 허용한 사람. 의뢰하기와 자기가 낸 의뢰 보기에만 쓴다 — 그 밖의 모든 일은 canAccess(주인)만 연다.
export const isGuest = (principal, binding) => Boolean(binding?.roomKeys && principal?.bot && principal.room && binding.roomKeys.includes(principal.room)) && principal.assistantRole?.(binding) === 'guest';

// 표시 이름·대화 ID가 달라도 같은 host·엔진·세션이면 같은 잠금을 쓴다.
export function sessionKey(binding) {
  return `${binding.hostId}|${binding.engine}|${binding.sessionRef}`;
}
