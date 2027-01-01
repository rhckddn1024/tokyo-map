/* 하루 일정을 이동 거리가 짧은 순서로 다시 짜는 계산. 화면은 plan.js가 그립니다. */
const RAD = Math.PI / 180;
// 직선거리에 1.3을 곱합니다. 걸어서 25분이 넘으면 지하철을 타는 것으로 보고, 타고 내리는 데 12분을 더합니다.
export function travel(a, b) {
  if (!a || !b) return 0;
  const x = (b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD);
  const y = (b[0] - a[0]) * RAD;
  const far = Math.hypot(x, y) * 6371000 * 1.3;
  const walk = far / 75;
  return walk <= 25 ? walk : 12 + (far / 1000) * 2.4;
}
const ten = value => Math.ceil(value / 10) * 10;

// stops: { at: [위도, 경도] 또는 null, start: 분, min, fixed, meal, shut: 분 => 그 시각에 닫혀 있는지 }
// 시간을 고정한 일정은 그대로 두고 나머지만 옮깁니다. 식사는 원래 시각에서 90분 넘게 밀리지 않는 쪽을 고릅니다.
export function walkThrough(stops, home, trip = travel) {
  const first = Math.min(...stops.map(stop => stop.start));
  let [time, here, moving, cost] = [first, home, 0, 0];
  const plan = stops.map((stop, i) => {
    const go = trip(here, stop.at);
    moving += go;
    const arrive = i ? time + go : time;
    const start = stop.fixed ? stop.start : ten(Math.max(arrive, first));
    if (stop.fixed) cost += Math.max(0, arrive - stop.start) * 20 + Math.max(0, stop.start - arrive) * 0.1;
    if (stop.shut?.(start)) cost += 400;
    if (stop.meal) cost += Math.max(0, Math.abs(start - stop.start) - 90) * 2;
    if (start + stop.min > 23 * 60) cost += 300;
    time = start + stop.min;
    here = stop.at ?? here;
    return { stop, start };
  });
  moving += trip(here, home);
  return { plan, moving, cost: cost + moving };
}

export function bestOrder(stops, home, trip = travel) {
  let best = walkThrough(stops, home, trip);
  const pick = (left, line) => {
    if (!left.length) {
      const next = walkThrough(line, home, trip);
      if (next.cost < best.cost - 0.5) best = next;
      return;
    }
    left.forEach((stop, i) => {
      // 고정한 일정끼리는 시간 순서를 지킵니다.
      if (stop.fixed && left.some(other => other.fixed && other.start < stop.start)) return;
      pick(left.filter((_, at) => at !== i), [...line, stop]);
    });
  };
  pick(stops, []);
  return best;
}
