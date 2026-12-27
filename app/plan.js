import { getPlan, login, logout } from './api.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-06';
const GRID_START = '2027-01-03';
const WEEK = '일월화수목금토';
const NAMES = { dad: '아빠', mom: '엄마', first: '첫째', second: '둘째', third: '셋째' };
const KINDS = { food: '맛집', cafe: '카페·빵집', bath: '온천·사우나', see: '볼거리', play: '놀거리', shop: '쇼핑' };
const POLL = 20_000;

const root = document.getElementById('plan');
let plan = null;
let needLogin = false;
let problem = '';
let turn = 0;

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function link(className, href, ...children) {
  const node = el('a', className, ...children);
  node.href = href;
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  if (name === 'back') {
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', 'M15 5l-7 7 7 7');
    svg.append(path);
  } else {
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
  }
  return svg;
}

// 기기의 시간대와 상관없이 날짜가 밀리지 않도록 UTC로만 계산합니다.
const utc = date => new Date(`${date}T00:00:00Z`);
const inTrip = date => date >= FIRST_DAY && date <= LAST_DAY;

function shift(date, days) {
  const next = utc(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

function dateText(date) {
  const day = utc(date);
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일 (${WEEK[day.getUTCDay()]})`;
}

function minutesText(min) {
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return [hours && `${hours}시간`, rest && `${rest}분`].filter(Boolean).join(' ');
}

const eventsOn = date => plan.events
  .filter(event => !event.gone && event.date === date)
  .sort((a, b) => (a.start ?? '99').localeCompare(b.start ?? '99') || a.id.localeCompare(b.id));

const isOpen = () => /^#plan(\/|$)/.test(location.hash);

function openDay() {
  const date = /^#plan\/(\d{4}-\d\d-\d\d)$/.exec(location.hash)?.[1];
  return date && inTrip(date) ? date : null;
}

function drawLogin() {
  const code = el('input', 'plan-input');
  Object.assign(code, { id: 'plan-code', type: 'password', name: 'code', required: true, autocomplete: 'current-password' });
  const label = el('label', 'plan-label', '가족 코드');
  label.htmlFor = code.id;

  const people = el('fieldset', 'plan-people', el('legend', 'plan-label', '누구예요?'));
  for (const [who, name] of Object.entries(NAMES)) {
    const radio = el('input');
    Object.assign(radio, { type: 'radio', name: 'who', value: who, required: true });
    people.append(el('label', '', radio, el('span', '', name)));
  }

  const alert = el('p', 'plan-alert');
  alert.setAttribute('role', 'alert');
  const submit = el('button', 'btn key plan-wide', '들어가기');
  submit.type = 'submit';

  const form = el('form', 'plan-login',
    el('div', '', el('h1', 'plan-hello', '우리 가족 캘린더'), el('p', 'plan-sub', '한 번만 들어오면 다음부터는 바로 열려요.')),
    el('div', '', label, code), people, alert, submit);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    alert.textContent = '';
    try {
      await login(code.value, new FormData(form).get('who'));
      needLogin = false;
      draw();
      await load();
    } catch (error) {
      alert.textContent = error.message;
      submit.disabled = false;
    }
  });
  return [form];
}

async function leave() {
  if (!confirm(`${NAMES[plan.who]}로 들어와 있어요. 로그아웃할까요?`)) return;
  try {
    await logout();
  } catch (error) {
    if (error.status !== 401) {
      problem = error.message;
      draw();
      return;
    }
  }
  askLogin();
}

function askLogin() {
  turn++;
  plan = null;
  needLogin = true;
  problem = '';
  draw();
}

function drawCalendar() {
  const me = button('plan-me', NAMES[plan.who], leave);
  me.setAttribute('aria-label', `${NAMES[plan.who]}, 로그아웃`);
  const head = el('header', 'plan-head',
    el('div', 'plan-title', el('h1', '', '캘린더'), el('p', 'plan-sub', '1월 7일~2월 6일')), me);

  const week = el('div', 'plan-week');
  week.setAttribute('aria-hidden', 'true');
  week.append(...[...WEEK].map(day => el('span', '', day)));

  const grid = el('div', 'plan-grid');
  for (let i = 0; i < 35; i++) {
    const date = shift(GRID_START, i);
    const day = utc(date).getUTCDate();
    const number = el('span', 'plan-day', day === 1 ? '2/1' : String(day));
    if (!inTrip(date)) {
      const cell = el('span', 'plan-out', number);
      cell.setAttribute('aria-hidden', 'true');
      grid.append(cell);
      continue;
    }
    const count = eventsOn(date).length;
    const cell = link('', `#plan/${date}`, number);
    cell.setAttribute('aria-label', `${dateText(date)}, ${count ? `일정 ${count}개` : '일정 없음'}`);
    if (count) cell.append(el('span', 'plan-count', `${count}개`));
    grid.append(cell);
  }
  return [head, week, grid];
}

function drawEvent(event) {
  const place = event.place && window.app.place(event.place);
  const mark = el('span', 'plan-mark');
  if (place) {
    mark.classList.add(place.c);
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', KINDS[place.c]);
    mark.append(icon(place.c));
  }
  const body = el('div', 'plan-body', el('h2', '', event.title), el('p', 'plan-sub', minutesText(event.min)));
  if (event.memo) body.append(el('p', 'plan-memo', event.memo));
  return el('li', '', el('span', 'plan-time', event.start ?? ''), mark, body);
}

function drawDay(date) {
  const back = link('sq', '#plan', icon('back'));
  back.setAttribute('aria-label', '캘린더로 돌아가기');
  const head = el('header', 'plan-head plan-dayhead', back, el('h1', 'plan-title', dateText(date)));
  for (const [text, target] of [['전날', shift(date, -1)], ['다음 날', shift(date, 1)]]) {
    if (inTrip(target)) head.append(link('plan-move', `#plan/${target}`, text));
  }

  const events = eventsOn(date);
  if (!events.length) {
    return [head, el('div', 'plan-empty', el('h2', '', '아직 일정이 없어요'), el('p', 'plan-sub', '가고 싶은 곳을 먼저 넣어 보세요.'))];
  }
  const parts = [head];
  const timed = events.filter(event => event.start);
  const loose = events.filter(event => !event.start);
  if (timed.length) parts.push(el('ol', 'plan-list', ...timed.map(drawEvent)));
  if (loose.length) parts.push(el('h2', 'plan-loose', '시간 미정'), el('ul', 'plan-list', ...loose.map(drawEvent)));
  return parts;
}

function draw() {
  if (needLogin) {
    root.replaceChildren(...drawLogin());
    return;
  }
  const notice = [];
  if (problem) {
    const bar = el('div', 'plan-problem', el('p', '', problem), button('btn', '다시 시도', load));
    bar.setAttribute('role', 'alert');
    notice.push(bar);
  }
  if (!plan) {
    root.replaceChildren(...(problem ? notice : [el('p', 'plan-empty plan-sub', '일정을 불러오고 있어요')]));
    return;
  }
  const day = openDay();
  root.replaceChildren(...notice, ...(day ? drawDay(day) : drawCalendar()));
}

async function load() {
  const mine = ++turn;
  let next = null;
  let failed = '';
  try {
    next = await getPlan(plan?.rev);
  } catch (error) {
    if (mine !== turn) return;
    if (error.status === 401) {
      askLogin();
      return;
    }
    failed = error.message;
  }
  if (mine !== turn) return;
  const changed = next || failed !== problem;
  if (next) plan = next;
  problem = failed;
  if (changed) draw();
}

const refresh = () => {
  if (isOpen() && !document.hidden && !needLogin) load();
};

function start() {
  let wasOpen = false;
  const move = () => {
    if (!isOpen()) {
      wasOpen = false;
      return;
    }
    draw();
    root.scrollTop = 0;
    if (!wasOpen) refresh();
    wasOpen = true;
  };
  addEventListener('hashchange', move);
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, POLL);
  move();
}

if (window.app) start();
else document.addEventListener('app-ready', start, { once: true });
