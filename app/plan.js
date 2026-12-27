import { addEvent, editEvent, getPlan, login, logout } from './api.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-06';
const GRID_START = '2027-01-03';
const WEEK = '일월화수목금토';
const NAMES = { dad: '아빠', mom: '엄마', first: '첫째', second: '둘째', third: '셋째' };
const KINDS = { food: '맛집', cafe: '카페·빵집', bath: '온천·사우나', see: '볼거리', play: '놀거리', shop: '쇼핑' };
const LENGTHS = [30, 60, 90, 120, 180];
const FIELDS = ['title', 'date', 'start', 'min', 'memo'];
const POLL = 20_000;
const TOAST = 6_000;
const HOLD = 500;

const root = document.getElementById('plan');
let plan = null;
let needLogin = false;
let problem = '';
let removed = null;
let sheet = null;
let toast = null;
let lastDay = FIRST_DAY;
let waiting = null;
let opened = null;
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

  const alert = alertLine();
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
      if (waiting && !needLogin) resume();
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
  removed = null;
  sheet?.close();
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

function onHold(node, action) {
  let timer = 0;
  let held = false;
  let from = null;
  const cancel = () => clearTimeout(timer);
  const run = () => {
    cancel();
    if (sheet || !node.isConnected) return;
    held = true;
    action();
  };
  node.addEventListener('pointerdown', event => {
    cancel();
    held = false;
    from = event;
    if (event.button === 0) timer = setTimeout(run, HOLD);
  });
  node.addEventListener('pointermove', event => {
    if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > 10) cancel();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, cancel);
  // 안드로이드의 길게 누르기, 마우스 오른쪽 단추, 키보드 메뉴 키가 모두 여기로 옵니다.
  node.addEventListener('contextmenu', event => {
    event.preventDefault();
    run();
  });
  // 꾹 누른 손을 뗄 때 오는 클릭은 버립니다.
  node.addEventListener('click', event => {
    if (held && event.detail) event.stopImmediatePropagation();
    held = false;
  }, { capture: true });
}

function openEventPlace(event) {
  opened = event;
  window.app.openPlace(event.place);
  opened = null;
}

function openInfo(event) {
  const dialog = openSheet();
  const rows = [
    ['날짜', dateText(event.date)],
    ['시작 시각', event.start ?? '시간 미정'],
    ['소요 시간', minutesText(event.min)],
  ];
  if (event.memo) rows.push(['메모', event.memo]);
  fill(dialog, event.title, () => dialog.close(),
    el('dl', 'plan-info', ...rows.flatMap(([name, value]) => [el('dt', '', name), el('dd', '', value)])));
}

function drawNote(event) {
  const note = el('div', 'plan-note',
    el('p', 'plan-version-who', `${dateText(event.date)} ${event.start ?? '시간 미정'}, ${minutesText(event.min)}`));
  if (event.memo) note.append(el('p', 'plan-note-memo', event.memo));
  return note;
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
  const body = el('span', 'plan-body', el('span', 'plan-name', event.title), el('span', 'plan-sub', minutesText(event.min)));
  if (event.memo) body.append(el('span', 'plan-memo', event.memo));
  const row = button('plan-row', '', () => (place ? openEventPlace(event) : openInfo(event)));
  onHold(row, () => openForm(event));
  row.append(el('span', 'plan-time', event.start ?? ''), mark, body);
  return el('li', '', row);
}

function drawDay(date) {
  const back = link('sq', '#plan', icon('back'));
  back.setAttribute('aria-label', '캘린더로 돌아가기');
  const head = el('header', 'plan-head plan-dayhead', back, el('h1', 'plan-title', dateText(date)));
  for (const [text, target] of [['전날', shift(date, -1)], ['다음 날', shift(date, 1)]]) {
    if (inTrip(target)) head.append(link('plan-move', `#plan/${target}`, text));
  }

  const add = el('div', 'plan-add', button('btn key plan-wide', '일정 추가', () => openForm(null, { date })));
  const events = eventsOn(date);
  if (!events.length) {
    return [head, el('div', 'plan-empty', el('h2', '', '아직 일정이 없어요'), el('p', 'plan-sub', '가고 싶은 곳을 먼저 넣어 보세요.')), add];
  }
  const parts = [head];
  const timed = events.filter(event => event.start);
  const loose = events.filter(event => !event.start);
  if (timed.length) parts.push(el('ol', 'plan-list', ...timed.map(drawEvent)));
  if (loose.length) parts.push(el('h2', 'plan-loose', '시간 미정'), el('ul', 'plan-list', ...loose.map(drawEvent)));
  parts.push(add);
  return parts;
}

function accept(event) {
  if (!plan) return;
  plan.events = [...plan.events.filter(other => other.id !== event.id), event];
  draw();
  load();
}

async function addFromPlace(place, trigger) {
  const draft = { date: lastDay, title: place.k, place: place.id };
  if (!plan && !needLogin) {
    trigger.disabled = true;
    await load();
    trigger.disabled = false;
    if (isOpen() || !trigger.isConnected) return;
  }
  if (needLogin) loginFirst(draft);
  else openForm(null, draft);
}

function loginFirst(draft) {
  waiting = draft;
  location.hash = '#plan';
}

function resume() {
  const draft = waiting;
  waiting = null;
  // 주소가 바뀔 때 열린 창을 닫으므로, 지도로 돌아간 다음에 엽니다.
  addEventListener('hashchange', () => openForm(null, draft), { once: true });
  window.app.openPlace(draft.place);
}

function closeToast() {
  clearTimeout(toast?.timer);
  toast?.node.remove();
  toast = null;
}

function showToast(event) {
  closeToast();
  const node = el('div', 'plan-toast', el('p', '', `${dateText(event.date)}에 넣었어요`), link('', `#plan/${event.date}`, '일정 보기'));
  node.setAttribute('role', 'status');
  document.body.append(node);
  toast = { node, timer: setTimeout(closeToast, TOAST) };
}

function openSheet() {
  sheet?.close();
  const dialog = el('dialog', 'plan-sheet');
  dialog.setAttribute('aria-labelledby', 'plan-sheet-title');
  dialog.addEventListener('cancel', event => {
    if (dialog.dataset.busy) event.preventDefault();
  });
  // 지도도 Esc로 장소 상세를 닫으므로 창 밖으로 보내지 않습니다.
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (sheet === dialog) sheet = null;
  });
  document.body.append(dialog);
  sheet = dialog;
  return dialog;
}

function fill(dialog, title, onClose, ...parts) {
  const heading = el('h2', '', title);
  heading.id = 'plan-sheet-title';
  const close = button('sq', '', onClose);
  close.setAttribute('aria-label', '닫기');
  close.append(icon('x'));
  dialog.replaceChildren(el('header', '', heading, close), ...parts);
  if (!dialog.open) dialog.showModal();
}

function setBusy(dialog, busy) {
  if (busy) dialog.dataset.busy = '1';
  else delete dialog.dataset.busy;
  for (const node of dialog.querySelectorAll('button')) node.disabled = busy;
}

function alertLine() {
  const alert = el('p', 'plan-alert');
  alert.setAttribute('role', 'alert');
  return alert;
}

async function save(dialog, alert, task, onConflict, draft) {
  setBusy(dialog, true);
  alert.textContent = '';
  try {
    const event = await task();
    removed = event.gone ? event : null;
    dialog.close();
    accept(event);
    if (!event.gone && openDay() && openDay() !== event.date) location.hash = `#plan/${event.date}`;
    if (!event.gone && !isOpen()) showToast(event);
  } catch (error) {
    setBusy(dialog, false);
    if (error.status === 401) {
      askLogin();
      if (draft && !isOpen()) loginFirst(draft);
    } else if (error.status === 409 && error.event && dialog.isConnected) onConflict(error.event);
    else alert.textContent = error.message;
  }
}

const change = async (event, changes) => (await editEvent(event.id, { rev: event.rev, ...changes })).event;

const differences = (from, to) =>
  Object.fromEntries(FIELDS.filter(name => from[name] !== to[name]).map(name => [name, to[name]]));

// 응답만 끊긴 뒤 내용을 바꿔 다시 보내면 서버에는 처음 내용이 남아 있어서 차이를 이어서 저장합니다.
async function create(draft) {
  const { event } = await addEvent(draft);
  const left = differences(event, draft);
  return Object.keys(left).length ? change(event, left) : event;
}

function field(label, control) {
  return el('label', 'plan-field', el('span', 'plan-label', label), control);
}

function select(name, options, value) {
  const node = el('select', 'plan-input');
  node.name = name;
  node.append(...options.map(([key, text]) => new Option(text, key, false, key === value)));
  return node;
}

function timeOptions(current) {
  const times = Array.from({ length: 144 }, (_, i) => {
    const min = (i * 10 + 5 * 60) % (24 * 60);
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  });
  if (current && !times.includes(current)) times.unshift(current);
  return [['', '시간 미정'], ...times.map(time => [time, time])];
}

function lengthField(min) {
  const custom = !LENGTHS.includes(min);
  const group = el('fieldset', 'plan-lengths', el('legend', 'plan-label', '소요 시간'));
  const minutes = el('input', 'plan-input');
  Object.assign(minutes, { type: 'number', name: 'minutes', min: 5, max: 1440, step: 1, inputMode: 'numeric', value: custom ? min : '' });
  const extra = field('몇 분 걸려요?', minutes);
  const toggle = on => {
    extra.hidden = !on;
    minutes.disabled = !on;
    minutes.required = on;
  };
  for (const [value, text] of [...LENGTHS.map(length => [String(length), minutesText(length)]), ['custom', '직접 입력']]) {
    const radio = el('input');
    Object.assign(radio, { type: 'radio', name: 'length', value, checked: value === (custom ? 'custom' : String(min)) });
    radio.addEventListener('change', () => {
      toggle(value === 'custom');
      if (value === 'custom') minutes.focus();
    });
    group.append(el('label', '', radio, el('span', '', text)));
  }
  toggle(custom);
  return [group, extra];
}

function openForm(event, draft) {
  const base = event ?? { id: crypto.randomUUID(), start: null, min: 60, title: '', place: null, memo: '', ...draft };
  const dialog = openSheet();
  const alert = alertLine();

  const title = el('input', 'plan-input');
  Object.assign(title, { name: 'title', value: base.title, maxLength: 80, required: true, placeholder: '예: 점심 먹기', autocomplete: 'off' });
  const memo = el('textarea', 'plan-input plan-area');
  Object.assign(memo, { name: 'memo', value: base.memo, maxLength: 500, placeholder: '예약 번호나 준비물을 적어요' });
  const days = [];
  for (let day = FIRST_DAY; day <= LAST_DAY; day = shift(day, 1)) days.push([day, dateText(day)]);

  const submit = el('button', 'btn key plan-wide', event ? '저장' : '추가');
  submit.type = 'submit';
  const actions = el('div', 'plan-actions', submit);
  const form = el('form', '',
    field('일정 이름', title),
    el('div', 'plan-pair',
      field('날짜', select('date', days, base.date)),
      field('시작 시각', select('start', timeOptions(base.start), base.start ?? ''))),
    ...lengthField(base.min), field('메모', memo), alert, actions);

  const show = () => fill(dialog, event ? '일정 수정' : '일정 추가', () => dialog.close(), form);
  const push = changes => save(dialog, alert, () => change(base, changes), latest => showConflict(dialog, latest, changes, show));
  if (event) actions.prepend(button('btn plan-wide plan-delete', '삭제', () => push({ gone: true })));

  form.addEventListener('submit', submitted => {
    submitted.preventDefault();
    const data = new FormData(form);
    const next = {
      ...base,
      title: title.value.trim(),
      date: data.get('date'),
      start: data.get('start') || null,
      min: Number(data.get('length') === 'custom' ? data.get('minutes') : data.get('length')),
      memo: memo.value,
    };
    if (!next.title) {
      alert.textContent = '일정 이름을 적어 주세요';
      return;
    }
    if (!event) {
      save(dialog, alert, () => create(next), latest => showConflict(dialog, latest, differences(latest, next), show), next);
      return;
    }
    const changes = differences(base, next);
    if (Object.keys(changes).length) push(changes);
    else dialog.close();
  });
  show();
}

function versionCard(label, event, other) {
  const card = el('div', 'plan-version', el('p', 'plan-version-who', label));
  if (event.gone) {
    card.append(el('p', 'plan-name', '일정을 지웠어요'));
    return card;
  }
  if (event.date !== other.date) card.append(el('p', 'plan-sub', dateText(event.date)));
  card.append(el('p', 'plan-name', `${event.start ?? '시간 미정'}  ${event.title}`), el('p', 'plan-sub', minutesText(event.min)));
  if (event.memo !== other.memo) card.append(el('p', 'plan-memo', event.memo || '메모 없음'));
  return card;
}

function showConflict(dialog, latest, changes, back) {
  accept(latest);
  const removing = changes.gone === true;
  if (removing && latest.gone) {
    dialog.close();
    return;
  }
  const name = NAMES[latest.by];
  const wanted = latest.gone ? { ...changes, gone: false } : changes;
  const mine = { ...latest, ...wanted };
  const alert = alertLine();
  const keep = latest.gone ? '지운 그대로 두기' : `${name} 내용 그대로 두기`;
  fill(dialog, latest.gone ? `방금 ${name}가 지웠어요` : `방금 ${name}가 먼저 고쳤어요`, back,
    el('p', 'plan-sub', '어느 쪽으로 저장할지 골라 주세요.'),
    versionCard(`${name}가 고친 내용`, latest, mine),
    versionCard('내가 고친 내용', mine, latest),
    alert,
    button('btn key plan-wide', removing ? '그래도 지우기' : '내 내용으로 저장', () =>
      save(dialog, alert, () => change(latest, wanted), newer => showConflict(dialog, newer, changes, back))),
    button('btn plan-wide', keep, () => dialog.close()));
}

async function restore() {
  const event = removed;
  removed = null;
  try {
    accept(await change(event, { gone: false }));
  } catch (error) {
    if (error.status === 401) {
      askLogin();
      return;
    }
    if (error.event) accept(error.event);
    problem = error.message;
    draw();
  }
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
  if (day && removed) {
    const bar = el('div', 'plan-problem', el('p', '', '일정을 지웠어요'), button('btn', '되돌리기', restore));
    bar.setAttribute('role', 'status');
    notice.push(bar);
  }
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
    sheet?.close();
    closeToast();
    removed = null;
    lastDay = openDay() ?? lastDay;
    if (!isOpen()) {
      waiting = null;
      wasOpen = false;
      return;
    }
    // 캘린더에서 고치면 달라질 수 있어서 장소 상세에 남은 메모를 지웁니다.
    document.querySelector('.plan-note')?.remove();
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

document.addEventListener('place-open', ({ detail: { id, slot } }) => {
  const place = window.app?.place(id);
  if (!place) return;
  const add = button('btn', '일정에 추가', () => addFromPlace(place, add));
  add.setAttribute('aria-label', `${place.k} 일정에 추가`);
  slot.replaceChildren(add);
  if (opened?.place === id) {
    const head = slot.closest('#detail')?.querySelector('.dh');
    if (head) head.after(drawNote(opened));
    else slot.parentElement.before(drawNote(opened));
  }
});

if (window.app) start();
else document.addEventListener('app-ready', start, { once: true });
