import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import '../app/hours.js';
import '../app/hot.js';

const { hot } = globalThis;
const places = JSON.parse(readFileSync(new URL('../app/places.json', import.meta.url)));
const shut = (place, date) => globalThis.openAt(place.h, date, 720)?.closed === true;
const day = number => new Date(Date.UTC(2027, 0, number)).toISOString().slice(0, 10);

test('행사 기간을 그날 기준으로 알려 준다', () => {
  const ev = { d: [['2027-01-14', '2027-01-18'], ['2027-01-30', '2027-02-03']] };
  const cases = [['2027-01-10', '1월 14일 시작'], ['2027-01-14', '오늘 시작'], ['2027-01-15', '1월 18일까지'], ['2027-01-17', '내일까지'], ['2027-01-18', '오늘까지'], ['2027-01-20', '1월 30일 시작'], ['2027-02-04', '끝난 행사']];
  for (const [date, text] of cases) assert.equal(hot.label(ev, date), text, date);
  assert.equal(hot.label({ d: [['2027-01-31', '2027-01-31']] }, '2027-01-31'), '오늘만');
  assert.equal(hot.dates(ev), '1월 14일~18일, 1월 30일~2월 3일');
});

test('여행 기간에는 날마다 네 곳 이상 나오고, 쉬는 날인 행사는 빠진다', () => {
  let before = '';
  let same = 0;
  for (let i = 7; i <= 35; i++) {
    const list = hot.pick(places, day(i), shut);
    assert.ok(list.length >= 4, `${day(i)} ${list.length}곳`);
    for (const place of list) assert.ok(!shut(place, day(i)) && hot.on(place, day(i)), `${day(i)} ${place.k}`);
    const now = list.slice(0, 4).map(place => place.id).join();
    if (now === before) same++;
    before = now;
  }
  assert.ok(same <= 8, `앞 네 곳이 어제와 같은 날 ${same}일`);
});

test('적어 둔 운영 시간과 행사 기간이 서로 맞는다', () => {
  for (const place of places.filter(one => one.ev && !one.ev.keep)) for (const [from, to] of place.ev.d) {
    if (globalThis.openAt(place.h, from, 720) === null) continue;
    for (const date of [from, to].filter(one => one >= '2027-01-07' && one <= '2027-02-06')) assert.ok(!shut(place, date), `${place.k} ${date} ${place.h}`);
  }
});
