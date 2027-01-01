/* 전철 길찾기. rail.json의 노선과 정차역으로 가장 빨리 가는 길을 기기 안에서 찾습니다. 시간표가 없어서 시간은 거리로 어림잡습니다. */
(() => {
  const WALK = 75; // 1분에 걷는 거리(m). 직선거리에 1.3을 곱해서 씁니다.
  const BOARD = 4; // 역에 들어가서 타기까지
  const CHANGE = 6; // 같은 역에서 갈아타기까지
  const meters = (a, b) => {
    const r = Math.PI / 180;
    const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r);
    const y = (b[0] - a[0]) * r;
    return Math.hypot(x, y) * 6371000;
  };
  const onFoot = (a, b) => (meters(a, b) * 1.3) / WALK;
  const ride = (a, b) => 0.8 + (meters(a, b) / 1000) * 1.35;

  let net = null;
  const memo = new Map();

  function build({ stations, lines, walks }) {
    const at = stations.map(([, lat, lng]) => [lat, lng]);
    const nodes = []; // 역과 노선의 짝
    const ofStation = stations.map(() => []);
    const next = [];
    const add = (station, line) => {
      let id = ofStation[station].find(node => nodes[node].line === line);
      if (id === undefined) { id = nodes.push({ station, line }) - 1; ofStation[station].push(id); next.push([]); }
      return id;
    };
    lines.forEach(([, , , parts], line) => parts.forEach(part => part.slice(1).forEach((to, i) => {
      const [a, b] = [add(part[i], line), add(to, line)];
      const cost = ride(at[part[i]], at[to]);
      next[a].push([b, cost]);
      next[b].push([a, cost]);
    })));
    const near = stations.map(() => []);
    for (const [a, b, far] of walks) { near[a].push([b, far / WALK]); near[b].push([a, far / WALK]); }
    nodes.forEach(({ station }, id) => {
      for (const other of ofStation[station]) if (other !== id) next[id].push([other, CHANGE]);
      for (const [to, min] of near[station]) for (const other of ofStation[to]) next[id].push([other, CHANGE + min]);
    });
    return { stations, lines, at, nodes, ofStation, next };
  }

  // 출발지에서 걸어갈 수 있는 역 모두에서 한 번에 시작해, 모든 역까지의 시간을 구합니다.
  function spread(from) {
    const key = from.map(value => value.toFixed(4)).join();
    if (memo.has(key)) return memo.get(key);
    const best = net.nodes.map(() => Infinity);
    const before = net.nodes.map(() => -1);
    const open = [];
    const reach = net.at.map((at, i) => [onFoot(from, at), i]).sort((a, b) => a[0] - b[0]).filter(([min], i) => i < 3 || min <= 20).slice(0, 12);
    for (const [min, station] of reach) for (const node of net.ofStation[station]) { best[node] = min + BOARD; open.push(node); }
    const done = new Set();
    while (open.length) {
      let pick = 0;
      for (let i = 1; i < open.length; i++) if (best[open[i]] < best[open[pick]]) pick = i;
      const [node] = open.splice(pick, 1);
      if (done.has(node)) continue;
      done.add(node);
      for (const [to, cost] of net.next[node]) if (best[node] + cost < best[to] - 1e-6) { best[to] = best[node] + cost; before[to] = node; open.push(to); }
    }
    const result = { best, before };
    if (memo.size > 60) memo.delete(memo.keys().next().value);
    memo.set(key, result);
    return result;
  }

  // 걷는 편이 더 빠르면 null을 돌려줍니다.
  function route(from, to) {
    if (!net) return null;
    const foot = onFoot(from, to);
    const { best, before } = spread(from);
    let [total, last] = [Infinity, -1];
    net.nodes.forEach(({ station }, node) => {
      const all = best[node] + 1 + onFoot(net.at[station], to);
      if (all < total) [total, last] = [all, node];
    });
    if (last < 0 || foot <= Math.max(total, 15)) return null;
    const path = [];
    for (let node = last; node >= 0; node = before[node]) path.unshift(node);
    const legs = [];
    for (const node of path) {
      const { station, line } = net.nodes[node];
      const leg = legs.at(-1);
      if (leg?.line === line && leg.last !== station) { leg.stops += 1; leg.last = station; leg.path.push(net.at[station]); } else legs.push({ line, first: station, last: station, stops: 0, path: [net.at[station]] });
    }
    const rides = legs.filter(leg => leg.stops);
    if (!rides.length) return null;
    const info = i => ({ name: net.stations[i][0], ja: net.stations[i][3], at: net.at[i] });
    return {
      min: Math.round(total), toStation: Math.max(1, Math.round(onFoot(from, net.at[rides[0].first]))), fromStation: Math.max(1, Math.round(onFoot(net.at[rides.at(-1).last], to))),
      rides: rides.map(leg => ({ name: net.lines[leg.line][0], code: net.lines[leg.line][1], color: net.lines[leg.line][2], from: info(leg.first), to: info(leg.last), stops: leg.stops, path: leg.path })),
    };
  }

  globalThis.rail = { route, ready: () => Boolean(net), use: data => { net = build(data); memo.clear(); } };
})();
