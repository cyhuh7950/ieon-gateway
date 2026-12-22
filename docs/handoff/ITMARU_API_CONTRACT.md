# 잇마루 F51 — 연결 관리 API 계약 (이어온이 요구하는 것)

- 버전 v1.0 · 2026-12-22 · 보내는 쪽: ieon-gateway · 받는 쪽: 잇마루(F51 담당)
- 이어온 설계: [PERSONAL_ASSISTANTS](../design/PERSONAL_ASSISTANTS.md)
- 실행 가능한 예: `tests/pilot/fake-itmaru.mjs`가 이 계약대로 돈다. 잇마루 구현은 `tests/pilot/assistants*.test.mjs`를 대상 주소만 바꿔 돌려 맞춰 볼 수 있게 같은 응답 모양을 지킨다.
- 상태: **잇마루 코드에 아직 없다**(2026-12-22, main `aa10b4c` 확인). 아래는 요구이고 잇마루가 바꾸자고 하면 이 문서를 함께 고친다.

## 1. 공통

- 바탕 주소: `<잇마루>/api/gateway/v1`. JSON, UTF-8, 본문 1 MiB까지.
- 인증: `Authorization: Bearer <기계용 열쇠>`. 세션 쿠키·CSRF를 요구하지 않는다. `pairings` 두 개만 인증 없이 부른다.
- 열쇠의 범위: 짝맺기를 허용한 **조직과 그 사용자**의 연결만. 다른 조직·다른 짝의 자원은 `404`.
- 쓰기 요청은 `Idempotency-Key`(8~128자 `[A-Za-z0-9_-]`)를 받는다. 같은 열쇠·같은 본문은 처음 결과를 돌려주고, 같은 열쇠·다른 본문은 `409 idempotency_conflict`.
- 오류: `{"error":"<code>","message":"<사람이 읽을 글>","retryAfterSeconds":n?}`.

| HTTP | code | 이어온의 처리 |
|---|---|---|
| 400 | `bad_request` | 실패로 표시 |
| 401 | `unauthorized` | 열쇠 무효 → 다시 짝맺기 요청 |
| 403 | `forbidden`, `policy_denied` | 이유 표시 |
| 404 | `not_found` | 해제 때는 이미 지워진 것으로 봄 |
| 409 | `idempotency_conflict`, `not_ready`, `closed` | 상태 다시 읽기 |
| 422 | `assistant_unsupported` | 고를 수 없게 |
| 429 | `rate_limited` | `retryAfterSeconds` 뒤 |
| 5xx | — | 결과 모름 → 조회 |

## 2. 짝맺기

`POST /pairings` `{"name":"이어온 …","scopes":["connections","tasks","collaborations"]}`
→ `201 {"pairingId","deviceSecret","approveUrl","userCode","expiresAt","intervalSeconds"}`

- `approveUrl`은 잇마루와 같은 출처. 사용자가 로그인하고 `userCode`를 확인한 뒤 허용한다.

`POST /pairings/{pairingId}/token` `{"deviceSecret"}`
→ `202 {"state":"pending"}` · `200 {"state":"approved","credential","organization","account"}` · `410 {"error":"expired"}` · `403 {"error":"denied"}`

- 응답이 사라질 수 있으므로 `expiresAt` 전에는 같은 `deviceSecret`으로 다시 불러도 쓸 수 있는 열쇠를 준다.

`DELETE /pairings/current` → `204`. 이 열쇠와 그 아래 연결 열쇠를 모두 무효로.

## 3. 비서 목록

`GET /catalog` → `200 {"assistants":[Assistant]}`

```json
{ "assistant": "dots", "name": "Dots",
  "status": "available",
  "reason": null,
  "path": "official_api",
  "capabilities": { "originalConversation": "unverified", "multiTurn": "verified", "taskStatus": "verified",
                    "approvals": "unverified", "cancel": "unsupported", "files": "unsupported", "collaboration": "verified" },
  "settings": [ { "key": "approvalMode", "label": "승인", "type": "select",
                  "options": [ { "value": "ask", "label": "매번 묻기" } ], "default": "ask" } ] }
```

- `assistant`: `dots` `duet` `pickle` `muse` `bird`.
- `status`: `available` | `needs_consent`(연결 때 비서 쪽 동의가 필요) | `unsupported`(`reason` 필수).
- `capabilities` 값은 `verified` | `unverified` | `unsupported`. **실제 비서로 확인한 것만 `verified`.** 브라우저에서 사람이 거드는 연결은 `path: "browser_assisted"`로 밝힌다.
- `settings[].type`: `select` | `boolean` | `text`. 이어온은 이 목록대로 고급 설정을 그린다.

## 4. 연결

`POST /connections` + `Idempotency-Key` `{"assistant","externalRef","settings":{}}` → `201|200 Connection`

- 잇마루가 서버·카드·연결기·업무·정책·호출자를 스스로 만든다. 중간에 실패하면 만든 것을 되돌리거나 같은 열쇠로 이어서 끝낸다.
- `externalRef`: 이어온의 연결 ID. 짝 안에서 하나뿐.

```json
{ "connectionId": "con_…", "assistant": "dots", "externalRef": "…", "name": "Dots",
  "state": "provisioning",
  "steps": [ { "step": "card", "state": "done" } ],
  "consentUrl": null, "error": null,
  "a2aUrl": null, "primaryContextId": null,
  "capabilities": {}, "settings": {} }
```

- `state`: `provisioning` | `needs_consent`(`consentUrl` 필수) | `ready`(`a2aUrl` 필수) | `failed`(`error` 필수) | `suspended`(정책·동의 철회) | `removed`.
- `a2aUrl`: 이 연결의 A2A JSON-RPC 주소. 짝맺은 잇마루와 **같은 출처**여야 한다.
- `primaryContextId`: 사용자가 비서 앱에서 쓰는 **원래 대화**의 `contextId`. 이어 쓸 수 없으면 `null`이고 `originalConversation`은 `verified`가 아니다.

| 호출 | 결과 |
|---|---|
| `GET /connections/{id}` | `200 Connection` |
| `GET /connections?externalRef=…` | `200 {"connections":[…]}` — 만들기 응답을 잃었을 때 |
| `POST /connections/{id}/retry` | `200 Connection` — `failed`에서 이어서 |
| `PUT /connections/{id}/settings` `{"settings":{}}` | `200 Connection` |
| `POST /connections/{id}/credentials` + `Idempotency-Key` | `201 {"credentialId","token"}` — 새 열쇠를 주면 이 연결의 이전 열쇠는 무효 |
| `DELETE /connections/{id}` | `204`(없어도 `204`) — 열쇠 즉시 무효, 대기 업무 차단, 처리 중 업무 취소 요청 |

## 5. 업무 — A2A 1.0

`POST <a2aUrl>` JSON-RPC, `A2A-Version: 1.0`, `Authorization: Bearer <연결 열쇠>`. 메서드 `SendMessage`·`GetTask`·`CancelTask`. 지금 잇마루 중계의 모양을 그대로 쓴다. 더 필요한 것:

1. **연결기 방식 비서도 `contextId`·`taskId` 이어가기를 지원한다.** 지금은 `UnsupportedOperation`이라 여러 차례 대화가 되지 않는다. 지원하지 못하는 비서는 `multiTurn: "unsupported"`.
2. `messageId`가 같으면 업무는 하나다(지금 보장 유지).
3. `INPUT_REQUIRED`의 글은 `status.message.parts[].text`.
4. 승인: `INPUT_REQUIRED` 또는 `AUTH_REQUIRED` 업무의 `metadata["itmaru.approval"] = {"approvalId","kind":"command|file|permissions","summary","target"?}`.
5. 결과 모름: `metadata["itmaru.outcome"] = "unknown"`. 이어온은 실패가 아니라 결과 불명으로 다룬다.
6. 승인한 일의 실제 결과: `metadata["itmaru.approvalResults"] = [{"approvalId","outcome":"completed|failed"}]`. 모르면 넣지 않는다.
7. 확인 글: `message.metadata["itmaru.purpose"] = "connection_check"`이면 원래 대화에 남기지 않고, 답에 요청 글의 표식(`IEON-…`)을 그대로 넣는다. 표식은 비서가 실제로 답해야 하며 잇마루가 대신 채우지 않는다.

`POST /connections/{id}/tasks/lookup` `{"messageId","sealIfAbsent":true}`
→ `200 {"found":true,"kind":"task"|"collaboration","taskId"?,"collaborationId"?}` · `200 {"found":false,"sealed":true}`

- 보낸 응답을 잃었을 때 쓴다. `sealed: true`를 준 뒤에는 **늦게 도착한 같은 `messageId`를 실행하지 않는다.** 이 보장이 있어야 "실행 안 됨"으로 확정할 수 있다.

`POST /connections/{id}/tasks/{taskId}/approvals/{approvalId}` `{"decision":"allow"|"deny"}` → `200 {"state":"allowed"|"denied"}`

- 같은 결정을 다시 보내면 같은 결과, 다른 결정이면 `409 closed`.

## 6. 비서끼리의 협업

`POST /collaborations` `{"messageId","initiatorConnectionId","participantConnectionIds":[],"message","contextId"?,"maxSteps":6}` → `201|200 Collaboration`

```json
{ "collaborationId": "col_…", "state": "working", "contextId": "…",
  "steps": [ { "from": "con_a", "to": "con_b", "taskId": "…", "state": "completed" } ],
  "result": null, "error": null, "approval": null }
```

- 첫 비서가 업무를 받고 잇마루 정책 안에서 다른 비서에게 실제 A2A 업무를 보낸다. `messageId`가 같으면 하나.
- `state`: `submitted` `working` `input_required` `completed` `failed` `canceled` `unknown`. `completed`면 `result.text`.
- `approval`은 5절 4항과 같은 모양이고 결정은 `POST /collaborations/{id}/approvals/{approvalId}`.
- `GET /collaborations/{id}` · `POST /collaborations/{id}/cancel` → `200 Collaboration`.
- 참가자는 모두 같은 짝의 `ready` 연결이어야 한다. 아니면 `409 not_ready`.
- 단계 한도와 같은 비서로 되돌아오는 고리는 잇마루가 막는다.

## 7. 권한과 무효화

- 연결 열쇠는 그 연결의 A2A만 부른다. 기계용 열쇠는 A2A를 부르지 않는다.
- 이어온은 사용자·방 정보를 잇마루에 보내지 않는다. 방 권한은 이어온이 지킨다.
- 해제·짝 끊기 뒤에는 열쇠가 바로 `401`이어야 하고, 처리 중이던 업무의 늦은 결과도 조회되지 않아야 한다.

## 8. 함께 확인할 것(I51)

1. 시험 조직·시험 사용자와 짝맺기를 할 수 있는 잇마루 시험 주소
2. 실제 비서마다 `capabilities`의 근거
3. 응답 유실, 재시작, 정책 거부, 동의 철회를 일으키는 방법
4. 시험에 쓸 실제 비서 호출 횟수(신산님 승인)

## 9. 바뀐 기록

- v1.0 2026-12-22 처음 씀.
