// F52: 웹 화면의 비서 부분 — 문구와 조건(화면 코드 모양). 실제 모양은 브라우저로 따로 본다. 모델 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { koView } from './web-page.mjs';
import { loadDict } from '../../src/i18n/index.mjs';

const KO = loadDict('ko'); const APP = koView('app.html'); const SET = koView('settings.html');
const has = (page, ...parts) => { for (const p of parts) assert.ok(page.includes(p), p); };

test('설정: 관리자는 내 계정을 고르고, 열쇠 칸은 관리자의 잇마루 연결 안에만 있다', () => {
  has(SET, "asDo('/owner', { method: 'PUT', body: { platform: o.platform, senderId: s.value } }", '비서를 부를 내 계정', "$('asOwners').hidden = !owners.length");
  const fold = SET.slice(SET.indexOf('id="asSrvFold"')); assert.ok(fold.slice(0, fold.indexOf('</details>')).includes('id="asKeyForm"'));
  has(SET, "$('asKeyForm').hidden = !asData.keyEntry || (!needKey && !asKeyOpen)", "$('asKeyShow').hidden = !asData.keyEntry ||", "asData.keyEntry ? 'assistants.ui.callkey_need' : 'assistants.ui.ask_admin'"); assert.equal(KO['assistants.ui.ask_admin'], '관리자에게 연결 준비를 요청하세요.');
});

test('설정: 방마다 더 허용할 사람은 확인된 비서의 따로 쓰는 단체방에만 보인다', () => {
  has(SET, "asDo('/' + l.linkId + '/guests', { method: 'PUT', body: { roomKey: g.roomKey, senderId: id, on: c.checked } }", "f.id === 'others' && f.state === 'confirmed'", "l.groupContext === 'shared' ||", '이 방에서 함께 쓸 사람');
});

test('설정: 확인 의뢰가 몇 번 나가는지와 승인 대기를 보인다', () => {
  has(SET, "'확인을 위해 의뢰가 ' + a.checkRequests + '번 나갑니다'", "l.waiting === 'approval'", "errOf('assistant_waiting_approval')");
});

test('대화: 승인 대기·이유·예상 시간·기다리기 그만두기', () => {
  has(APP, "'/v1/requests/' + requestId + '/stop-waiting'", "confirm('기다리기를 그만둘까요?", "r.waiting === 'approval'", "r.status === 'abandoned'", "body.expectedWaitSeconds", "'비서가 알린 이유: ' + ", "r.body?.error === 'stop_waiting_offered'", 'k.canStopWaiting');
});

test('작업: 새 상태와 이유, 그만두기 단추', () => { has(APP, "abandoned: '기다리지 않음'", 'tk.canStopWaiting', 'x.reason', "tk.waiting === 'approval'"); });
