import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

Object.defineProperty(globalThis, 'navigator', { value: { userAgent: '' }, configurable: true });
globalThis.document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null };
const { AFTER, BEFORE, TIMES, whenLines } = await import('../app/booking.js');
const at = name => new URL(`../app/${name}`, import.meta.url);
const read = name => JSON.parse(readFileSync(at(name), 'utf8'));
const voices = read('voice.json');

test('전화 예약 문장은 여성과 남성 소리가 모두 있다', () => {
  const lines = [...BEFORE, ...AFTER].map(line => line[1]);
  for (let day = Date.UTC(2027, 0, 7); day <= Date.UTC(2027, 1, 4); day += 864e5) lines.push(whenLines(new Date(day).toISOString().slice(0, 10), '11:00', 5)[0][0]);
  for (const time of TIMES) lines.push(whenLines('2027-01-07', time, 5)[1][0]);
  for (let many = 1; many <= 10; many++) lines.push(whenLines('2027-01-07', '11:00', many)[2][0]);
  for (const line of lines) for (const who of 'wm') assert.ok(voices[line] && existsSync(at(`voice/${who}${voices[line]}.mp3`)), `${who} ${line}`);
  assert.deepEqual(whenLines('2027-01-14', '19:30', 4).map(line => line[1]), ['이치가쓰 주욧카노', '고고 시치지한니', '요닌데스']);
});

test('예약 주소는 https나 http이고 전화번호는 일본 번호다', () => {
  for (const place of [...read('places.json'), ...read('tubes.json').places]) {
    if (place.bk) assert.ok(place.bk[0] ? /^https?:\/\//.test(place.bk[0]) : ['no', 'call'].includes(place.bk[2]), place.k);
    if (place.tel) assert.match(place.tel, /^0\d{1,3}-\d{3,4}-\d{4}$/, place.k);
  }
});
