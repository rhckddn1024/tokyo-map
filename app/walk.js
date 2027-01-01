/* 걸어가는 길찾기. 오픈스트리트맵 길(walk/칸.json)을 불러 기기 안에서 가장 빠른 길을 찾습니다. */
const [S, N, W, E] = [35.605, 35.735, 139.645, 139.83];
const NX = 14;
const NY = 10;
const PACE = 75; // 1분에 걷는 거리(m)
const MX = 0.9045; // 1e-5도를 m로: 경도, 위도
const MY = 1.1095;
const LIGHT = 12; // 큰길 교차로에서 기다리는 시간을 거리로 바꾼 값(m)

const toXY = ([lat, lng]) => [(lng - 139.67) * 1e5, (lat - 35.66) * 1e5];
const toLL = ([x, y]) => [35.66 + y / 1e5, 139.67 + x / 1e5];
const far = (a, b) => Math.hypot((a[0] - b[0]) * MX, (a[1] - b[1]) * MY);
export const inMap = ([lat, lng]) => lat > S && lat < N && lng > W && lng < E;

const tiles = new Map();
const getTile = (name, load) => {
  if (!tiles.has(name)) tiles.set(name, load(`walk/${name}.json`).catch(error => { tiles.delete(name); throw error; }));
  return tiles.get(name);
};
const cellX = lng => Math.min(NX - 1, Math.max(0, Math.floor((lng - W) / (E - W) * NX)));
const cellY = lat => Math.min(NY - 1, Math.max(0, Math.floor((lat - S) / (N - S) * NY)));
const fetchTile = async path => {
  const response = await fetch(path);
  if (!response.ok) throw new Error('길 자료를 받지 못했어요');
  return response.json();
};

function heap() {
  const list = [];
  const less = (a, b) => list[a][0] < list[b][0];
  const swap = (a, b) => { [list[a], list[b]] = [list[b], list[a]]; };
  return {
    get size() { return list.length; },
    push(item) { list.push(item); let i = list.length - 1; while (i && less(i, (i - 1) >> 1)) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1; } },
    pop() {
      const top = list[0];
      const last = list.pop();
      if (list.length) {
        list[0] = last;
        for (let i = 0; ;) {
          let low = i;
          for (const child of [2 * i + 1, 2 * i + 2]) if (child < list.length && less(child, low)) low = child;
          if (low === i) break;
          swap(i, low);
          i = low;
        }
      }
      return top;
    },
  };
}

// 두 곳을 잇는 길. 점 목록, 거리(m), 시간(분), 꺾는 곳 안내를 돌려줍니다. 길이 없으면 null입니다.
export async function walkRoute(from, to, load = fetchTile) {
  if (!inMap(from) || !inMap(to)) return null;
  const pad = 0.004;
  const names = [];
  for (let i = cellX(Math.min(from[1], to[1]) - pad); i <= cellX(Math.max(from[1], to[1]) + pad); i++) for (let j = cellY(Math.min(from[0], to[0]) - pad); j <= cellY(Math.max(from[0], to[0]) + pad); j++) names.push(`${i}-${j}`);
  const edges = [];
  const seen = new Set();
  for (const tile of await Promise.all(names.map(name => getTile(name, load)))) {
    for (const row of tile) {
      const points = [[row[1], row[2]]];
      for (let i = 3; i < row.length; i += 2) points.push([points.at(-1)[0] + row[i], points.at(-1)[1] + row[i + 1]]);
      const key = row.join();
      if (seen.has(key)) continue;
      seen.add(key);
      let length = 0;
      for (let i = 1; i < points.length; i++) length += far(points[i - 1], points[i]);
      edges.push({ kind: row[0], points, length });
    }
  }
  const [start, goal] = [toXY(from), toXY(to)];
  // 가장 가까운 길 위의 점을 찾아 거기서 시작하고 끝냅니다.
  const snap = spot => {
    let best = null;
    for (const edge of edges) {
      let along = 0;
      for (let i = 1; i < edge.points.length; i++) {
        const [a, b] = [edge.points[i - 1], edge.points[i]];
        const long = far(a, b);
        const t = long ? Math.max(0, Math.min(1, ((spot[0] - a[0]) * (b[0] - a[0]) * MX * MX + (spot[1] - a[1]) * (b[1] - a[1]) * MY * MY) / (long * long))) : 0;
        const at = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const gap = far(spot, at);
        if (!best || gap < best.gap) best = { gap, at, edge, i, along: along + long * t };
        along += long;
      }
    }
    return best;
  };
  const [a, b] = [snap(start), snap(goal)];
  if (!a || !b || a.gap > 300 || b.gap > 300) return null;
  const next = new Map();
  const cost = (edge, length) => length * (edge.kind === 1 ? 1.6 : 1);
  const join = (key, item) => { if (!next.has(key)) next.set(key, []); next.get(key).push(item); };
  const link = (edge, points, length, k1, k2) => {
    join(k1, { to: k2, edge, points, length });
    join(k2, { to: k1, edge, points: [...points].reverse(), length });
  };
  for (const edge of edges) link(edge, edge.points, edge.length, edge.points[0].join(), edge.points.at(-1).join());
  const attach = (hit, key) => {
    link(hit.edge, [hit.at, ...hit.edge.points.slice(0, hit.i).reverse()], hit.along, key, hit.edge.points[0].join());
    link(hit.edge, [hit.at, ...hit.edge.points.slice(hit.i)], hit.edge.length - hit.along, key, hit.edge.points.at(-1).join());
  };
  attach(a, 'start');
  attach(b, 'goal');
  if (a.edge === b.edge) {
    const [low, high] = a.along <= b.along ? [a, b] : [b, a];
    const middle = [low.at, ...a.edge.points.slice(low.i, high.i), high.at];
    link(a.edge, middle, high.along - low.along, low === a ? 'start' : 'goal', low === a ? 'goal' : 'start');
  }
  const best = new Map([['start', 0]]);
  const before = new Map();
  const queue = heap();
  const guess = key => (key === 'goal' ? 0 : far(key === 'start' ? a.at : key.split(',').map(Number), b.at));
  queue.push([guess('start'), 'start']);
  const done = new Set();
  while (queue.size) {
    const [, key] = queue.pop();
    if (key === 'goal') break;
    if (done.has(key)) continue;
    done.add(key);
    const wide = (next.get(key) ?? []).some(item => item.edge.kind === 2);
    for (const item of next.get(key) ?? []) {
      const total = best.get(key) + cost(item.edge, item.length) + (wide && item.edge.kind !== 2 && before.get(key)?.item.edge.kind !== 2 ? LIGHT : 0);
      if (total < (best.get(item.to) ?? Infinity)) {
        best.set(item.to, total);
        before.set(item.to, { from: key, item });
        queue.push([total + guess(item.to), item.to]);
      }
    }
  }
  if (!before.has('goal')) return null;
  const parts = [];
  for (let key = 'goal'; key !== 'start'; key = before.get(key).from) parts.unshift({ ...before.get(key).item, at: before.get(key).from });
  const line = [start];
  for (const part of parts) line.push(...part.points.slice(line.length > 1 ? 1 : 0));
  line.push(goal);
  const meters = a.gap + b.gap + parts.reduce((sum, part) => sum + part.length, 0);
  return { line: line.map(toLL), meters: Math.round(meters), min: Math.max(1, Math.round(best.get('goal') / PACE + (a.gap + b.gap) / PACE)), steps: turns(parts, next) };
}

const angle = (p, q) => Math.atan2((q[0] - p[0]) * MX, (q[1] - p[1]) * MY) * 180 / Math.PI;
const spin = value => ((value + 540) % 360) - 180;
// 갈림길 앞뒤 20m의 방향을 비교합니다. 짧게 꺾였다 돌아오는 길은 직진으로 봅니다.
function ahead(points, reach) {
  let left = reach;
  for (let i = 1; i < points.length; i++) {
    const long = far(points[i - 1], points[i]);
    if (long >= left) return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * left / long, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * left / long];
    left -= long;
  }
  return points.at(-1);
}
function turns(parts, next) {
  const steps = [{ turn: 'go', meters: 0, at: parts[0].points[0], stairs: false }];
  parts.forEach((part, i) => {
    if (i) {
      const back = parts.slice(0, i).flatMap(one => one.points).reverse();
      const front = parts.slice(i).flatMap(one => one.points);
      const at = part.points[0];
      const change = spin(angle(at, ahead(front, 20)) - angle(ahead(back, 20), at));
      const last = steps.at(-1);
      if (Math.abs(change) > 40 && (next.get(part.at)?.length ?? 0) > 2 && last.meters > 12) steps.push({ turn: change > 0 ? 'right' : 'left', meters: 0, at, stairs: false });
    }
    steps.at(-1).meters += part.length;
    if (part.edge.kind === 1) steps.at(-1).stairs = true;
  });
  return steps.map(step => ({ ...step, meters: Math.round(step.meters), at: toLL(step.at) }));
}
