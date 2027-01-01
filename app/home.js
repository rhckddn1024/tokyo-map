/* 홈: 날씨, 오늘 일정, 자주 쓰는 도구, 근처 추천, 조사 요청 */
import { group, me, onMe } from './me.js';
import { homePlan } from './plan.js';
import { canSave, missing } from './saved.js';
import { scene, skyIcon } from './scene.js';
import { ready as located } from './track.js';
import { button, clock, dateText, el, face, icon, link, today, utc } from './ui.js';
import { weatherDays, weatherOn, wordOf } from './weather.js';
import { openPhoto } from './photo.js';
import { yenRow } from './yen.js';
import { loadWanted, wantedBox } from './wanted.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-04';
const WEEK = '일월화수목금토';
const root = document.getElementById('home');
const isOpen = () => /^#home(\/|$)/.test(location.hash);
const between = (from, to) => Math.round((utc(to) - utc(from)) / 864e5);
let left = 0;
let picked = null;
let wide = false;
let allHot = false;
const system = matchMedia('(prefers-color-scheme:dark)');
const isDark = () => { const set = document.documentElement.dataset.theme; return set ? set === 'dark' : system.matches; };

function title() {
  const day = today();
  if (day < FIRST_DAY) return `출발까지 ${between(day, FIRST_DAY)}일`;
  return day > LAST_DAY ? '도쿄 여행' : `여행 ${between(FIRST_DAY, day) + 1}일째`;
}

// 그날 옷차림과 우산
function tip({ high, low, rain }) {
  if (rain !== null && rain >= 50) return '우산을 챙기세요';
  if (low <= 0) return '영하로 떨어져요. 장갑을 챙기세요';
  if (high < 10) return '추워요. 두꺼운 겉옷을 입으세요';
  return '낮에는 겉옷 하나면 괜찮아요';
}

function sky() {
  const day = today();
  const date = picked && weatherOn(picked) ? picked : day;
  const now = weatherOn(date);
  const hour = Number(clock(Date.now()).slice(0, 2));
  const night = date === day && (hour >= 17 || hour < 6);
  const close = date === day && now?.hours.reduce((best, one) => (Math.abs(one[0] - hour) < Math.abs(best[0] - hour) ? one : best), now.hours[0]);
  const code = close ? close[2] : now?.code ?? 0;
  const view = scene(code, night, isDark());
  const box = el('header', 'sky');
  box.style.setProperty('--sky', view.sky);
  box.style.setProperty('--sky-ink', view.ink);
  const top = el('div', 'sky-top', el('div', '', el('h1', '', title()), el('p', '', `${date === day ? '오늘 ' : ''}${dateText(date)} 도쿄`)));
  if (me.user) {
    const profile = link('me-link', `#group/p/${me.user.id}`, face(me.user));
    profile.setAttribute('aria-label', `${me.user.name}, 내 기록과 설정`);
    top.append(profile);
  }
  box.append(view.svg, top);
  if (!now) return [box];
  box.append(el('div', 'sky-now', el('strong', '', `${close ? close[1] : now.high}°`), el('p', '', el('b', '', wordOf(code)), el('span', '', `최고 ${now.high}°, 최저 ${now.low}°`), now.rain !== null && el('span', '', `비 올 확률 ${now.rain}%`))));
  const hours = el('ol', 'sky-hours', ...now.hours.map(([at, temp, one, rain]) => el('li', '', el('small', '', `${at}시`), skyIcon(one, at >= 18 || at < 6), el('b', '', `${temp}°`), now.hours.some(item => item[3] >= 30) && el('small', 'wet', rain >= 30 ? `${rain}%` : ''))));
  const strip = el('div', 'sky-days');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', '날짜별 예보');
  const ahead = weatherDays().filter(item => item >= day);
  const wet = ahead.some(one => weatherOn(one).rain >= 30);
  for (const one of ahead) {
    const { code: look, high, low, rain } = weatherOn(one);
    const at = utc(one);
    const node = button('', '', () => { picked = one; draw(); });
    node.setAttribute('aria-pressed', one === date);
    node.setAttribute('aria-label', `${dateText(one)} ${wordOf(look)}, 최고 ${high}도, 최저 ${low}도`);
    node.append(el('small', '', one === day ? '오늘' : WEEK[at.getUTCDay()]), el('span', '', `${at.getUTCMonth() + 1}/${at.getUTCDate()}`), skyIcon(look), el('b', '', `${high}°`), el('small', '', `${low}°`), ...(wet ? [el('small', 'wet', rain >= 30 ? `${rain}%` : '')] : []));
    strip.append(node);
  }
  const more = button('sky-open', '', () => { wide = !wide; if (!wide) picked = null; draw(); });
  more.setAttribute('aria-expanded', wide);
  more.append(el('span', '', tip(now)), el('small', '', wide ? '접기' : '날씨 더보기'), icon('down'));
  return [box, el('section', 'sky-more', more, wide && hours, wide && strip)];
}

function tool(name, text, color, action) {
  const node = button('', '', action);
  const mark = el('i', '', icon(name));
  mark.style.setProperty('--c', color);
  node.append(mark, el('span', '', text));
  return node;
}

function tools() {
  const app = window.app;
  const back = () => { location.hash = '#home'; };
  return el('div', 'home-tools',
    tool('won', '엔화 계산', 'var(--mart)', () => app.openWon()),
    tool('photo', '사진 번역', 'var(--play)', openPhoto),
    tool('talk', '일본어', 'var(--bath)', () => app.openTalk()),
    tool('phone', '긴급 전화', 'var(--food)', () => app.openTalk('전화')),
    tool('conv', '편의점', 'var(--conv)', () => app.findStore('conv')),
    located() ? tool('home', '숙소 가기', 'var(--cafe)', () => app.openWay({ from: app.here(), to: { g: app.home(), name: '숙소' }, back })) : tool('drug', '약국', 'var(--drug)', () => app.findStore('drug')));
}

// 행사는 날마다 바뀝니다. 출발 전에는 도착하는 날을 기준으로 보여 줍니다.
const hotDay = () => (today() < FIRST_DAY ? FIRST_DAY : today());
const rideText = place => (place.ride ? `전철 ${place.ride}분` : `걸어서 ${place.min}분`);
const openPlace = place => () => window.app.openPlace(place.id);

function hotCard(place, day) {
  const node = button('', '', openPlace(place));
  const photo = place.i[0]?.[0];
  const pic = photo ? Object.assign(el('img'), { src: photo, alt: '', loading: 'lazy' }) : el('span', `hot-face ${place.c}`, icon(place.c));
  node.append(el('span', 'hot-pic', pic, el('em', '', globalThis.hot.label(place.ev, day))), el('b', '', place.k), el('small', 'hot-why', place.ev.why), el('small', '', rideText(place)));
  return el('li', '', node);
}

// 남은 행사를 날짜 순서로 모두 보여 줍니다.
function hotList(all, day) {
  const row = ({ place }) => {
    const node = button('home-event', '', openPlace(place));
    node.append(el('span', '', el('b', '', place.k), el('small', '', globalThis.hot.dates(place.ev)), el('small', '', rideText(place))), el('em', '', globalThis.hot.label(place.ev, day)));
    return el('li', '', node);
  };
  const part = (name, list) => (list.length ? [el('h3', 'label', name), el('ul', 'home-list hot-list', ...list.map(row))] : []);
  return [...part(day === today() ? '지금 열리는 행사' : '도착하는 날 열리는 행사', all.filter(one => one.now)), ...part('곧 시작하는 행사', all.filter(one => !one.now))];
}

function picks() {
  const day = hotDay();
  const { list, all } = window.app.hotOn(day);
  if (list.length < 3) return nearPicks();
  const more = button('btn wide', allHot ? '접기' : `남은 행사 ${all.length}개 모두 보기`, () => { allHot = !allHot; draw(); });
  more.setAttribute('aria-expanded', allHot);
  return el('section', 'home-part', el('div', 'home-title', el('h2', '', day === today() ? '오늘 핫한 곳' : '도착하는 날 핫한 곳'), link('', '#', '지도 보기')),
    el('ul', 'home-cards hot-cards', ...list.map(place => hotCard(place, day))), more, allHot && el('div', 'hot-all', ...hotList(all, day)));
}

// 행사가 없는 때에는 숙소 근처에서 별점이 높은 곳을 보여 줍니다.
function nearPicks() {
  const list = window.app.picks();
  if (!list.length) return null;
  return el('section', 'home-part', el('div', 'home-title', el('h2', '', '숙소 근처 추천'), link('', '#', '지도 보기')), el('ul', 'home-cards', ...list.map(place => {
    const node = button('', '', () => window.app.openPlace(place.id));
    node.append(Object.assign(el('img'), { src: place.i[0][0], alt: '', loading: 'lazy' }), el('b', '', place.k), el('small', '', [place.tg?.[0], `★ ${place.gs.toFixed(1)}`].filter(Boolean).join(', ')), el('small', '', place.ride ? `전철 ${place.ride}분` : `걸어서 ${place.min}분`));
    return el('li', '', node);
  })));
}

export function draw() {
  if (!isOpen()) return;
  const top = root.scrollTop;
  const [days, cards] = ['.sky-days', '.home-cards'].map(name => root.querySelector(name)?.scrollLeft ?? 0);
  const offer = me.state === 'in' && group() && left > 0 && link('home-row', '#group/me', icon('down'), el('span', '', el('b', '', '지도와 사진 미리 받기'), el('small', '', '인터넷이 없어도 볼 수 있어요')), icon('next'));
  root.replaceChildren(...[...sky(), tools(), yenRow(() => { window.app.openWon(''); document.getElementById('won-trend').scrollIntoView(); }), ...homePlan(), picks(), wantedBox(), offer].filter(Boolean));
  root.scrollTop = top;
  if (root.querySelector('.sky-days')) root.querySelector('.sky-days').scrollLeft = days;
  if (root.querySelector('.home-cards')) root.querySelector('.home-cards').scrollLeft = cards;
}

export function start() {
  const check = () => { if (canSave()) missing().then(list => { if (left !== list.length) { left = list.length; draw(); } }).catch(() => {}); };
  onMe(() => { draw(); loadWanted(); });
  document.addEventListener('plan-change', draw);
  document.addEventListener('yen-change', draw);
  system.addEventListener('change', draw);
  addEventListener('hashchange', () => { if (isOpen()) { picked = null; wide = false; draw(); check(); loadWanted(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { draw(); loadWanted(); } });
  setInterval(draw, 300_000);
  draw();
  check();
}
