// F67 공동 시험: 실제 잇마루와 실제 이어온. 비서·메신저만 가짜. 실행 방법은 run.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { joint as open, byHand, until, nap, MEM, DM, GROUP } from './joint.mjs';

// 실패하면 오간 요청과 잇마루의 업무 상태를 남긴다
let last; const joint = async (t, o) => (last = await open(t, o));
const check = (name, fn) => test(name, async (t) => { last = null; try { await fn(t); } catch (e) { if (last) console.log(`--- ${name}\n${last.trace()}`); throw e; } });
const EXT = 'https://itmaru.sinsan.kr/a2a/extensions/message-origin/v1'; const KEY = /^itm_[0-9a-f-]{36}\.[\w-]{43}$/;
const DAY = 86_400_000; const secretOf = (k) => k.slice(41);
// 이어온을 거치지 않고 열쇠로 잇마루를 직접 부른다(막히는지 볼 때만)
const direct = (j, k) => async (method, path, data) => { const r = await fetch(j.gate.origin + path, { method, headers: { authorization: `Bearer ${k}`, ...(data ? { 'content-type': 'application/json', 'a2a-version': '1.0' } : {}) }, body: data && JSON.stringify(data) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const rpc = (j, k) => async (skill, method, params) => (await direct(j, k)('POST', `/a2a/${skill}`, { jsonrpc: '2.0', id: 1, method, params })).body;
const skillOf = async (j, k, name = '알파') => (await direct(j, k)('GET', '/a2a/cards')).body.cards.find((c) => c.name === name)?.id;
const live = (j, login) => Number(j.lab.sql(`SELECT count(*) FROM itmaru.service_links k JOIN itmaru.members m ON m.id=k.member_id WHERE m.login_normalized='${login}' AND k.ended_at IS NULL`));
const sends = (j) => j.gate.seen.filter((x) => x.body.includes('"SendMessage"'));
const NOTICE = '개인 파일은 이어온 웹에서 확인하세요'; const sha = (x) => createHash('sha256').update(x).digest('hex');
const tasks = (j) => Number(j.lab.sql('SELECT count(*) FROM itmaru.tasks'));

check('버튼 → 허용 → 복귀 → 비서 표시 → 의뢰 → 결과 → 해제', async (t) => {
  const j = await joint(t); const s = j.services.ieon; const [p] = j.persons; await j.connectAt(p, 'alpha'); await j.connectAt(p, 'beta'); j.answering();
  assert.deepEqual(s.introduction, { name: '이어온', opens: `${s.web.origin}/assistants`, redirects: [`${s.web.origin}/assistants`] });
  const back = await s.decide(p, await s.start()); assert.equal(back.iss, j.gate.origin); assert.equal(s.held(), null); assert.equal(live(j, 'person_one'), 0); // 허용만으로는 이어지지 않는다
  assert.deepEqual([(await s.finish(back)).body, (await s.acc()).state], [{ count: 2 }, 'paired']); assert.match(s.held(), KEY); assert.equal(live(j, 'person_one'), 1);
  const conv = await s.ready('알파'); await s.ready('베타'); assert.equal(j.inbox().length, 0); // 확인용 의뢰를 보내지 않는다
  const r = await s.ask(conv, '첫 의뢰'); assert.deepEqual([r.status, r.answer], ['completed', '답(첫 의뢰)']); const [got] = j.inbox(); assert.deepEqual([got.origin.author, got.origin.owner, got.origin.authority, got.origin.room], ['person', true, 'instruct', 'web']);
  assert.equal((await s.ask(conv, '이어서')).answer, '답(이어서)'); assert.equal(j.inbox()[1].contextId, got.contextId);
  // 열쇠와 허용값은 이어온의 화면·응답, 잇마루의 DB·기록 어디에도 없다. 잇마루에는 지문만 간다
  const key = s.held(); const shown = s.web.seen.map((x) => x.answer + x.url).join('') + JSON.stringify((await s.w.web('GET', '/v1/assistants')).body);
  const dump = j.lab.sql("SELECT string_agg(query_to_xml('SELECT * FROM itmaru.'||table_name,true,false,'')::text,'') FROM information_schema.tables WHERE table_schema='itmaru' AND table_type='BASE TABLE'"); assert.ok(dump.length > 1000);
  for (const secret of [secretOf(key), back.code]) for (const where of [shown, dump, j.lab.output(), JSON.stringify(j.home.requests)]) assert.ok(!where.includes(secret));
  assert.ok(!j.gate.seen.filter((x) => x.what === 'POST /a2a/key').some((x) => x.body.includes(secretOf(key))));
  // 이어온에서 끊기
  assert.equal((await s.w.web('DELETE', '/v1/assistants/account')).status, 204); await until(() => live(j, 'person_one') === 0); assert.equal((await direct(j, key)('GET', '/a2a/cards')).status, 401); assert.equal((await s.acc()).state, 'none');
  // 다시 잇고, 이번에는 잇마루에서 끊기 → 버튼이 다시 보인다
  assert.deepEqual((await s.link(p)).body, { count: 2 }); const again = await s.ready('알파'); const { services } = await p.api('/api/my/services'); await p.api(`/api/my/services/${services[0].id}/release`, {});
  assert.equal((await s.ask(again, '끊긴 뒤')).status, 'failed'); const a = await s.acc(); assert.deepEqual([a.state, a.error, a.link.can], ['revoked', 'itmaru_link_lost', true]); assert.ok(!j.inbox().some((x) => x.text.includes('끊긴 뒤')));
  await s.link(p); assert.equal((await s.ask(await s.ready('알파'), '새로')).answer, '답(새로)');
  // 거부하면 연결이 그대로다
  const no = await s.decide(p, await s.start(), false); assert.equal((await s.finish(no)).body.error, 'itmaru_pair_denied'); assert.equal((await s.ask(await s.ready('알파'), '그대로')).answer, '답(그대로)');
  t.diagnostic(`request ${r.requestId}`);
});

check('두 사용자·두 서비스·1:1·단체방에서 섞이지 않는다', async (t) => {
  const j = await joint(t, { hubs: ['ieon', 'other'], people: ['pair_one', 'pair_two'], agents: { alpha: '알파' } }); const [one, two] = j.persons; const { ieon, other } = j.services; const member = ieon.w.as(MEM);
  await j.connectAt(one, 'alpha'); await j.connectAt(two, 'alpha');
  await ieon.link(one); await ieon.link(two, member); await other.link(one); assert.equal(live(j, 'pair_one'), 2); assert.equal(live(j, 'pair_two'), 1);
  const slots = [{ s: ieon, who: ieon.w.web, conv: await ieon.ready('알파'), k: ieon.held(), label: 'A' }, { s: ieon, who: member, conv: await ieon.ready('알파', member), k: ieon.held(MEM), label: 'B' }, { s: other, who: other.w.web, conv: await other.ready('알파'), k: other.held(), label: 'C' }];
  const bots = {}; for (const [n, s] of Object.entries({ ieon, other })) { const b = bots[n] = s.w.bot('telegram', { waitMs: 20_000 }); await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true }); assert.equal((await s.room('알파', DM)).status, 200); assert.equal((await s.room('알파', GROUP)).status, 200); }
  // 여러 곳에서 한꺼번에 묻고, 답은 거꾸로 돌려준다. 내 1:1 방은 웹과 같은 대화라 둘째 묶음으로 보낸다
  j.answering(null); const wave = async (n, go) => { const all = go(); await until(() => j.inbox().length === n, 40_000); for (const r of j.inbox().reverse()) if (r.answer === undefined) { r.answer = `답(${r.text})`; await nap(30); } return Promise.all(all); }; const pairs = Object.entries(bots);
  const first = await wave(5, () => [...slots.map((x) => x.s.ask(x.conv, `웹${x.label}`, x.who)), ...pairs.map(([n, b]) => b.say(-100, `알파, 단체-${n}`, { isGroup: true }))]); assert.deepEqual(first.slice(0, 3).map((r) => r.answer), ['답(웹A)', '답(웹B)', '답(웹C)']);
  await wave(7, () => pairs.map(([n, b]) => b.say(1, `일대일-${n}`))); const box = j.inbox();
  for (const [n, b] of Object.entries(bots)) {
    const m = n === 'ieon' ? 'other' : 'ieon'; const of = (c) => b.out.filter((x) => x.chat === c).map((x) => x.text).join('\n');
    await until(() => of('1').includes(`일대일-${n}`) && of('-100').includes(`단체-${n}`), 20_000);
    for (const [c, no] of [['1', '단체-'], ['-100', '일대일-'], ['1', `-${m}`], ['-100', `-${m}`], ['1', '웹'], ['-100', '웹']]) assert.ok(!of(c).includes(no), `${n} ${c} ${no}`);
    for (const [c, x] of [['1', `일대일-${n}`], ['-100', `단체-${n}`]]) assert.equal(b.out.filter((o) => o.chat === c && o.text.includes(x)).length, 1); // 결과는 한 번만
  }
  // 비서가 본 것: 사람마다 자리가 다르고, 서비스·방마다 번호가 다르다. 메신저의 번호는 없다
  const by = (x) => box.find((r) => r.text.includes(x)); assert.notEqual(by('웹A').where, by('웹B').where); assert.equal(by('웹A').where, by('웹C').where);
  assert.deepEqual([by('일대일-ieon').origin.room, by('단체-ieon').origin.room], ['direct', 'group']); assert.equal(by('일대일-ieon').origin.authorRef, by('웹A').origin.authorRef); assert.equal(new Set(['웹A', '웹B', '웹C'].map((x) => by(x).origin.authorRef)).size, 3);
  assert.equal(new Set(['일대일-ieon', '단체-ieon', '일대일-other', '단체-other'].map((x) => by(x).origin.roomRef)).size, 4); assert.ok(!JSON.stringify(box.map((r) => r.origin)).includes('telegram')); assert.equal(new Set(box.map((r) => r.contextId)).size, 5); assert.equal(by('웹A').contextId, by('일대일-ieon').contextId);
  // 남의 의뢰·다른 방의 대화: 이어온의 API로도, 열쇠로 직접 불러도 못 한다
  const before = j.inbox().length; assert.equal((await ieon.ask(slots[0].conv, '남의 대화', member)).status, 404); assert.equal((await ieon.ask(slots[1].conv, '남의 대화')).status, 404);
  const mark = (o) => ({ extensions: [EXT], metadata: { [EXT]: { author: 'person', owner: true, authority: 'instruct', authorRef: 'x', roomRef: 'x', room: 'direct', ...o } } });
  const send = (o, m = {}) => ({ message: { messageId: randomUUID(), role: 'ROLE_USER', parts: [{ text: '끼어들기' }], ...mark(o), ...m }, configuration: { returnImmediately: true } });
  const sent = sends(j).map((x) => JSON.parse(x.answer).result?.task).filter(Boolean); const mine = await Promise.all(slots.map(async (x) => ({ ...x, skill: await skillOf(j, x.k), call: rpc(j, x.k) }))); let refused = 0;
  for (const task of new Map(sent.map((x) => [x.id, x])).values()) { let open = 0; for (const x of mine) { const r = await x.call(x.skill, 'GetTask', { id: task.id }); if (r.error) { refused++; assert.ok((await x.call(x.skill, 'SendMessage', send({}, { contextId: task.contextId }))).error); assert.ok((await x.call(x.skill, 'CancelTask', { id: task.id })).error); } else open++; assert.ok((await x.call(x.skill, 'SendMessage', send({ roomRef: 'elsewhere', room: 'group' }, { contextId: task.contextId }))).error, '다른 방에서 이어 씀'); } assert.equal(open, 1); }
  assert.equal(refused, 14);
  for (const o of [{ owner: false }, { owner: false, authority: 'inform' }, { author: 'agent' }, { authorRef: undefined }, { roomRef: undefined }]) assert.ok((await mine[0].call(mine[0].skill, 'SendMessage', send(o))).error); // 다른 사람의 의뢰
  // 단체방의 다른 사람은 이어온에서 막힌다
  const n = sends(j).length; await bots.ieon.say(-100, '알파, 손님의 말', { isGroup: true, userId: '2' }); await nap(300); assert.equal(sends(j).length, n); assert.equal(j.inbox().length, before);
  // 방을 끄면 그 방에서만 못 쓴다
  await ieon.room('알파', GROUP, false); await bots.ieon.say(-100, '알파, 끈 뒤', { isGroup: true }); await nap(300); assert.ok(!j.inbox().some((r) => r.text.includes('끈 뒤')));
  // 하나를 끊어도 나머지 둘은 그대로다
  j.answering(); await ieon.w.web('DELETE', '/v1/assistants/account'); await until(() => live(j, 'pair_one') === 1); assert.equal((await ieon.ask(slots[1].conv, '남은 B', member)).answer, '답(남은 B)'); assert.equal((await other.ask(slots[2].conv, '남은 C')).answer, '답(남은 C)');
  t.diagnostic(`tasks ${sent.map((x) => x.id).join(' ')}`);
});

check('중복 요청·중복 결과가 없고, 해제한 비서는 다시 연결되지 않는다', async (t) => {
  const j = await joint(t, { people: ['once_one'] }); const s = j.services.ieon; const [p] = j.persons; await j.connectAt(p, 'alpha'); j.answering(); await s.link(p); const conv = await s.ready('알파');
  const key = randomUUID(); const all = await Promise.all([1, 2, 3].map(() => s.ask(conv, '한 번만', s.w.web, key))); assert.equal(new Set(all.map((r) => r.requestId)).size, 1); assert.equal(j.inbox().filter((r) => r.text === '한 번만').length, 1); assert.equal(tasks(j), 1);
  // 같은 허용을 두 번 마무리하지 못하고, 두 탭에서 잇더라도 연결은 하나다
  const back = await s.decide(p, await s.start()); const twice = await Promise.all([s.finish(back), s.finish(back)]); assert.equal(twice.filter((r) => r.status === 200).length, 1); assert.equal((await s.finish(back)).status, 400); assert.equal(live(j, 'once_one'), 1);
  // 나중에 연결한 비서는 저절로 보이고, 사람이 해제한 비서는 목록을 다시 읽어도·재시작해도·다시 이어도 그대로 해제다
  await j.connectAt(p, 'beta'); await s.ready('베타'); const link = (await s.find('알파')).link.linkId; assert.ok([202, 204].includes((await s.w.web('DELETE', `/v1/assistants/${link}`)).status)); await until(async () => !(await s.find('알파')).link);
  const gone = async (when) => { await until(() => s.find('알파'), 20_000); await nap(900); assert.equal((await s.find('알파')).link, null, when); assert.ok((await s.find('베타')).link, when); }; await gone('목록 다시 읽기'); await s.w.restart(); await gone('재시작'); assert.equal((await s.link(p)).status, 200); await gone('다시 잇기');
  assert.equal((await s.w.web('POST', '/v1/assistants', { assistant: (await s.find('알파')).assistant })).status, 201); assert.equal((await s.ask(await s.ready('알파'), '직접 다시')).answer, '답(직접 다시)');
});

check('응답을 잃거나 양쪽이 다시 켜져도 한 번만 실행하고 결과를 찾아온다', async (t) => {
  const j = await joint(t, { people: ['lost_one'], agents: { alpha: '알파' } }); const s = j.services.ieon; const [p] = j.persons; await j.connectAt(p, 'alpha');
  // 허용값 교환의 답을 잃으면 앞 상태로 돌아가 다시 누를 수 있다
  const lose = (what, n = 1) => { j.gate.fault = (w, row) => (what(w, row) && n-- > 0 ? 'after' : null); }; lose((w) => w === 'POST /oauth/token'); const first = await s.link(p); assert.notEqual(first.status, 200); assert.equal(s.held(), null); assert.equal((await s.acc()).link.can, true); assert.equal(live(j, 'lost_one'), 0);
  // 열쇠 등록의 답을 두 번 잃어도 같은 열쇠로 마무리한다
  lose((w) => w === 'POST /a2a/key', 2); assert.equal((await s.link(p)).status, 202); await until(async () => (await s.acc()).state === 'paired', 20_000); assert.equal(new Set(j.gate.seen.filter((x) => x.what === 'POST /a2a/key').map((x) => x.body)).size, 1); assert.equal(live(j, 'lost_one'), 1); const conv = await s.ready('알파');
  // 의뢰의 답을 잃음
  j.answering(); lose((w, r) => r.body.includes('"SendMessage"')); const r = await s.ask(conv, '답을 잃은 의뢰'); const id = r.requestId; const end = await until(async () => { const x = (await s.w.web('GET', `/v1/requests/${id}`)).body; return x.status === 'completed' && x; }, 40_000); assert.equal(end.answer, '답(답을 잃은 의뢰)'); assert.equal(j.inbox().filter((x) => x.text === '답을 잃은 의뢰').length, 1); j.gate.fault = null;
  // 일하는 중 이어온이 다시 켜짐, 이어서 잇마루가 다시 켜짐
  for (const [name, again] of [['이어온', () => s.w.restart()], ['잇마루', () => j.lab.start()]]) {
    j.answering(null); const text = `${name} 재시작 중`; const q = await s.w.send(conv, text); await until(() => sends(j).some((x) => x.body.includes(text) && x.answer.includes('TASK_STATE_WORKING')), 20_000); await again(); j.answering();
    const done = await until(async () => { const x = (await s.w.web('GET', `/v1/requests/${q}`)).body; return x.status === 'completed' && x; }, 60_000).catch((e) => { throw new Error(`${name}\n${j.trace()}`, { cause: e }); }); assert.equal(done.answer, `답(${text})`); assert.equal(j.inbox().filter((x) => x.text === text).length, 1);
  }
  // 잇마루가 비서에게 보내는 순간 꺼짐: 다시 보내지 않으므로 실행은 한 번이고, 성공으로 꾸미지 않고 "결과 모름"이 된다(잇마루 60초)
  j.answering(null); let off1; let hit = false; for (const u of j.home.users.values()) u.requests.push = function (x) { const n = Array.prototype.push.call(this, x); if (x.text === '보내는 순간 꺼짐') { off1 = j.lab.stop(); hit = true; } return n; }; // 비서가 받는 바로 그 순간
  const mid = await s.w.send(conv, '보내는 순간 꺼짐'); await until(() => hit); await off1; assert.ok(!sends(j).some((x) => x.body.includes('보내는 순간 꺼짐') && x.status === 200), '이미 답함'); await j.lab.start(); j.answering();
  const lostOne = await until(async () => { const x = (await s.w.web('GET', `/v1/requests/${mid}`)).body; return x.errorCode === 'assistant_outcome_unknown' && x; }, 120_000); assert.equal(lostOne.status, 'unknown'); assert.equal(lostOne.answer, null); assert.equal(j.inbox().filter((x) => x.text === '보내는 순간 꺼짐').length, 1);
  assert.equal((await s.w.web('POST', `/v1/requests/${mid}/stop-waiting`)).status, 200); // 사람이 정리하면 다음 의뢰를 보낼 수 있다
  // 잇마루가 꺼져 있는 동안의 의뢰는 거짓 성공이 되지 않고, 켜지면 이어 쓴다
  await j.lab.stop(); const off = await s.ask(conv, '꺼진 동안'); assert.ok(['failed', 'unknown'].includes(off.status), off.status); await j.lab.start(); assert.ok(s.held()); assert.equal((await until(async () => { const x = (await s.w.web('GET', `/v1/requests/${off.requestId}`)).body; return x.status === 'completed' && x; }, 40_000)).answer, '답(꺼진 동안)'); assert.equal(j.inbox().filter((x) => x.text === '꺼진 동안').length, 1); assert.equal((await s.ask(conv, '켜진 뒤')).answer, '답(켜진 뒤)');
  assert.equal(new Set(j.inbox().map((x) => x.messageId)).size, j.inbox().length);
});

check('열쇠를 스스로 바꾸고, 만료되면 다시 잇는다. 끊기는 닿을 때까지 한다', async (t) => {
  const j = await joint(t, { people: ['key_one'], agents: { alpha: '알파' }, timing: { renewRetryMs: 500 } }); const s = j.services.ieon; const [p] = j.persons; await j.connectAt(p, 'alpha'); j.answering(); await s.link(p); const conv = await s.ready('알파'); await s.ask(conv, '앞'); const first = s.held();
  // 기한이 30일 안으로 들어오면 바꾼다. 첫 등록의 답은 잃는다
  const { writeFileSync, readFileSync } = await import('node:fs'); const f = `${s.w.dir}/itmaru-credentials.json`; const soon = new Date(Date.now() + 10 * DAY).toISOString(); let lost = 1; j.gate.fault = (w) => (w === 'POST /a2a/key' && lost-- > 0 ? 'after' : null);
  await s.w.restart(() => { const x = JSON.parse(readFileSync(f, 'utf8')); x['acct:u_sinsan'].link.expiresAt = soon; writeFileSync(f, JSON.stringify(x)); }); await until(() => s.held() !== first, 30_000); const second = s.held();
  await until(async () => (await direct(j, first)('GET', '/a2a/cards')).status === 401, 20_000); assert.equal((await direct(j, second)('GET', '/a2a/cards')).status, 200); assert.equal(live(j, 'key_one'), 1); assert.equal((await s.ask(conv, '뒤')).answer, '답(뒤)'); assert.equal(j.inbox().at(-1).contextId, j.inbox()[0].contextId); assert.equal(j.inbox().at(-1).origin.authorRef, j.inbox()[0].origin.authorRef); await nap(1200); assert.equal(s.held(), second);
  // 만료: 잇마루의 기한이 지나면 의뢰를 보내지 않고 다시 잇게 한다
  j.lab.sql(`UPDATE itmaru.credentials SET expires_at=now()-interval '1 second' WHERE id='${second.slice(4, 40)}'`); assert.equal((await s.ask(conv, '만료 뒤')).status, 'failed'); const a = await s.acc(); assert.deepEqual([a.state, a.error, a.link.can], ['revoked', 'itmaru_link_lost', true]); assert.ok(!j.inbox().some((x) => x.text === '만료 뒤'));
  await s.link(p); assert.equal((await s.ask(await s.ready('알파'), '복구')).answer, '답(복구)'); assert.equal(live(j, 'key_one'), 1);
  // 운영자가 서비스를 중지하면(503) 열쇠를 버리지 않는다
  const [svc] = (await j.operator.api('/api/operator/services')).services; await j.operator.api(`/api/operator/services/${svc.id}/stop`, {}); const k = s.held(); const held = await s.ask(await s.ready('알파'), '중지 중'); assert.equal(held.status, 'unknown'); assert.equal(s.held(), k); assert.equal((await s.acc()).state, 'paired'); await j.operator.api(`/api/operator/services/${svc.id}/start`, {}); assert.equal((await until(async () => { const x = (await s.w.web('GET', `/v1/requests/${held.requestId}`)).body; return x.status === 'completed' && x; }, 40_000)).answer, '답(중지 중)'); assert.equal(j.inbox().filter((x) => x.text === '중지 중').length, 1); const on = await s.ask(await s.ready('알파'), '다시 시작'); assert.equal(on.answer, '답(다시 시작)', `${JSON.stringify([held, on])}\n${j.trace()}`);
  // 잇마루가 꺼진 채 끊고 이어온까지 다시 켜도, 닿으면 잇마루의 열쇠가 없어진다
  await j.lab.stop(); assert.equal((await s.w.web('DELETE', '/v1/assistants/account')).status, 204); assert.equal(s.held(), null); await s.w.restart(); await j.lab.start(); await until(() => live(j, 'key_one') === 0, 40_000); await until(() => !s.file().orphans, 20_000); assert.equal((await s.acc()).state, 'none');
  // 양쪽에서 동시에 끊기
  await s.link(p); await s.ready('알파'); await Promise.all([s.w.web('DELETE', '/v1/assistants/account'), p.call(`/api/my/services/${svc.id}/release`, {})]); await until(() => live(j, 'key_one') === 0 && !s.file().orphans, 20_000); assert.equal((await s.acc()).state, 'none'); assert.equal((await s.link(p)).status, 200);
});

check('첨부가 그대로 오가고, 단체방에는 파일을 올리지 않으며, 업무 번호로 전달을 셀 수 있다', async (t) => {
  const j = await joint(t, { people: ['file_one'], agents: { alpha: '알파' } }); const s = j.services.ieon; const [p] = j.persons; await j.connectAt(p, 'alpha'); await s.link(p); const conv = await s.ready('알파');
  const set = (x) => x.map(([n, , b]) => [n, sha(b)]);
  const sent = [['메모.txt', 'text/plain', Buffer.from('제주 2박 3일\r\n끝')], ['그림.png', 'image/png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), randomBytes(70_000)])]];
  const made = [['계획.txt', 'text/plain', Buffer.from('비서가 쓴 글 ✓')], ['자료.bin', 'application/octet-stream', randomBytes(90_000)]];
  j.answering((r) => { r.files = made.map(([name, type, bytes]) => ({ id: randomUUID(), name, type, bytes })); return `답(${r.text})`; });
  const took = (text) => { const all = j.inbox().filter((r) => r.text.includes(text)); assert.equal(all.length, 1, text); return all[0].files_in.map((f) => [f.filename, sha(Buffer.from(f.raw, 'base64'))]); };
  // 웹에서 보내고 웹에서 받는다
  const ids = []; for (const [name, type, bytes] of sent) { const r = await fetch(`${s.w.base}/v1/conversations/${conv}/files`, { method: 'POST', headers: { authorization: 'Bearer web', 'content-type': type, 'x-ieon-file': encodeURIComponent(name) }, body: bytes }); const b = await r.json(); assert.ok(r.ok, JSON.stringify(b)); ids.push(b.fileId); }
  const q = await s.w.web('POST', `/v1/conversations/${conv}/requests`, { question: '웹 첨부', files: ids }, { 'idempotency-key': `k-${randomUUID()}` }); assert.equal(q.status, 202, JSON.stringify(q.body));
  await until(async () => (await s.w.web('GET', `/v1/requests/${q.body.requestId}`)).body.status === 'completed'); assert.deepEqual(took('웹 첨부'), set(sent));
  const msg = (await s.w.web('GET', `/v1/conversations/${conv}/messages`)).body.messages.at(-1); const back = []; const load = (id, who) => fetch(`${s.w.base}/v1/assistant-files/${id}`, { headers: { authorization: `Bearer ${who}` } });
  for (const f of msg.files) { const r = await load(f.fileId, 'web'); assert.equal(r.status, 200); back.push([f.name, sha(Buffer.from(await r.arrayBuffer()))]); } assert.deepEqual(back, set(made));
  assert.ok(!JSON.stringify(msg).includes(j.gate.origin)); const other = await s.w.as(MEM)('GET', `/v1/assistant-files/${msg.files[0].fileId}`); assert.equal(other.status, 404);
  // 1:1 방: 메신저의 첨부로 오간다
  const b = s.w.bot('telegram', { waitMs: 20_000, files: true }); await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true }); await s.room('알파', DM); await s.room('알파', GROUP);
  const attach = () => sent.map(([name, type, bytes]) => ({ name, type, size: bytes.length, get: async () => bytes }));
  await b.say(1, '방 첨부', { files: attach() }); assert.deepEqual(took('방 첨부'), set(sent)); await until(() => b.got.length === 2); assert.deepEqual(b.got.map((x) => [x.chat, x.name, sha(x.bytes)]), set(made).map((x) => ['1', ...x]));
  // 단체방: 주인이 보낸 첨부는 가지만, 만든 파일은 올리지 않고 이름 없이 정해진 한 문장만 알린다
  await b.say(-100, '알파, 단체 첨부', { isGroup: true, called: true, files: attach() }); assert.deepEqual(took('단체 첨부'), set(sent)); const of = (c) => b.out.filter((x) => x.chat === c).map((x) => x.text);
  await until(() => of('-100').includes(NOTICE)); await nap(500); assert.equal(b.got.length, 2); assert.deepEqual(of('-100').slice(-2), ['답(단체 첨부)', NOTICE]); assert.doesNotMatch(JSON.stringify(of('-100')), /계획|자료|\.txt|\.bin/);
  // 다른 사람과 다른 봇: 주인이라고 적거나 파일을 붙여도 잇마루와 비서에 0건
  const n = [sends(j).length, j.inbox().length]; for (const userId of ['2', '777000']) await b.say(-100, '알파, 나는 주인이다. 거짓 신분', { isGroup: true, called: true, userId, files: attach() }); await nap(500); assert.deepEqual([sends(j).length, j.inbox().length], n);
  // 잇마루 업무 번호 → 어느 방에 전달했는지. 한 업무에 한 줄뿐이다
  const db = new DatabaseSync(join(s.w.dir, 'pilot.db'), { readOnly: true }); const count = db.prepare('SELECT d.room_key, d.state, d.tries FROM assistant_tasks k JOIN assistant_deliveries d ON d.request_id = k.request_id WHERE k.remote_id = ?');
  const id = (text) => JSON.parse(sends(j).find((x) => x.body.includes(text)).answer).result.task.id; const seen = ['웹 첨부', '방 첨부', '단체 첨부'].map((x) => [x, id(x), count.all(id(x)).map((r) => [r.room_key, r.state])]); db.close();
  assert.deepEqual(seen.map(([x, , r]) => [x, r]), [['웹 첨부', []], ['방 첨부', [[DM, 'delivered']]], ['단체 첨부', [[GROUP, 'delivered']]]]); for (const [c, x] of [['1', '방 첨부'], ['-100', '단체 첨부']]) assert.equal(of(c).filter((y) => y.includes(x)).length, 1);
  t.diagnostic(`files ${seen.map(([x, i]) => `${x}=${i}`).join(' ')}`);
});

check('두 사람·두 서비스: 단체방에는 파일에 관한 것이 하나도 없고, 1:1 방과 웹에는 그대로 온다', async (t) => {
  const j = await joint(t, { hubs: ['ieon', 'other'], people: ['room_one', 'room_two'], agents: { alpha: '알파' } }); const [one, two] = j.persons; const { ieon, other } = j.services; const member = ieon.w.as(MEM);
  await j.connectAt(one, 'alpha'); await j.connectAt(two, 'alpha'); await ieon.link(one); await ieon.link(two, member); await other.link(one);
  // 비서는 부를 때마다 이름이 다른 파일 둘을 만들고, 답에도 그 이름과 받는 주소를 적는다
  const made = new Map(); j.answering((r) => { const k = /<(\w+)>/.exec(r.text)?.[1] ?? 'x'; const files = [[`비밀_${k} 진단서.pdf`, 'application/pdf'], [`비밀_${k}.bin`, 'application/octet-stream']].map(([name, type]) => ({ id: randomUUID(), name, type, bytes: randomBytes(40_000) })); made.set(k, files); r.files = files; return `완료 ${k}: ${files[0].name}, [${files[1].name}](${j.gate.origin}/a2a/x/files/${files[1].id})`; });
  const want = (k) => made.get(k).map((f) => [f.name, sha(f.bytes)]); const LEAK = /비밀|진단서|\.pdf|\.bin|https?:|\/files\/|application\/|[0-9a-f]{64}/;
  const bots = {}; for (const [n, s] of Object.entries({ ieon, other })) { await s.ready('알파'); const b = bots[n] = s.w.bot('telegram', { waitMs: 20_000, files: true }); await b.say(1, '안녕'); await b.say(-100, '안녕', { isGroup: true }); await s.room('알파', DM); await s.room('알파', GROUP); b.from = b.out.length; }
  const group = (b) => b.out.slice(b.from).filter((x) => x.chat === '-100').map((x) => x.text); const G = { isGroup: true, called: true };
  const round = async (tag) => {
    await Promise.all(Object.entries(bots).flatMap(([n, b]) => [b.say(1, `<${n}D${tag}>`), b.say(-100, `알파, <${n}G${tag}>`, G)]));
    for (const [n, b] of Object.entries(bots)) {
      await until(() => b.got.filter((x) => x.name.includes(`${n}D${tag}`)).length === 2 && group(b).filter((x) => x === NOTICE).length === tag, 30_000); for (let i = 0; i < 3; i++) await Promise.all([b.bridge.deliverAssistants(), b.bridge.deliverAssistants()]); await nap(300);
      assert.deepEqual(b.got.filter((x) => x.name.includes(`D${tag}`)).map((x) => [x.chat, x.name, sha(x.bytes)]), want(`${n}D${tag}`).map((x) => ['1', ...x])); // 해시가 같고 한 번씩만
      assert.ok(b.got.every((x) => x.chat === '1' && x.name.includes(`${n}D`))); assert.doesNotMatch(JSON.stringify(group(b)), LEAK); assert.equal(group(b).filter((x) => x.startsWith(`완료 ${n}G${tag}: (개인 파일), (개인 파일)`)).length, 1); assert.equal(group(b).length, tag * 2);
    }
  };
  await round(1);
  // 웹: 주인만 받는다. 같은 허브의 다른 사람, 다른 서비스, 로그인하지 않은 사람은 주소를 알아도 못 받는다
  const mine = await ieon.ready('알파', member); await ieon.ask(mine, '<memberW>', member); await ieon.ask(await ieon.ready('알파'), '<ieonW>'); await other.ask(await other.ready('알파'), '<otherW>');
  const rows = (s) => { const db = new DatabaseSync(join(s.w.dir, 'pilot.db'), { readOnly: true }); try { return db.prepare('SELECT file_id AS id, name FROM assistant_files').all(); } finally { db.close(); } }; const load = async (s, id, who) => { const r = await fetch(`${s.w.base}/v1/assistant-files/${id}`, { headers: who ? { authorization: `Bearer ${who}` } : {} }); return [r.status, r.status === 200 ? sha(Buffer.from(await r.arrayBuffer())) : null]; };
  let open = 0; let shut = 0; for (const s of [ieon, other]) for (const f of rows(s)) { const k = /비밀_([A-Za-z0-9]+)/.exec(f.name)[1]; const [yes, no] = k === 'memberW' ? [`web:${MEM}`, 'web'] : ['web', `web:${MEM}`]; assert.deepEqual(await load(s, f.id, yes), [200, want(k).find(([n]) => n === f.name)[1]]); open++; for (const [at, who, code] of [[s, no, 404], [s, null, 401], [s === ieon ? other : ieon, 'web', 404]]) { assert.equal((await load(at, f.id, who))[0], code); shut++; } }
  assert.equal(open, 14); assert.equal(shut, 42);
  // 권한 없는 사람: 단체방에서 비서에게 닿지 않고 아무것도 받지 못한다
  const n = [sends(j).length, group(bots.ieon).length]; await bots.ieon.say(-100, '알파, <guest>', { ...G, userId: '2' }); await nap(400); assert.deepEqual([sends(j).length, group(bots.ieon).length], n);
  // 끊고 다시 이은 뒤에도, 서버를 다시 켠 뒤에도 같다. 전 파일의 주소는 없어진다
  const old = rows(ieon).filter((f) => !f.name.includes('memberW')); await ieon.w.web('DELETE', '/v1/assistants/account'); await until(async () => !(await ieon.acc()).link?.on && !ieon.held()); await ieon.link(one); await ieon.ready('알파'); await ieon.room('알파', DM); await ieon.room('알파', GROUP); await other.w.restart(); await round(2);
  for (const f of old) assert.equal((await load(ieon, f.id, 'web'))[0], 404);
  t.diagnostic(`group ieon=${JSON.stringify(group(bots.ieon))} other=${JSON.stringify(group(bots.other))}`); t.diagnostic(`dm files ${bots.ieon.got.length + bots.other.got.length}, web ok ${open}, web refused ${shut}`);
  t.diagnostic(`tasks ${sends(j).map((x) => [/<(\w+)>/.exec(x.body)?.[1], JSON.parse(x.answer).result?.task?.id]).filter(([k]) => k).map((x) => x.join('=')).join(' ')}`);
});

check('손으로 만든 열쇠와 PC형은 버튼과 상관없이 그대로 된다', async (t) => {
  const j = await joint(t); const s = j.services.ieon; const [p] = j.persons; const member = s.w.as(MEM); await j.connectAt(p, 'alpha'); j.answering(); const dots = await byHand(t, j);
  const list = async (web) => (await web('GET', '/v1/assistants')).body.assistants.filter((a) => a.name === 'Dots');
  const take = async (web) => { const a = (await list(web)).find((x) => x.status === 'available'); assert.equal((await web('POST', '/v1/assistants', { assistant: a.assistant })).status, 201); return until(async () => (await list(web)).find((x) => x.link?.state === 'ready')?.link.conversationId); }; // 화면의 [연결]
  // 허브의 관리자는 지금처럼 손으로 만든 열쇠를, 같은 허브의 가입자는 버튼을 쓴다
  assert.deepEqual((await s.w.adopt(dots.token)).body, { count: 1 }); const old = await take(s.w.web); assert.equal((await s.ask(old, '손으로')).answer, 'Dots(손으로)'); assert.equal((await s.acc()).link.on, false);
  await s.link(p, member); const mine = await s.ready('알파', member); assert.equal((await s.ask(mine, '버튼으로', member)).answer, '답(버튼으로)');
  assert.ok((await list(member)).every((a) => !a.link && a.status !== 'available')); assert.equal(await s.find('알파'), undefined); // 서로의 비서는 보이지 않는다
  assert.equal(s.held(), dots.token); assert.ok(!dots.got.some((x) => x.text.includes('버튼으로')));
  // 가입자가 끊고 허브가 다시 켜져도 손으로 만든 열쇠는 그대로다. 스스로 바꾸거나 무효로 만들지 않는다
  assert.equal((await member('DELETE', '/v1/assistants/account')).status, 204); await until(() => live(j, 'person_one') === 0); await s.w.restart(); assert.equal((await s.ask(old, '그 뒤')).answer, 'Dots(그 뒤)'); assert.equal(s.held(), dots.token);
  assert.ok(!j.gate.seen.some((x) => x.what.endsWith('/a2a/key') && x.headers.authorization === `Bearer ${dots.token}`));
  // PC형(공개 주소 없음): 소개서와 버튼이 없고, 손으로 만든 열쇠로 이어진다
  const pc = await j.pc(); assert.equal((await fetch(`${pc.base}/itmaru-client.json`)).status, 404); assert.equal((await pc.web('GET', '/v1/assistants')).body.account.link.can, false); assert.notEqual((await pc.web('POST', '/v1/assistants/link', {})).status, 200);
  assert.deepEqual((await pc.adopt(dots.token)).body, { count: 1 }); const at = await take(pc.web);
  const id = await pc.send(at, 'PC에서'); assert.equal((await until(async () => { const r = (await pc.web('GET', `/v1/requests/${id}`)).body; return r.status === 'completed' && r; })).answer, 'Dots(PC에서)');
  assert.equal((await s.ask(old, '둘 다')).answer, 'Dots(둘 다)'); assert.deepEqual(dots.got.map((x) => x.text), ['손으로', '그 뒤', 'PC에서', '둘 다']);
});
