import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = async name => JSON.parse(await readFile(new URL(`../app/${name}.json`, import.meta.url)));

test('시계에 보내는 장소 목록이 지도와 같다', async () => {
  const rows = (await readFile(new URL('../server/spots.txt', import.meta.url), 'utf8')).trimEnd().split('\n').map(line => line.split('\t'));
  const spots = new Map(rows.map(([id, ...rest]) => [id, rest]));
  assert.equal(spots.size, rows.length);
  assert.ok(rows.every(row => row.length === 5));
  for (const place of [...await read('places'), ...(await read('tubes')).places]) assert.deepEqual(spots.get(place.id), [place.c, ...place.g.map(String), place.k], `${place.k}: python3 data/spots.py를 실행하세요`);
  for (const [id, , , , lat, lng] of await read('daily')) assert.deepEqual(spots.get(id)?.slice(1, 3).map(Number), [lat, lng], id);
});
