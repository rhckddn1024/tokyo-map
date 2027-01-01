/* 홈: 오늘 일정, 날씨, 여행 중에 자주 쓰는 도구 */
import { group, me, onMe } from './me.js';
import { homePlan } from './plan.js';
import { canSave, missing } from './saved.js';
import { ready as located } from './track.js';
import { button, dateText, el, face, icon, link, today, utc } from './ui.js';
import { weatherText } from './weather.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-04';
const root = document.getElementById('home');
const isOpen = () => /^#home(\/|$)/.test(location.hash);
const days = (from, to) => Math.round((utc(to) - utc(from)) / 864e5);
let left = 0;

function title() {
  const day = today();
  if (day < FIRST_DAY) return `출발까지 ${days(day, FIRST_DAY)}일`;
  return day > LAST_DAY ? '도쿄 여행' : `여행 ${days(FIRST_DAY, day) + 1}일째`;
}

function sky() {
  const day = today();
  const dates = day < FIRST_DAY ? [[day, '오늘 도쿄'], [FIRST_DAY, '도착하는 날']] : [[day, '오늘'], [new Date(utc(day) + 864e5).toISOString().slice(0, 10), '내일']];
  const list = dates.map(([date, name]) => [name, weatherText(date)]).filter(([, text]) => text);
  if (!list.length) return null;
  const source = Object.assign(link('', 'https://open-meteo.com/', '날씨 예보 Open-Meteo'), { target: '_blank', rel: 'noopener' });
  return el('section', 'home-sky', el('dl', '', ...list.flatMap(([name, text]) => [el('dt', '', name), el('dd', '', text)])), source);
}

function tool(name, text, action) {
  const node = button('', '', action);
  node.append(icon(name), el('span', '', text));
  return node;
}

function tools() {
  const app = () => window.app;
  const back = () => { location.hash = '#home'; };
  return el('div', 'home-tools',
    tool('won', '엔화 계산', () => app()?.openWon()),
    tool('talk', '일본어·긴급 전화', () => app()?.openTalk()),
    tool('conv', '편의점 찾기', () => app()?.findStore('conv')),
    located() ? tool('home', '숙소로 가는 길', () => app()?.openWay({ from: app().here(), to: { g: app().home(), name: '숙소' }, back })) : tool('drug', '약국 찾기', () => app()?.findStore('drug')));
}

export function draw() {
  if (!isOpen()) return;
  const day = today();
  const top = root.scrollTop;
  const head = el('header', 'head home-head', el('div', '', el('h1', '', title()), el('p', '', dateText(day))));
  if (me.user) {
    const profile = link('me-link', '#group/me', face(me.user));
    profile.setAttribute('aria-label', `${me.user.name}, 프로필과 설정`);
    head.append(profile);
  }
  const offer = left > 0 && link('home-row', '#group/me', icon('down'), el('span', '', el('b', '', '지도와 사진 미리 받기'), el('small', '', '와이파이에서 받아 두면 인터넷이 없어도 볼 수 있어요')), icon('next'));
  root.replaceChildren(...[head, sky(), tools(), ...homePlan(), me.state === 'in' && group() && offer].filter(Boolean));
  root.scrollTop = top;
}

export function start() {
  onMe(draw);
  document.addEventListener('plan-change', draw);
  addEventListener('hashchange', () => { if (isOpen()) { draw(); check(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  setInterval(draw, 60_000);
  const check = () => { if (canSave()) missing().then(list => { left = list.length; draw(); }).catch(() => {}); };
  draw();
  check();
}
