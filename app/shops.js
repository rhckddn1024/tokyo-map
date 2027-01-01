/* 조사하지 않은 가게까지 모두 찾기. shops.json은 25만 곳이 넘어서 가게마다 객체를 만들지 않고,
   이름을 이은 긴 글에서 검색어가 있는 줄을 찾습니다. 자료는 data/all.py가 만듭니다. */
const sum = list => { const out = new Int32Array(list.length); let now = 0; list.forEach((step, i) => { now += step; out[i] = now; }); return out; };

export function build({ kinds, kind, lat, lng, hours, names }) {
  const lines = names.split('\n');
  const text = names.toLowerCase();
  const count = lines.length;
  const starts = new Int32Array(count + 1);
  for (let i = 1, at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts[i++] = at + 1;
  starts[count] = text.length + 1;
  const [lats, lngs] = [sum(lat), sum(lng)];
  const made = new Map();

  function open(i) {
    if (!made.has(i)) {
      const [k, j] = lines[i].split('\t');
      const [c, label] = kinds[kind[i]];
      made.set(i, { poi: 1, low: true, c, kind: label, k, j: j || k, g: [lats[i] / 1e5, lngs[i] / 1e5], h: hours[i] ?? '' });
    }
    return made.get(i);
  }

  // 모든 낱말이 이름이나 종류에 들어 있는 줄 번호
  function match(words) {
    const hits = new Uint8Array(count);
    words.forEach((word, turn) => {
      const byKind = kinds.map(([, label]) => label.includes(word));
      if (byKind.includes(true)) for (let i = 0; i < count; i++) if (hits[i] === turn && byKind[kind[i]]) hits[i] = turn + 1;
      let line = 0;
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, starts[line + 1])) {
        // 찾은 자리가 몇 번째 줄인지 반씩 좁혀 찾습니다.
        let high = count - 1;
        while (line < high) { const middle = (line + high + 1) >> 1; if (starts[middle] <= at) line = middle; else high = middle - 1; }
        if (hits[line] === turn) hits[line] = turn + 1;
        if (line === count - 1) break;
      }
    });
    return hits;
  }

  /* words: 소문자 낱말, at: [위도, 경도]에서 가까운 순서, box: 먼저 보여 줄 [남, 서, 북, 동], ok: 종류로 거르기, most: 몇 곳까지 */
  function search(words, { at, box, ok = () => true, most = 200 }) {
    if (!words.length) return [];
    const hits = match(words);
    const fits = kinds.map(([c]) => ok(c));
    const wide = Math.cos(at[0] * Math.PI / 180);
    const [y, x] = [at[0] * 1e5, at[1] * 1e5];
    const [s, w, n, e] = box ? box.map(value => value * 1e5) : [1, 1, 0, 0];
    const found = [];
    for (let i = 0; i < count; i++) {
      if (hits[i] !== words.length || !fits[kind[i]]) continue;
      const inside = lats[i] > s && lats[i] < n && lngs[i] > w && lngs[i] < e;
      found.push([i, Math.hypot(lats[i] - y, (lngs[i] - x) * wide) + (inside ? 0 : 1e7)]);
    }
    return { total: found.length, list: found.sort((a, b) => a[1] - b[1]).slice(0, most).map(([i]) => open(i)) };
  }
  return { count, search };
}
