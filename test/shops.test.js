import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from '../app/shops.js';

const small = build({ kinds: [['food', '라멘'], ['cafe', '카페']], kind: [0, 1, 0], lat: [3569000, 100, 100], lng: [13970000, 0, 0], hours: { 1: '매일 09:00~18:00' }, names: '이치란 시부야점\t一蘭 渋谷店\n라멘 카페\n멘야' });

test('가게를 한국어, 일본어, 종류로 찾고 가까운 순서로 준다', () => {
  const at = [35.69, 139.7];
  const names = (words, more) => small.search(words, { at, ...more }).list.map(place => place.k);
  assert.deepEqual(names(['이치란']), ['이치란 시부야점']);
  assert.deepEqual(names(['一蘭', '시부야']), ['이치란 시부야점']);
  assert.deepEqual(names(['라멘']), ['이치란 시부야점', '라멘 카페', '멘야']);
  assert.deepEqual(names(['라멘'], { ok: c => c === 'cafe' }), ['라멘 카페']);
  assert.deepEqual(names(['라멘'], { box: [35.6915, 139, 36, 140] }), ['멘야', '이치란 시부야점', '라멘 카페']);
  assert.deepEqual(names(['없음']), []);
  assert.equal(small.search(['카페'], { at }).list[0].h, '매일 09:00~18:00');
});

test('가게 자료의 줄 수가 모두 같고 지도 범위 안에 있다', async () => {
  const data = JSON.parse(await readFile(new URL('../app/shops.json', import.meta.url), 'utf8'));
  const count = data.names.split('\n').length;
  assert.ok(count > 200_000);
  for (const key of ['kind', 'lat', 'lng']) assert.equal(data[key].length, count);
  const { list, total } = build(data).search(['이치란'], { at: [35.69, 139.7] });
  assert.ok(total >= 10);
  for (const place of list) assert.ok(place.g[0] > 35.55 && place.g[0] < 35.8 && place.g[1] > 139.6 && place.g[1] < 139.94);
});
