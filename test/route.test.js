import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestOrder, travel, walkThrough } from '../app/route.js';

const home = [35.6848, 139.6976];
const at = { asakusa: [35.7148, 139.7967], ueno: [35.7148, 139.7734], shibuya: [35.6595, 139.7005], harajuku: [35.6702, 139.7027] };
const stop = (name, start, rest = {}) => ({ name, at: at[name], start, min: 60, ...rest });
const names = result => result.plan.map(({ stop }) => stop.name);

test('왔다 갔다 하는 일정을 가까운 곳끼리 묶는다', () => {
  const day = [stop('asakusa', 600), stop('shibuya', 720), stop('ueno', 840), stop('harajuku', 960)];
  const best = bestOrder(day, home);
  assert.ok(best.moving < walkThrough(day, home).moving - 30);
  assert.equal(Math.abs(names(best).indexOf('asakusa') - names(best).indexOf('ueno')), 1);
  assert.equal(Math.abs(names(best).indexOf('shibuya') - names(best).indexOf('harajuku')), 1);
  best.plan.slice(1).forEach(({ start, stop: now }, i) => assert.ok(start >= best.plan[i].start + 60 + travel(best.plan[i].stop.at, now.at)));
});

test('고정한 일정은 시간을 바꾸지 않고, 닫힌 시각에는 넣지 않는다', () => {
  const day = [stop('asakusa', 600), stop('shibuya', 720, { shut: time => time < 840 }), stop('ueno', 900, { fixed: true })];
  const best = bestOrder(day, home);
  assert.equal(best.plan.find(({ stop }) => stop.name === 'ueno').start, 900);
  assert.ok(best.plan.find(({ stop }) => stop.name === 'shibuya').start >= 840);
});

test('장소가 없는 일정이 있어도 계산한다', () => {
  const best = bestOrder([stop('ueno', 600), { name: '쉬기', at: null, start: 700, min: 30, fixed: true }, stop('asakusa', 800)], home);
  assert.ok(Number.isFinite(best.moving));
});
