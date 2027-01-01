import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SLOTS, makeCourse, walkMinutes } from '../app/course.js';
await import('../app/hours.js');

const places = JSON.parse(readFileSync(new URL('../app/places.json', import.meta.url), 'utf8'));
const from = [35.7135, 139.7965];
const near = places.filter(place => walkMinutes(from, place.g) < 16);
const open = (place, start, min) => {
  const now = globalThis.openAt(place.h, '2027-01-12', start);
  return now ? now.all || (now.open && now.left >= min) : null;
};

test('끼니와 볼거리를 시간 순서로 잇고, 닫힌 곳은 넣지 않는다', () => {
  const plan = makeCourse({ places: near, from, slots: SLOTS, open });
  assert.ok(plan.length >= 5);
  assert.equal(new Set(plan.map(one => one.place.id)).size, plan.length);
  plan.forEach((one, i) => {
    assert.notEqual(open(one.place, one.start, one.slot.min), false);
    if (i) assert.ok(one.start >= plan[i - 1].start + plan[i - 1].slot.min);
  });
  assert.equal(plan.filter(one => one.place.c === 'food').length, 2);
});

test('넘긴 곳은 다시 나오지 않고 찜한 곳을 먼저 고른다', () => {
  const [first] = makeCourse({ places: near, from, slots: SLOTS, open });
  const next = makeCourse({ places: near, from, slots: SLOTS, open, skip: new Map([[first.slot.name, new Set([first.place.id])]]) });
  assert.notEqual(next[0].place.id, first.place.id);
  const cafe = near.filter(place => place.c === 'cafe' && open(place, 900, 60)).sort((a, b) => a.gs - b.gs)[0];
  assert.ok(makeCourse({ places: near, from, slots: SLOTS, open, liked: new Set([cafe.id]) }).some(one => one.place.id === cafe.id));
});
