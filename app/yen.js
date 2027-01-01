/* 엔화 추이. Frankfurter가 여러 중앙은행 고시 환율을 모아 날마다 새 값을 올립니다. 1년 치를 받아 기기에 두고, 하루가 지나면 다시 받습니다. */
import { button, el, icon, segment, today } from './ui.js';

const KEY = 'stay-yen';
const SPANS = [['1개월', 30], ['3개월', 91], ['1년', 366]];
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
let saved = read();
let span = SPANS[1];
let asking = false;

const dayBefore = days => new Date(Date.parse(today()) - days * 864e5).toISOString().slice(0, 10);
const short = day => `${+day.slice(5, 7)}월 ${+day.slice(8)}일`;
const full = day => `${day.slice(0, 4)}년 ${short(day)}`;
const won = value => value.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rows = () => saved?.rows ?? [];

/* 한 시간에 한 번까지만 묻고, 오늘 값이 이미 있으면 여섯 시간 쉽니다. */
export async function loadYen() {
  const age = Date.now() - (saved?.t ?? 0);
  if (asking || age < 36e5 || (age < 216e5 && rows().at(-1)?.[0] === today())) return;
  asking = true;
  try {
    const response = await fetch(`https://api.frankfurter.dev/v2/rates?from=${dayBefore(366)}&base=JPY&quotes=KRW`);
    const list = (await response.json()).filter(row => row.quote === 'KRW' && row.rate > 4 && row.rate < 20).map(row => [row.date, Math.round(row.rate * 1e4) / 100]);
    if (!list.length) return;
    saved = { t: Date.now(), rows: list.sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 저장 공간이 없으면 이번에만 씁니다 */ }
    tell();
  } catch { /* 인터넷이 끊기면 받아 둔 값을 그대로 보여 줍니다 */ } finally { asking = false; }
}
const tell = () => {
  const [day, value] = rows().at(-1);
  document.dispatchEvent(new CustomEvent('yen-change', { detail: { v: value / 100, d: day, t: saved.t } }));
  const spot = document.getElementById('won-trend');
  if (spot?.closest('dialog').open) drawYen();
};

/* 직전 값과 비교한 말. 0.1원보다 작은 차이는 같은 것으로 봅니다. */
const change = () => {
  const [before, now] = rows().slice(-2);
  const gap = Math.round(now[1] * 10) / 10 - Math.round(before[1] * 10) / 10;
  if (Math.abs(gap) < 0.05) return '전날과 같아요';
  return `전날보다 ${won(Math.abs(gap))}원 ${gap > 0 ? '올랐어요' : '내렸어요'}`;
};

const svg = (name, attrs) => { const node = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value); return node; };
const scale = (list, width, height, pad) => {
  const values = list.map(row => row[1]);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const [start, end] = [Date.parse(list[0][0]), Date.parse(list.at(-1)[0])];
  return { low, high, x: day => pad + (Date.parse(day) - start) / (end - start || 1) * (width - pad * 2), y: value => height - pad - (value - low) / (high - low || 1) * (height - pad * 2) };
};
const line = (list, at) => list.map(([day, value], i) => `${i ? 'L' : 'M'}${at.x(day).toFixed(1)} ${at.y(value).toFixed(1)}`).join('');

/* 홈에 놓는 한 줄 */
export function yenRow(onOpen) {
  const list = rows();
  if (list.length < 2) return null;
  const month = list.filter(([day]) => day >= dayBefore(30));
  const node = button('yen-row', '', onOpen);
  const pic = svg('svg', { viewBox: '0 0 96 36', 'aria-hidden': 'true' });
  const at = scale(month, 96, 36, 4);
  pic.append(svg('path', { d: line(month, at), class: 'yen-line' }), svg('circle', { cx: at.x(month.at(-1)[0]), cy: at.y(month.at(-1)[1]), r: 3, class: 'yen-dot' }));
  node.append(el('span', '', el('b', '', `100엔 ${won(list.at(-1)[1])}원`), el('small', '', change())), pic, icon('next'));
  return node;
}

/* 엔화 계산 창 안의 그래프 */
export function drawYen() {
  const spot = document.getElementById('won-trend');
  const all = rows();
  if (all.length < 2) { spot.replaceChildren(el('p', '', '엔화 추이는 인터넷에 연결하면 볼 수 있어요.')); return; }
  const list = all.filter(([day]) => day >= dayBefore(span[1]));
  const [width, height] = [Math.max(260, spot.clientWidth || 320), 160];
  const at = scale(list, width, height, 8);
  const [lowRow, highRow] = [list.find(row => row[1] === at.low), list.find(row => row[1] === at.high)];
  const pic = svg('svg', { viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
  const cross = svg('line', { y1: 0, y2: height, class: 'yen-cross' });
  const dot = svg('circle', { r: 5, class: 'yen-dot' });
  for (const value of [at.low, (at.low + at.high) / 2, at.high]) pic.append(svg('line', { x1: 0, x2: width, y1: at.y(value), y2: at.y(value), class: 'yen-grid' }));
  pic.append(svg('path', { d: line(list, at), class: 'yen-line' }), cross, dot);

  const now = el('p', 'yen-now');
  const slide = Object.assign(el('input'), { type: 'range', min: 0, max: list.length - 1, value: list.length - 1 });
  slide.setAttribute('aria-label', '날짜별 환율');
  const show = () => {
    const [day, value] = list[slide.value];
    const last = +slide.value === list.length - 1;
    for (const [name, x] of [['x1', at.x(day)], ['x2', at.x(day)]]) cross.setAttribute(name, x);
    cross.style.opacity = last ? 0 : 1;
    dot.setAttribute('cx', at.x(day)); dot.setAttribute('cy', at.y(value));
    now.replaceChildren(el('b', '', `100엔 ${won(value)}원`), el('span', '', last ? `${short(day)}, ${change()}` : full(day)));
    slide.setAttribute('aria-valuetext', `${short(day)} 100엔 ${won(value)}원`);
  };
  slide.addEventListener('input', show);
  const plot = el('div', 'yen-plot', pic, slide);
  const point = event => {
    const box = plot.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width * width;
    let best = 0;
    list.forEach(([day], i) => { if (Math.abs(at.x(day) - x) < Math.abs(at.x(list[best][0]) - x)) best = i; });
    slide.value = best; show();
  };
  plot.addEventListener('pointerdown', event => { plot.setPointerCapture(event.pointerId); point(event); });
  plot.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' || plot.hasPointerCapture(event.pointerId)) point(event); });
  const back = () => { slide.value = list.length - 1; show(); };
  plot.addEventListener('pointerleave', back);

  const say = list[0][0].slice(0, 4) === list.at(-1)[0].slice(0, 4) ? short : full;
  const tabs = segment('기간', SPANS.map(([name]) => [name, name]), span[0], name => { span = SPANS.find(one => one[0] === name); drawYen(); });
  spot.replaceChildren(el('h3', '', '엔화 추이'), tabs, now, plot,
    el('p', 'yen-ends', el('span', '', say(list[0][0])), el('span', '', say(list.at(-1)[0]))),
    el('dl', 'yen-facts', el('div', '', el('dt', '', '최저'), el('dd', '', `${won(at.low)}원`), el('dd', '', say(lowRow[0]))), el('div', '', el('dt', '', '최고'), el('dd', '', `${won(at.high)}원`), el('dd', '', say(highRow[0])))));
  show();
}

document.addEventListener('won-open', () => { drawYen(); loadYen(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadYen(); });
if (rows().length) tell();
loadYen();
setInterval(loadYen, 36e5);
