// PA-2·PA-3: 개인비서 자동 연결·1:1 대화·실패 복구·해제(시험용 잇마루, 모델·외부 접속 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world, until } from './assistants-world.mjs';

const text = (w, body) => JSON.stringify(body);

test('비서를 고르고 연결만 누르면: 짝맺기·등록·열쇠·실제 확인까지 되고, 원래 대화로 이어진다', async (t) => {
  const w = await world(t);
  const first = (await w.web('GET', '/v1/assistants')).body;
  assert.deepEqual(first.assistants.map((a) => a.name), ['Dots', 'Duet', '피클', 'Muse', '버드']);
  assert.equal(first.account.state, 'none');
  await w.connect('dots');
  const a = await w.assistant('dots');
  assert.equal(a.link.state, 'ready');
  assert.ok(a.link.verifiedAt); assert.equal(a.link.originalConversation, true);
  assert.equal(a.capabilities.approvals, 'unverified'); // 확인 안 된 기능을 된다고 하지 않는다
  assert.equal(a.capabilities.files, 'unsupported'); // 상대가 안 된다고 알려 준 것은 그대로
  assert.equal(w.fake.executed.length, 0); // 확인 글은 원래 대화에 남지 않음
  const r1 = await w.ask(a.link.conversationId, '안녕'); const r2 = await w.ask(a.link.conversationId, '이어서');
  assert.equal(r1.answer, 'Dots#1: 안녕'); assert.equal(r2.answer, 'Dots#2: 이어서'); // 같은 맥락
  const orig = [...w.fake.connections.values()][0].primaryContextId;
  assert.deepEqual(w.fake.executed.map((e) => e.contextId), [orig, orig]);
});

test('열쇠는 비밀 파일에만 있고 DB·화면 응답에는 없다', async (t) => {
  const w = await world(t);
  await w.connect('dots');
  const secrets = readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8');
  const values = [...w.fake.credentials, ...w.fake.tokens.values()];
  assert.equal(values.length, 2);
  const db = new DatabaseSync(join(w.dir, 'pilot.db'));
  const dump = JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => db.prepare(`SELECT * FROM ${x.name}`).all())); db.close();
  const shown = text(w, (await w.web('GET', '/v1/assistants')).body) + text(w, (await w.web('GET', '/v1/conversations')).body);
  for (const v of values) { assert.ok(secrets.includes(v)); assert.ok(!dump.includes(v)); assert.ok(!shown.includes(v)); }
});

test('지원하지 않는 비서·지원하지 않는 잇마루·거절·표식 없는 답은 연결됨이 되지 않는다', async (t) => {
  await t.test('지원하지 않는 비서는 이유와 함께 막힘', async (t2) => {
    const w = await world(t2);
    await w.connect('dots');
    const b = await until(async () => { const x = await w.assistant('bird'); return x.status === 'unsupported' && x; });
    assert.ok(b.reason);
    assert.equal((await w.web('POST', '/v1/assistants', { assistant: 'bird' })).body.error, 'assistant_unsupported');
  });
  await t.test('연결 API가 없는 잇마루', async (t2) => {
    const w = await world(t2); w.fake.supported = false;
    await w.web('POST', '/v1/assistants', { assistant: 'dots' });
    assert.equal((await w.web('GET', '/v1/assistants')).body.account.error, 'itmaru_not_supported');
    assert.notEqual((await w.assistant('dots')).link.state, 'ready');
  });
  await t.test('잇마루에서 거절', async (t2) => {
    const w = await world(t2, { fake: { autoApprove: false } });
    await w.web('POST', '/v1/assistants', { assistant: 'dots' });
    const acc = (await w.web('GET', '/v1/assistants')).body.account;
    assert.equal(acc.state, 'pairing'); assert.ok(acc.approveUrl.startsWith(w.fake.url));
    w.fake.approve('denied');
    await until(async () => (await w.web('GET', '/v1/assistants')).body.account.error === 'itmaru_pair_denied');
  });
  await t.test('표식이 없는 답', async (t2) => {
    const w = await world(t2); w.fake.verifyReply = '네, 연결됐어요';
    await w.web('POST', '/v1/assistants', { assistant: 'dots' });
    const a = await until(async () => { const x = await w.assistant('dots'); return x.link.state === 'failed' && x; });
    assert.equal(a.link.error, 'assistant_check_mismatch');
    assert.equal((await w.web('GET', '/v1/conversations')).body.conversations.length, 1); // 비서 대화는 아직 없음
    w.fake.verifyReply = null;
    assert.equal((await w.web('POST', `/v1/assistants/${a.link.linkId}/retry`)).status, 200);
    await w.ready('dots');
    assert.equal(w.fake.connections.size, 1); // 다시 해도 두 번 만들지 않음
  });
});

test('동의가 필요한 비서: 동의 주소를 보이고, 동의하면 저절로 이어서 끝난다', async (t) => {
  const w = await world(t, { fake: { consent: ['muse'] } });
  await w.web('POST', '/v1/assistants', { assistant: 'muse' });
  const a = await until(async () => { const x = await w.assistant('muse'); return x.link.state === 'consent' && x; });
  assert.ok(a.link.consentUrl.includes('/consent/'));
  for (const c of w.fake.connections.values()) c.state = 'ready';
  await w.ready('muse');
});

test('연결 도중 응답을 잃거나 서버를 다시 켜도 하나만 만들고 이어서 끝낸다', async (t) => {
  const w = await world(t);
  const lost = new Set();
  w.fake.fault = (name) => { const k = name.replace(/con_\w+(-\w+)*/, 'C'); if ((/^POST \/connections/.test(k) || k === 'SendMessage') && !lost.has(k)) { lost.add(k); return 'after'; } return null; };
  await w.web('POST', '/v1/assistants', { assistant: 'dots' });
  await until(() => w.fake.connections.size === 1);
  await w.restart();
  await w.ready('dots');
  assert.equal(w.fake.connections.size, 1);
  assert.ok(lost.size >= 3, [...lost].join());
});

test('질문: 접수 응답 유실 → 다시 보내지 않고 조회로 이어 봄, 닿지 않은 것은 실행 안 됨', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  let once = 'after';
  w.fake.fault = (name) => { if (name !== 'SendMessage') return null; const x = once; once = null; return x; };
  assert.equal((await w.ask(id, '하나')).answer, 'Dots#1: 하나');
  assert.equal(w.fake.executed.length, 1);
  once = 'before';
  const r = await w.ask(id, '둘');
  assert.equal(r.status, 'failed'); assert.equal(r.errorCode, 'itmaru_not_sent');
  assert.equal(w.fake.executed.length, 1);
  assert.equal((await w.ask(id, '셋')).answer, 'Dots#2: 셋'); // 막히지 않고 계속 쓸 수 있음
});

test('잇마루가 끊기면 결과 불명, 돌아오면 다시 보내지 않고 실제 결과로 정리', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const requestId = await w.send(id, '느리게 해 줘');
  await w.status(requestId, 'running');
  w.fake.down = true;
  await w.status(requestId, 'unknown');
  assert.equal((await w.web('GET', `/v1/requests/${requestId}`)).body.errorCode, 'itmaru_unreachable');
  w.fake.finish('늦게 끝남'); w.fake.down = false;
  assert.equal((await w.status(requestId, 'completed')).answer, '늦게 끝남');
  assert.equal(w.fake.executed.length, 1);
});

test('이어온을 다시 켜도 처리 중이던 질문을 이어 본다(두 번 실행 없음)', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const requestId = await w.send(id, '느리게 해 줘');
  await w.status(requestId, 'running');
  await w.restart();
  w.fake.finish('다시 켠 뒤');
  assert.equal((await w.status(requestId, 'completed')).answer, '다시 켠 뒤');
  assert.equal(w.fake.executed.length, 1);
});

test('같은 접수 키는 한 번만 실행, 실패·되물음·멈추기', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const a = await w.web('POST', `/v1/conversations/${id}/requests`, { question: '한 번' }, { 'idempotency-key': 'same-key-1' });
  const b = await w.web('POST', `/v1/conversations/${id}/requests`, { question: '한 번' }, { 'idempotency-key': 'same-key-1' });
  assert.equal(a.body.requestId, b.body.requestId);
  await w.status(a.body.requestId, 'completed');
  assert.equal(w.fake.executed.length, 1);
  assert.equal((await w.ask(id, '실패해')).errorCode, 'assistant_failed');
  assert.equal((await w.ask(id, '되물음')).answer, '몇 시로 할까요?');
  const before = w.fake.tasks.size;
  assert.match((await w.ask(id, '세 시')).answer, /세 시/);
  assert.equal(w.fake.tasks.size, before); // 되물은 업무를 이어서 함
  const requestId = await w.send(id, '느리게'); await w.status(requestId, 'running');
  await w.web('POST', `/v1/requests/${requestId}/stop`);
  await w.status(requestId, 'cancelled');
  assert.equal([...w.fake.tasks.values()].at(-1).state, 'CANCELED');
});

test('승인: 카드로 묻고 결정이 비서에게 한 번만 가며 실제 실행 결과가 붙는다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const go = async (decision) => {
    const requestId = await w.send(id, '승인 필요한 일');
    const card = await until(async () => (await w.web('GET', `/v1/conversations/${id}/cards`)).body.cards.find((c) => c.kind === 'approval'));
    assert.equal(card.summary, '메일 보내기 · 보낼 곳'); assert.equal(card.cwd ?? null, null); // 비서 일을 PC 명령·작업 폴더로 부르지 않는다
    assert.equal((await w.web('POST', `/v1/approvals/${card.approvalId}`, { decision })).status, 200);
    return { r: await w.status(requestId, 'completed'), card };
  };
  let once = true;
  w.fake.fault = (name) => { if (/approvals/.test(name) && once) { once = false; return 'after'; } return null; };
  const ok = await go('allow');
  assert.match(ok.r.answer, /승인 필요한 일/);
  const done = (await w.web('GET', `/v1/conversations/${id}/approvals`)).body.approvals.find((a) => a.approvalId === ok.card.approvalId);
  assert.equal(done.execStatus, 'completed');
  assert.equal((await go('deny')).r.answer, '하지 않았어요');
  assert.deepEqual(w.fake.decisions.map((d) => d.decision), ['allow', 'deny']);
});

test('해제: 바로 막히고, 잇마루가 닿지 않으면 닿을 때까지 지우며, 늦은 답·열쇠·기록이 남지 않는다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const { linkId } = (await w.assistant('dots')).link;
  const requestId = await w.send(id, '느리게'); await w.status(requestId, 'running');
  w.fake.down = true;
  assert.equal((await w.web('DELETE', `/v1/assistants/${linkId}`)).status, 202);
  assert.ok(!(await w.web('GET', '/v1/conversations')).body.conversations.some((c) => c.conversationId === id));
  assert.equal((await w.web('GET', `/v1/requests/${requestId}`)).status, 404);
  assert.equal((await w.assistant('dots')).link.state, 'removing');
  await w.restart(); // 해제 도중 다시 켜도 이어서
  w.fake.finish('늦은 답'); w.fake.down = false;
  await until(async () => !(await w.assistant('dots')).link);
  assert.equal(w.fake.connections.size, 0); assert.equal(w.fake.tokens.size, 0);
  assert.ok(!readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8').includes(`link:${linkId}`));
  assert.equal((await w.web('GET', `/v1/requests/${requestId}`)).status, 404);
  await w.connect('dots'); // 다시 연결할 수 있다
});

test('잇마루에서 짝을 끊으면 멈춤으로 보이고, 다시 허용하면 같은 연결로 돌아온다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  w.fake.credentials.clear(); w.fake.tokens.clear();
  await w.ask(id, '보내 봐');
  await until(async () => (await w.web('GET', '/v1/assistants')).body.account.state === 'revoked');
  assert.notEqual((await w.assistant('dots')).link.state, 'ready');
  assert.equal((await w.web('POST', `/v1/conversations/${id}/requests`, { question: '또' }, { 'idempotency-key': 'blocked-1' })).body.error, 'assistant_not_ready');
  await w.web('POST', '/v1/assistants/account');
  await w.ready('dots');
  assert.match((await w.ask(id, '다시')).answer, /다시/);
  assert.equal(w.fake.connections.size, 1);
});

test('잇마루와 연결 끊기: 모든 비서가 사라지고 잇마루의 열쇠도 무효가 된다', async (t) => {
  const w = await world(t); await w.connect('dots'); await w.connect('duet');
  w.fake.down = true;
  assert.equal((await w.web('DELETE', '/v1/assistants/account')).status, 204);
  assert.equal((await w.web('GET', '/v1/assistants')).body.assistants.filter((a) => a.link).length, 0);
  w.fake.down = false;
  await until(() => w.fake.credentials.size === 0);
  await until(() => !existsSync(join(w.dir, 'itmaru-credentials.json')) || readFileSync(join(w.dir, 'itmaru-credentials.json'), 'utf8') === '{}');
});

test('고급 설정: 이름 겹침·잘못된 값은 거절, 잇마루 설정은 잇마루에 저장, 주소는 관리자·https만', async (t) => {
  const w = await world(t); await w.connect('dots'); await w.connect('duet');
  const { linkId } = (await w.assistant('dots')).link;
  const put = (b) => w.web('PUT', `/v1/assistants/${linkId}`, b);
  assert.equal((await put({ callNames: ['듀엣'] })).body.error, 'call_name_taken');
  assert.equal((await put({ remoteSettings: { approvalMode: 'always' } })).body.error, 'bad_settings');
  assert.equal((await put({ callNames: ['비서'], groupContext: 'shared', maxSteps: 3, remoteSettings: { approvalMode: 'deny' } })).status, 200);
  const l = (await w.assistant('dots')).link;
  assert.deepEqual([l.callNames, l.groupContext, l.maxSteps, l.remoteSettings.approvalMode], [['비서'], 'shared', 3, 'deny']);
  assert.equal([...w.fake.connections.values()].find((c) => c.assistant === 'dots').settings.approvalMode, 'deny');
  for (const url of ['http://example.com', 'https://a:b@example.com', 'https://example.com/x', 'ftp://x']) assert.equal((await w.web('PUT', '/v1/assistants/server', { url })).body.error, 'bad_url', url);
  assert.equal((await w.web('PUT', '/v1/assistants/server', { url: 'https://itmaru.example.com' })).body.itmaruUrl, 'https://itmaru.example.com');
});

test('잇마루가 바쁘면(429) 허용 결정과 멈추기를 버리지 않고 다시 전한다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  const q = await w.send(id, '승인 받아 줘');
  const card = await until(async () => (await w.web('GET', `/v1/conversations/${id}/approvals`)).body.approvals.find((a) => a.status === 'pending'));
  let busy = 2; w.fake.fault = (n) => (n.includes('/approvals/') && busy-- > 0 ? 429 : null);
  assert.equal((await w.web('POST', `/v1/approvals/${card.approvalId}`, { decision: 'allow' })).status, 200);
  await w.status(q, 'completed');
  assert.deepEqual(w.fake.decisions.map((d) => d.decision), ['allow']);
  const s = await w.send(id, '느리게 해'); await until(() => w.fake.executed.length === 2);
  busy = 2; w.fake.fault = (n) => (n === 'CancelTask' && busy-- > 0 ? 429 : null);
  await w.web('POST', `/v1/requests/${s}/stop`, {});
  await w.status(s, 'cancelled');
});

test('잇마루에서 연결이 사라져 새로 연결하면 새 연결의 대화로 묻고, 옛 결과 불명을 "실행 안 됨"으로 정하지 않는다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  await w.ask(id, '안녕');
  const slow = await w.send(id, '느리게 해'); await until(() => w.fake.executed.length === 2);
  w.fake.down = true; await w.status(slow, 'unknown');
  w.fake.connections.clear(); w.fake.tokens.clear(); w.fake.byMessage.clear(); w.fake.tasks.clear();
  const link = (await w.assistant('dots')).link.linkId;
  w.app.store.assistants.saveLink(link, { nextAt: 0 }); w.fake.down = false;
  await until(async () => (await w.assistant('dots')).link.state === 'failed');
  await w.web('POST', `/v1/assistants/${link}/retry`, {}); await w.ready('dots');
  assert.equal(w.app.store.assistants.conv(id).contextId, [...w.fake.connections.values()][0].primaryContextId);
  const r = (await w.web('GET', `/v1/requests/${slow}`)).body;
  assert.equal(r.status, 'unknown'); assert.ok(['assistant_outcome_unknown', 'assistant_task_gone'].includes(r.errorCode), r.errorCode);
});

test('보낸 응답을 잃은 사이 짝이 끊겨도 "보내는 중"에 멈추지 않고, 다시 허용하면 실제 결과로 정리한다', async (t) => {
  const w = await world(t); const id = await w.connect('dots');
  w.fake.fault = (n) => { if (n !== 'SendMessage') return null; w.app.store.assistants.saveAccount('u_sinsan', { state: 'revoked' }); w.fake.fault = null; return 'after'; };
  const secrets = join(w.dir, 'itmaru-credentials.json');
  const before = readFileSync(secrets, 'utf8');
  const { writeFileSync } = await import('node:fs');
  const fault = w.fake.fault; w.fake.fault = (n) => { const r = fault(n); if (r) { const v = JSON.parse(before); delete v['acct:u_sinsan']; writeFileSync(secrets, JSON.stringify(v)); } return r; };
  const q = await w.send(id, '안녕');
  assert.equal((await w.status(q, 'unknown')).errorCode, 'itmaru_unreachable');
  await w.web('POST', '/v1/assistants/account');
  assert.match((await w.status(q, 'completed')).answer, /안녕/);
  assert.equal(w.fake.executed.length, 1);
});

test('비서 둘을 동시에 연결해도 짝맺기는 하나, 없는 사용자 삭제는 내 비서를 건드리지 않는다', async (t) => {
  const w = await world(t);
  await Promise.all(['dots', 'duet'].map((assistant) => w.web('POST', '/v1/assistants', { assistant })));
  await w.ready('dots'); await w.ready('duet');
  assert.equal(w.fake.pairings.size, 1);
  assert.equal((await w.web('DELETE', '/v1/admin/users/u_sinsan')).status, 404);
  assert.equal((await w.assistant('dots')).link.state, 'ready');
});
