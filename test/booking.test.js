import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const at = name => new URL(`../app/${name}`, import.meta.url);
const read = name => JSON.parse(readFileSync(at(name), 'utf8'));
const voices = read('voice.json');

test('여행 일본어 문장은 여성과 남성 소리가 모두 있다', () => {
  const page = readFileSync(at('index.html'), 'utf8');
  const lines = [...page.slice(page.indexOf('const TALK={'), page.indexOf('const speak=')).matchAll(/\['[^']+','([^']+)','[가-힣 ]+'\]/g)].map(line => line[1]);
  assert.ok(lines.length >= 30);
  for (const line of lines) for (const who of 'wm') assert.ok(existsSync(at(`voice/${who}${voices[line]}.mp3`)), `${who} ${line}`);
});

test('예약 주소는 https나 http이고 전화번호는 일본 번호다', () => {
  for (const place of [...read('places.json'), ...read('tubes.json').places]) {
    if (place.bk) assert.ok(place.bk[0] ? /^https?:\/\//.test(place.bk[0]) : ['no', 'call'].includes(place.bk[2]), place.k);
    if (place.tel) assert.match(place.tel, /^0\d{1,3}-\d{3,4}-\d{4}$/, place.k);
  }
});
