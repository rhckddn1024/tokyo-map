import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
await import('../app/rail.js');

const data = JSON.parse(readFileSync(new URL('../app/rail.json', import.meta.url), 'utf8'));
const shinjuku = [35.6909, 139.7003];

test('자료가 없으면 길을 찾지 않는다', () => {
  assert.equal(globalThis.rail.route(shinjuku, [35.7148, 139.7967]), null);
  globalThis.rail.use(data);
});

test('갈아타지 않는 길과 갈아타는 길을 찾는다', () => {
  const { route } = globalThis.rail;
  const shibuya = route(shinjuku, [35.6595, 139.7005]);
  assert.equal(shibuya.rides.length, 1);
  assert.equal(shibuya.rides[0].to.ja, '渋谷');
  assert.ok(shibuya.min >= 10 && shibuya.min <= 25);
  const asakusa = route(shinjuku, [35.7148, 139.7967]);
  assert.equal(asakusa.rides.at(-1).to.ja, '浅草');
  asakusa.rides.slice(1).forEach((ride, i) => assert.notEqual(ride.name, asakusa.rides[i].name));
  assert.equal(route(shinjuku, [35.6905, 139.7045]), null);
});

test('모든 역이 이어져 있다', () => {
  for (const [name, lat, lng] of data.stations) assert.ok(globalThis.rail.route([35.6579, 139.7745], [lat, lng]) || Math.hypot(lat - 35.6579, lng - 139.7745) < 0.02, name);
});
