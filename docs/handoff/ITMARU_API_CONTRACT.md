# 잇마루 F51 — 연결 관리 API 계약 (이어온이 요구하는 것)

- 버전 v1.1 · 2026-12-22 · 보내는 쪽: ieon-gateway · 받는 쪽: 잇마루(F51 담당)
- 이어온 설계: [PERSONAL_ASSISTANTS](../design/PERSONAL_ASSISTANTS.md)
- 실행 가능한 예: `tests/pilot/fake-itmaru.mjs`가 이 계약대로 돈다. 잇마루 구현은 `tests/pilot/assistants*.test.mjs`를 대상 주소만 바꿔 돌려 맞춰 볼 수 있게 같은 응답 모양을 지킨다.
- 상태: **잇마루 코드에 아직 없다**(2026-12-22, main `aa10b4c` 확인). 아래는 요구이고 잇마루가 바꾸자고 하면 이 문서를 함께 고친다.

## 0. 역할과 범위 (v1.1, 2026-12-22 신산님 결정)

흐름: `SNS ↔ 이어온 ↔ 잇마루 ↔ 개인비서(Dots·Duet·피클·Muse·버드 등)`. 이어온과 잇마루 사이의 업무는 A2A 1.0 표준이다.

- 잇마루는 특정 비서·메신저에 묶이지 않는 범용 A2A 플랫폼이다. 이어온은 개인비서 연결·관리와 SNS 방 연계의 진입점이다.
- **업무 의뢰·상태 조회·멈추기·결과 회신은 잇마루에 이미 있는 A2A 표준 창구를 그대로 쓴다.** 비서 전용 업무 API나 별도 A2A 처리 구조를 만들지 않는다.
- **F51은 관리 기능만이다:** 사용자 동의(2절), 자동 등록·권한·연결 상태(3·4절), 다시 시도·해제(4절).
- **F51이 없어도 이어온은 동작한다.** 관리 화면에서 만든 호출 열쇠를 이어온에 한 번 넣으면 `GET /a2a/cards` → 카드 → `SendMessage`·`GetTask`·`CancelTask`로 연결한다. F51이 생기면 열쇠를 손으로 옮기는 일이 없어진다.
- 표준을 직접 지원하는 비서는 Agent Card와 엔드포인트로 잇마루에 등록한다. 직접 지원하지 않는 비서는 연결기가 표준 엔드포인트를 제공할 수 있는지 확인하고, 방법이 확인되지 않으면 미지원으로 표시한다.

| 절 | 구분 |
|---|---|
| 1~4, 7 | F51에 필요한 것(관리) |
| 5의 A2A 메서드 | 이미 있음 — 새로 만들지 않음 |
| 5의 "있으면 쓰는 것", 6 | **선택.** 없으면 이어온이 표준만으로 처리한다 |

### 지금 표준만으로 할 때의 빈틈(잇마루 코드 `c191740`을 읽어 확인)

범용 기능으로 채우면 이어온뿐 아니라 모든 A2A 상대에게 도움이 되는 것:

1. `INPUT_REQUIRED`일 때 비서가 물은 글(`status.message`)을 돌려주지 않는다 → 이어온은 "물은 내용이 넘어오지 않았다"고 알린다.
2. `ieon-gateway` 연결기 방식은 `contextId`·`taskId`·`CancelTask`를 받지 않는다 → 이어지는 대화·멈추기가 안 된다.
3. `synthetic-read` 업무는 정해 둔 글만 받으므로 비서 연결에 쓸 수 없다.
4. 승인 요청을 표준 결과로 알 방법이 없다.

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
→ `202 {"state":"pending"}` · `200 {"state":"approved","credential","organization","account","extensions"?:["lookup","collaborations"]}` · `410 {"error":"expired"}` · `403 {"error":"denied"}`

- `extensions`: 5·6절의 선택 기능 중 이 잇마루가 주는 것. 없으면 이어온은 부르지 않는다.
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

`POST <a2aUrl>` JSON-RPC, `A2A-Version: 1.0`, `Authorization: Bearer <연결 열쇠>`. 메서드 `SendMessage`·`GetTask`·`CancelTask`. 지금 잇마루 중계의 모양을 그대로 쓴다. 꼭 지킬 것은 2번(지금도 보장됨)이고, 나머지는 있으면 이어온이 쓰는 것이다.

1. **연결기 방식 비서도 `contextId`·`taskId` 이어가기를 지원한다.** 지금은 `UnsupportedOperation`이라 여러 차례 대화가 되지 않는다. 지원하지 못하는 비서는 `multiTurn: "unsupported"`.
2. `messageId`가 같으면 업무는 하나다(지금 보장 유지).
3. `INPUT_REQUIRED`의 글은 `status.message.parts[].text`.
4. 승인: `INPUT_REQUIRED` 또는 `AUTH_REQUIRED` 업무의 `metadata["itmaru.approval"] = {"approvalId","kind":"command|file|permissions","summary","target"?}`.
5. 결과 모름: `metadata["itmaru.outcome"] = "unknown"`. 이어온은 실패가 아니라 결과 불명으로 다룬다.
6. 승인한 일의 실제 결과: `metadata["itmaru.approvalResults"] = [{"approvalId","outcome":"completed|failed"}]`. 모르면 넣지 않는다.
7. 확인 글: `message.metadata["itmaru.purpose"] = "connection_check"`이면 원래 대화에 남기지 않고, 답에 요청 글의 표식(`IEON-…`)을 그대로 넣는다. 표식은 비서가 실제로 답해야 하며 잇마루가 대신 채우지 않는다.

`POST /connections/{id}/tasks/lookup` `{"messageId","sealIfAbsent":true}`
→ `200 {"found":true,"kind":"task"|"collaboration","taskId"?,"collaborationId"?}` · `200 {"found":false,"sealed":true}`

- **선택(`extensions`의 `lookup`).** 없으면 이어온은 5분 안에 같은 `messageId`·같은 글로 `SendMessage`를 되묻고(잇마루가 한 번만 실행함), 그 뒤에는 결과 불명으로 둔다.
- 보낸 응답을 잃었을 때 쓴다. `sealed: true`를 준 뒤에는 **늦게 도착한 같은 `messageId`를 실행하지 않는다.** 이 보장이 있어야 "실행 안 됨"으로 확정할 수 있다.

`POST /connections/{id}/tasks/{taskId}/approvals/{approvalId}` `{"decision":"allow"|"deny"}` → `200 {"state":"allowed"|"denied"}`

- 같은 결정을 다시 보내면 같은 결과, 다른 결정이면 `409 closed`.

## 6. 비서끼리의 협업

**선택(`extensions`의 `collaborations`).** 없으면 이어온이 함께 부른 비서마다 표준 `SendMessage`로 묻고, 그 답을 모아 맡은 비서에게 표준 업무로 맡긴다. 모두 잇마루를 지나므로 정책·원장은 잇마루가 그대로 쥔다.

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

- v1.1 2026-12-22 역할을 다시 나눔: F51은 관리만, 업무는 A2A 표준, `lookup`·협업 API는 선택(`extensions`). F51 없이 표준만으로 연결하는 길을 이어온에 넣음. 표준의 빈틈 4가지를 적음.
- v1.0 2026-12-22 처음 씀.
