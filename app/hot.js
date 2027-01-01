// 기간이 정해진 행사를 읽고, 그날 가 볼 만한 것을 고릅니다. 자료는 data/events.py에서 만듭니다.
// 장소의 ev: { d: [[시작일, 끝나는 날], …], why: 지금 가야 하는 이유, n: 1~3, keep: 끝나도 지도에 남김 }
(() => {
  const utc = date => Date.parse(`${date}T00:00:00Z`);
  const days = (from, to) => Math.round((utc(to) - utc(from)) / 864e5);
  const short = date => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
  const spanOn = (ev, date) => ev.d.find(([a, b]) => date >= a && date <= b);
  const nextSpan = (ev, date) => ev.d.find(([a]) => a > date);
  const over = (ev, date) => !spanOn(ev, date) && !nextSpan(ev, date);

  // 그날 기준으로 짧게: 오늘만, 오늘 시작, 오늘까지, 내일까지, 1월 17일까지, 1월 14일 시작
  const label = (ev, date) => {
    const now = spanOn(ev, date);
    if (!now) { const next = nextSpan(ev, date); return next ? `${short(next[0])} 시작` : '끝난 행사'; }
    const [a, b] = now;
    if (a === b) return '오늘만';
    if (b === date) return '오늘까지';
    if (days(date, b) === 1) return '내일까지';
    return a === date ? '오늘 시작' : `${short(b)}까지`;
  };
  const dates = ev => ev.d.map(([a, b]) => (a < '2001' ? `${short(b)}까지` : a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${short(a)}~${Number(b.slice(8))}일` : `${short(a)}~${short(b)}`)).join(', ');

  // 짧게 열리는 것, 막 시작한 것, 곧 끝나는 것을 앞에 둡니다. 오래 하는 것은 사흘에 한 번씩 번갈아 나옵니다.
  const scoreOf = (place, date, closed) => {
    const [a, b] = spanOn(place.ev, date);
    const long = days(a, b) + 1;
    const left = days(date, b);
    let score = place.ev.n * 10;
    if (long <= 4) score += 12;
    if (a === date) score += 8;
    if (left === 0) score += 8; else if (left <= 2) score += 5;
    if (long > 21 && left > 7) score -= (days('2027-01-01', date) + Number(place.id.slice(1))) % 3 ? 14 : 0;
    if (place.ride > 50) score -= 4;
    if (closed(place, date)) score -= 100;
    return score;
  };
  const pick = (places, date, closed = () => false, limit = 8) => places.filter(place => place.ev && spanOn(place.ev, date))
    .map(place => ({ place, score: scoreOf(place, date, closed) })).filter(one => one.score > -50)
    .sort((x, y) => y.score - x.score || x.place.id.localeCompare(y.place.id)).slice(0, limit).map(one => one.place);

  // 오늘부터 남은 행사를 시작하는 순서로 모읍니다. 이미 시작한 것은 먼저 끝나는 순서입니다.
  const ahead = (places, date) => places.filter(place => place.ev && !over(place.ev, date)).map(place => {
    const now = spanOn(place.ev, date);
    return { place, now: Boolean(now), key: now ? now[1] : nextSpan(place.ev, date)[0] };
  }).sort((x, y) => y.now - x.now || x.key.localeCompare(y.key) || y.place.ev.n - x.place.ev.n);

  globalThis.hot = { on: (place, date) => !place.ev || Boolean(place.ev.keep) || Boolean(spanOn(place.ev, date)), gone: (place, date) => Boolean(place.ev) && !place.ev.keep && over(place.ev, date), label, dates, pick, ahead };
})();
