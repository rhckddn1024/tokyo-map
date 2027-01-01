import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = name => JSON.parse(readFileSync(new URL(`../app/${name}.json`, import.meta.url), 'utf8'));
const [places, courses, tubes] = ['places', 'courses', 'tubes'].map(read);

test('유튜버 영상에 나온 곳은 모두 지도에서 열리고 번호가 겹치지 않는다', () => {
  const ids = [...places, ...tubes.places, ...read('daily').map(([id]) => ({ id }))].map(place => place.id);
  assert.equal(new Set(ids).size, ids.length);
  const known = new Set(ids);
  for (const course of courses) for (const stop of course.stops) {
    assert.ok(known.has(stop.id), `${course.title}: ${stop.name ?? stop.id}`);
    assert.ok(tubes.said[stop.id].some(([who, , url]) => who === course.who && url === course.url));
  }
  for (const place of tubes.places) assert.ok(place.w && place.tg.length && /^p\d{3,6}$/.test(place.id), place.k);
});
