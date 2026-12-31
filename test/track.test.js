import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../app/stay.js';

// 분 단위로 적은 위치를 차례로 넣고, 보낼 기록만 모읍니다. m은 기준점에서 떨어진 거리(미터)입니다.
const walk = points => {
  let state = null;
  let count = 0;
  const sent = new Map();
  for (const [min, m, acc = 20] of points) {
    const result = step(state, { t: min * 6e4 + 1e12, lat: 35.68 + m / 111_195, lng: 139.7, acc }, () => `v${++count}`);
    state = result.state;
    if (result.visit) sent.set(result.visit.id, [(result.visit.start - 1e12) / 6e4, (result.visit.end - 1e12) / 6e4]);
  }
  return [...sent.values()];
};
const stay = (from, to, m) => Array.from({ length: (to - from) / 2 + 1 }, (_, i) => [from + i * 2, m + (i % 3) * 15]);

test('20분 넘게 머문 곳만 기록한다', () => {
  assert.deepEqual(walk(stay(0, 18, 0)), []);
  assert.deepEqual(walk(stay(0, 20, 0)), [[0, 20]]);
});
test('걸어서 지나가면 기록하지 않는다', () => {
  assert.deepEqual(walk(Array.from({ length: 40 }, (_, i) => [i, i * 80])), []);
});
test('두 곳에 머물면 따로 기록하고, 떠난 시각까지 늘린다', () => {
  const result = walk([...stay(0, 46, 0), ...stay(60, 90, 900)]);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], [0, 46]);
  assert.equal(result[1][0] >= 60 && result[1][0] <= 62, true);
});
test('위치가 한 번 튀거나 부정확해도 이어서 기록한다', () => {
  assert.deepEqual(walk([...stay(0, 10, 0), [11, 700], [12, 3000, 900], ...stay(14, 40, 0)]).length, 1);
});
test('위치가 오래 끊기면 새로 시작한다', () => {
  assert.deepEqual(walk([[0, 0], [2, 0], [400, 0], [402, 0]]), []);
});
