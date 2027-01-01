// 영업시간 문구를 읽어 그 시각에 여는지 알려 줍니다. 읽지 못하는 문구는 모른다고 답합니다.
// openAt('11:30~22:00 / 화 휴무', '2027-01-12', 720) → { open: false, closed: true }
(() => {
  const WEEK = '일월화수목금토';
  const HOLIDAYS = ['2027-01-01', '2027-01-11', '2027-02-11', '2027-02-23'];
  const DAY = '[월화수목금토일]';
  const TOKEN = new RegExp([
    '(?<until>\\d+월 ?\\d+일까지 (?:연말연시 )?(?:휴무|휴관))', '(?<word>예약 필수|보통 |평소 |(?:점심|저녁|낮|밤) ?(?=\\d))', '(?<always>상시(?: 개방| 참배 가능)?)',
    '(?<dates>(?:\\d+월 ?)\\d+일?(?:[·~,] ?(?:\\d+월 ?)?\\d+일?)*)', '(?<newyear>연말연시|연초|정월)',
    `(?<days>매일|평일|주말|공휴일|(?<![가-힣])${DAY}(?:요일)?(?:[~·]${DAY}(?![가-힣]))*(?![가-힣])(?:·공휴일)?)`,
    '(?<range>\\d?\\d:\\d\\d ?~ ?(?:다음 날 ?|익일 ?)?\\d?\\d:\\d\\d)', '(?<from>\\d?\\d:\\d\\d(?:부터|~))', '(?<till>(?:다음 날 ?)?\\d?\\d:\\d\\d까지|~(?:새벽 )?\\d?\\d:\\d\\d)',
    '(?<all>24시간(?: 영업)?)', '(?<off>휴무|휴관|휴점|정기휴일)', '(?<ask>링크에서 확인)', '(?<gap>[\\s/,.·]+)',
  ].join('|'), 'y');
  const minutes = text => { const [h, m] = /(\d+):(\d+)/.exec(text).slice(1).map(Number); return h * 60 + m; };
  const ends = (text, start) => { const end = minutes(text); return end <= start || /다음 날|익일/.test(text) && end < 1440 ? end + 1440 : end; };
  const dayOf = date => new Date(`${date}T00:00:00Z`).getUTCDay();

  const daysIn = text => {
    if (text === '매일') return () => true;
    return date => {
      const day = dayOf(date);
      const holiday = HOLIDAYS.includes(date);
      if (text === '평일') return day > 0 && day < 6 && !holiday;
      if (text === '주말') return day === 0 || day === 6 || holiday;
      if (/공휴일/.test(text) && holiday) return true;
      return text.replace(/·?공휴일/, '').replace(/요일/g, '').split('·').some(part => {
        const [a, b] = part.split('~').map(one => WEEK.indexOf(one));
        return b === undefined ? a === day : a <= b ? day >= a && day <= b : day >= a || day <= b;
      });
    };
  };
  const datesIn = text => {
    let month = 0;
    const list = [...text.matchAll(/([·~,]?) ?(?:(\d+)월 ?)?(\d+)일?/g)].map(([, mark, m, d]) => { month = Number(m ?? month); return { mark, at: month * 100 + Number(d) }; });
    return date => {
      const at = Number(date.slice(5, 7)) * 100 + Number(date.slice(8));
      return list.some((one, i) => one.at === at || (one.mark === '~' && at > list[i - 1].at && at < one.at));
    };
  };

  const cache = new Map();
  function parse(text) {
    if (cache.has(text)) return cache.get(text);
    const plain = text.replace(/\([^)]*\)/g, ' ').replace(/([월화수목금토일매말])은 (?=링크에서 확인)/g, '$1 ');
    const rules = [];
    let on = null;
    let rule = null;
    let last = null;
    let clear = true;
    let at = 0;
    const add = kind => { if (!rule || rule.kind !== kind) { rule = { kind, on: on ?? (() => true), ranges: [] }; rules.push(rule); } return rule; };
    while (at < plain.length) {
      TOKEN.lastIndex = at;
      const found = TOKEN.exec(plain);
      if (!found) { clear = false; break; }
      at = TOKEN.lastIndex;
      const g = found.groups;
      if (g.until) {
        const [m, d] = g.until.match(/\d+/g).map(Number);
        const end = m * 100 + d;
        rules.push({ kind: 'off', ranges: [], on: date => { const day = Number(date.slice(5, 7)) * 100 + Number(date.slice(8)); return day <= end || day >= 1228; } });
        rule = null;
      } else if (g.days || g.dates || g.newyear) {
        on = g.days ? daysIn(g.days) : g.dates ? datesIn(g.dates) : date => /-01-0[1-3]$|-12-31$/.test(date);
        rule = null;
      } else if (g.range) {
        const [a, b] = g.range.split('~');
        last = [minutes(a), ends(b, minutes(a))];
        add('open').ranges.push(last);
      } else if (g.from) { const start = minutes(g.from); add('open').ranges.push([start, last && last[1] > start ? last[1] : null]); }
      else if (g.till) { if (!last) { clear = false; break; } add('open').ranges.push([last[0], ends(g.till, last[0])]); }
      else if (g.all || g.always) { last = [0, 1440]; add('open').ranges.push(last); }
      else if (g.off) { if (!on) { clear = false; break; } add('off'); }
      else if (g.ask) { if (!on) { clear = false; break; } add('ask'); }
    }
    const result = clear && rules.some(one => one.kind === 'open') ? rules : null;
    cache.set(text, result);
    return result;
  }

  // 나중에 적힌 규칙이 앞의 규칙보다 먼저이고, 휴무가 가장 먼저입니다.
  // 그 요일을 모른다고 적어 둔 곳은 null을 돌려줍니다.
  const rangesOn = (rules, date) => {
    const fit = rules.filter(one => one.on(date));
    if (fit.some(one => one.kind === 'off')) return [];
    if (fit.at(-1)?.kind === 'ask') return null;
    return fit.at(-1)?.ranges ?? [];
  };
  const text = min => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  const before = date => { const day = new Date(`${date}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - 1); return day.toISOString().slice(0, 10); };

  globalThis.openAt = (hours, date, min) => {
    if (/^임시 휴업/.test(hours)) return { open: false, closed: true, shut: true };
    const rules = hours ? parse(hours) : null;
    if (!rules) return null;
    const today = rangesOn(rules, date);
    if (!today) return null;
    if (today.some(([a, b]) => a === 0 && b === 1440)) return { open: true, all: true };
    const late = rangesOn(rules, before(date))?.find(([, b]) => b !== null && b - 1440 > min);
    if (late) return { open: true, till: text(late[1]), left: late[1] - 1440 - min };
    if (!today.length) return { open: false, closed: true };
    const now = today.find(([a, b]) => min >= a && (b === null || min < b));
    if (now) return now[1] === null ? null : { open: true, till: text(now[1]), left: now[1] - min };
    const next = today.map(([a]) => a).filter(a => a > min).sort((a, b) => a - b)[0];
    return next === undefined ? { open: false, done: true } : { open: false, next: text(next) };
  };
})();
