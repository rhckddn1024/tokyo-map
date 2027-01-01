import assert from 'node:assert/strict';
import test from 'node:test';
import '../app/hours.js';

const at = (hours, date, time) => { const [h, m] = time.split(':').map(Number); return globalThis.openAt(hours, date, h * 60 + m); };

test('영업시간 문구를 읽는다', () => {
  const cases = [
    ['11:30~22:00 / 화 휴무', '2027-01-12', '12:00', { open: false, closed: true }],
    ['11:30~22:00 / 화 휴무', '2027-01-13', '21:30', { open: true, till: '22:00', left: 30 }],
    ['11:00~다음 날 5:00. 1월 1·2일 휴무', '2027-01-10', '02:00', { open: true, till: '05:00', left: 180 }],
    ['11:00~다음 날 5:00. 1월 1·2일 휴무', '2027-01-02', '12:00', { open: false, closed: true }],
    ['평일 17:00~24:00 / 주말 15:00부터', '2027-01-09', '15:20', { open: true, till: '00:00', left: 520 }],
    ['11:30~14:30, 17:30~22:30, 월 휴무', '2027-01-12', '15:00', { open: false, next: '17:30' }],
    ['월~토 11:00~23:00, 일·공휴일 22:00까지', '2027-01-11', '22:10', { open: false, done: true }],
    ['11:00~20:30, 일 휴무. 1월 4일까지 휴무', '2027-01-04', '12:00', { open: false, closed: true }],
    ['24시간 영업', '2027-01-10', '03:00', { open: true, all: true }],
  ];
  for (const [hours, date, time, expected] of cases) assert.deepEqual(at(hours, date, time), expected, `${hours} ${date} ${time}`);
});

test('모르는 문구는 추측하지 않는다', () => {
  for (const hours of ['', '링크에서 확인', '11:00~21:00 / 휴무일 불규칙', '평일 11:30~15:30 / 토 점심만', '매일 11:00~23:15, 금·토는 새벽 4:00까지']) assert.equal(at(hours, '2027-01-12', '12:00'), null, hours);
});

test('모른다고 적은 요일만 모른다고 답하고 다른 요일은 읽는다', () => {
  const text = '월~목 11:00~15:00 / 금~일은 링크에서 확인';
  assert.equal(openAt(text, '2027-01-12', 720).open, true);
  assert.equal(openAt(text, '2027-01-16', 720), null);
  assert.equal(openAt('링크에서 확인', '2027-01-12', 720), null);
});

test('임시 휴업 중인 곳은 어느 날이든 닫혀 있다고 답한다', () => {
  assert.equal(openAt('임시 휴업 (2027년 1월 1일 구글 지도 기준)', '2027-01-20', 720).closed, true);
});
