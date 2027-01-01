import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// cost.js는 화면 모듈을 불러오므로 계산하는 부분만 꺼내서 시험합니다.
const source = readFileSync(new URL('../app/cost.js', import.meta.url), 'utf8');
const pure = source.slice(source.indexOf('export function balance'), source.indexOf('const mine ='));
const { balance, transfers } = await import(`data:text/javascript,${encodeURIComponent(pure)}`);

test('나누어떨어지지 않아도 합계는 0이다', () => {
  const net = balance([{ yen: 1000, by: 'a', for: ['a', 'b', 'c'] }, { yen: 701, by: 'b', for: ['c', 'a'] }]);
  assert.equal([...net.values()].reduce((sum, value) => sum + value, 0), 0);
  assert.deepEqual([...net].sort(), [['a', 1000 - 334 - 351], ['b', 701 - 333], ['c', -333 - 350]]);
});

test('보낼 돈대로 보내면 모두 0이 된다', () => {
  const list = [{ yen: 12345, by: 'a', for: ['a', 'b', 'c', 'd', 'e'] }, { yen: 9000, by: 'b', for: ['c', 'd'] }, { yen: 501, by: 'e', for: ['e'] }];
  const moves = transfers(balance(list));
  assert.ok(moves.length <= 4);
  const after = balance([...list, ...moves.map(({ from, to, yen }) => ({ yen, by: from, for: [to] }))]);
  assert.ok([...after.values()].every(value => value === 0));
});
