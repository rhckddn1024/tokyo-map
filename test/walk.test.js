import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { walkRoute } from '../app/walk.js';
const load = async path => JSON.parse(await readFile(new URL(`../app/${path}`, import.meta.url)));
const straight = (a, b) => Math.hypot((a[0] - b[0]) * 110950, (a[1] - b[1]) * 90450);

test('길을 따라 이어지고 직선거리보다 터무니없이 길지 않다', async () => {
  const pairs = [[[35.6896, 139.7006], [35.6852, 139.7100]], [[35.6585, 139.7013], [35.6644, 139.6987]], [[35.7148, 139.7967], [35.7101, 139.8107]], [[35.6717, 139.7650], [35.6654, 139.7707]], [[35.7141, 139.7774], [35.6984, 139.7731]]];
  for (const [a, b] of pairs) {
    const way = await walkRoute(a, b, load);
    assert.ok(way, String(a));
    const gap = straight(a, b);
    assert.ok(way.meters >= gap * 0.98 && way.meters < gap * 1.9, `${way.meters} / ${Math.round(gap)}`);
    assert.ok(way.steps.length < 40);
    for (let i = 1; i < way.line.length; i++) assert.ok(straight(way.line[i - 1], way.line[i]) < 600);
  }
});

test('지도 밖이면 길을 찾지 않는다', async () => assert.equal(await walkRoute([37.5, 127], [35.66, 139.7], load), null));
