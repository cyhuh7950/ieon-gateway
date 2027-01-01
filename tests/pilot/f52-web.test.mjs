// F52: 웹 화면의 비서 부분 — 문구와 조건(화면 코드 모양). 실제 모양은 브라우저로 따로 본다. 모델 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { koView } from './web-page.mjs';
import { loadDict } from '../../src/i18n/index.mjs';

const KO = loadDict('ko'); const APP = koView('app.html'); const SET = koView('settings.html');
const has = (page, ...parts) => { for (const p of parts) assert.ok(page.includes(p), p); };

test('설정: 메신저마다 상대와 내 계정을 한 줄에서 바꾸고, 비서 탭에는 계정 번호가 없다. 열쇠 칸은 관리자의 잇마루 연결 안에만 있다', () => {
  has(SET, 'saveTalk(x, { assistant: w.value }, w)', 'saveTalk(x, { senderId: m.value }, m)', '이야기', '맞아요'); assert.ok(!SET.includes('asOwners'));
  const fold = SET.slice(SET.indexOf('id="asSrvFold"')); assert.ok(fold.slice(0, fold.indexOf('</details>')).includes('id="asKeyForm"'));
  has(SET, "$('asKeyForm').hidden = !asData.keyEntry || acc.link.on || (!needKey && !asKeyOpen)", "$('asKeyShow').hidden = !asData.keyEntry ||", "asData.keyEntry ? 'assistants.ui.callkey_need' : 'assistants.ui.ask_admin'"); assert.equal(KO['assistants.ui.ask_admin'], '관리자에게 연결 준비를 요청하세요.');
});

test('설정: 방마다 더 허용할 사람은 확인된 비서의 따로 쓰는 단체방에만 보인다', () => {
  has(SET, "asDo('/' + l.linkId + '/guests', { method: 'PUT', body: { roomKey: g.roomKey, senderId: id, on: c.checked } }", "f.id === 'others' && f.state === 'confirmed'", "l.groupContext === 'shared' ||", '이 방에서 함께 쓸 사람');
});

test('설정: 읽어 온 비서를 골라 둔 채 보이고 단추 하나로 모두 연결한다', () => {
  has(SET, "body: { assistants: pick, skip:", "asPick.get(a.assistant) ?? a.picked", '개 모두 연결');
});

test('대화: 승인 대기·이유·예상 시간·기다리기 그만두기', () => {
  has(APP, "'/v1/requests/' + requestId + '/stop-waiting'", "confirm('기다리기를 그만둘까요?", "r.waiting === 'approval'", "r.status === 'abandoned'", "body.expectedWaitSeconds", "'비서가 알린 이유: ' + ", "r.body?.error === 'stop_waiting_offered'", 'k.canStopWaiting');
});

test('작업: 새 상태와 이유, 그만두기 단추', () => { has(APP, "abandoned: '기다리지 않음'", 'tk.canStopWaiting', 'x.reason', "tk.waiting === 'approval'"); });

test('설정: 메신저 목록이 오기 전에는 연결하지 않았다고 말하지 않고, 목록이 오거나 바뀌면 바로 다시 그린다', () => {
  has(SET, 'if (asData.keyEntry && botsKnown) { const at = bots.filter(', 'botsKnown = true;', 'renderBots(); paintAssistants();');
  const from = SET.indexOf('function paintAssistants('); const fn = SET.slice(from, SET.indexOf('async function loadAssistants(', from));
  const section = { hidden: false, contains: () => false }; const drawn = [];
  const x = { asData: null, asKey: '', bots: [], botsKnown: false, document: { activeElement: null }, $: () => section }; x.renderAssistants = () => drawn.push([x.botsKnown, x.bots.length]);
  vm.createContext(x); vm.runInContext(fn, x); const paint = () => x.paintAssistants();
  paint(); assert.equal(drawn.length, 0); /* 비서 정보가 아직 없음 */
  x.asData = { assistants: [] }; paint(); paint(); assert.deepEqual(drawn, [[false, 0]]);
  x.botsKnown = true; paint(); assert.equal(drawn.length, 2); /* 메신저가 하나도 없는 것이 확인된 때 */
  x.bots = [{ platform: 'telegram', botId: 'dots', assistant: 'dots', status: { state: 'connected', at: 1 } }]; paint(); assert.deepEqual(drawn.at(-1), [true, 1]);
  x.bots[0].status.at = 2; paint(); assert.equal(drawn.length, 3); /* 시각만 바뀐 것은 다시 그리지 않는다 */
  x.bots[0].assistant = ''; paint(); assert.equal(drawn.length, 4);
});

test('설정: 텔레그램 봇은 단체방에 넣기 단추로 늘 관리자로 넣고, 비서가 아닌 봇은 부르지 않은 글에도 답한다고 알린다', () => {
  const from = SET.indexOf("if (x.platform === 'telegram' && ok && x.status.username) {"); assert.ok(from > 0);
  const code = SET.slice(from, SET.indexOf('li.append(g);', from));
  const draw = (platform, ok, assistant = '') => { const made = []; const box = { append() {} };
    vm.runInNewContext(code, { x: { platform, assistant, status: { username: '@my_bot' } }, ok, g: box, el: () => box, tip: (s) => made.push(s), outLink: (text, url) => made.push(url) }); return made; };
  const url = 'https://t.me/my_bot?startgroup&admin=manage_chat'; const tip = KO['settings.talk.group_tip'];
  assert.deepEqual(draw('telegram', true), [url, tip + ' ' + KO['settings.talk.group_all']]); assert.deepEqual(draw('telegram', true, 'dots'), [url, tip]);
  assert.deepEqual(draw('discord', true), []); assert.deepEqual(draw('telegram', false), []);
});
