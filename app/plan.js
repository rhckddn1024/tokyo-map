import { addEvent, editEvent, getPlan, groupFavs, keepShots, keptShot, offlineSince, photoUrl, saveShots } from './api.js';
import { attachBox } from './attach.js';
import { gate, group, groupSwitch, loadMe, me, onMe, pageHead, person, signedOut } from './me.js';
import { SLOTS, makeCourse, walkMinutes } from './course.js';
import { bestOrder, travel, walkThrough } from './route.js';
import { meters } from './stay.js';
import { loadWeather, weatherText } from './weather.js';
import { alertLine, button, face, iconButton, closeSheet, closeToast, currentSheet, dateText, el, field, fill, icon, link, minutesText, openSheet, run, segment, setBusy, shift, showToast, clock, today, utc } from './ui.js';

export const FIRST_DAY = '2027-01-07';
export const LAST_DAY = '2027-02-06';
const WEEK = '일월화수목금토';
const KINDS = { food: '맛집', cafe: '카페·빵집', bath: '온천·사우나', see: '볼거리', play: '놀거리', shop: '쇼핑', conv: '편의점', mart: '마트', drug: '약국·드럭스토어' };
const LENGTHS = [30, 60, 90, 120, 180];
const FIELDS = ['title', 'date', 'start', 'min', 'place', 'lat', 'lng', 'memo'];
const POLL = 20_000;
const HOLD = 500;

const root = document.getElementById('plan');
let plan = null;
let planOf = null;
let problem = '';
let removed = null;
let lastDay = FIRST_DAY;
let waiting = null;
let opened = null;
let turn = 0;

const inTrip = date => date >= FIRST_DAY && date <= LAST_DAY;

const eventsOn = date => plan.events
  .filter(event => !event.gone && event.date === date)
  .sort((a, b) => (a.start ?? '99').localeCompare(b.start ?? '99') || a.id.localeCompare(b.id));

const isOpen = () => /^#plan(\/|$)/.test(location.hash);

function openDay() {
  const date = /^#plan\/(\d{4}-\d\d-\d\d)$/.exec(location.hash)?.[1];
  return date && inTrip(date) ? date : null;
}

const VIEW = 'stay-plan-view';
const listView = () => { try { return localStorage.getItem(VIEW) === 'list'; } catch { return false; } };
const viewPicker = () => segment('캘린더 보기', [['', '달력'], ['list', '목록']], listView() ? 'list' : '', key => {
  try { localStorage.setItem(VIEW, key); } catch { /* 저장하지 못하면 다음에 달력으로 열립니다. */ }
  draw();
});

// 일정이 있는 날만 차례로 보여 줍니다. 지난 날은 접어 둡니다.
function drawAgenda() {
  const days = [];
  for (let date = FIRST_DAY; date <= LAST_DAY; date = shift(date, 1)) if (eventsOn(date).length) days.push(date);
  const head = [pageHead('캘린더', groupSwitch()), viewPicker()];
  if (!days.length) return [...head, el('div', 'blank', el('h2', '', '아직 일정이 없어요'), el('p', 'sub', '달력에서 날짜를 누르거나, 지도에서 가고 싶은 곳을 열고 "일정에 추가"를 눌러 보세요.'))];
  const drawOne = date => el('li', date === today() ? 'now' : '', link('agenda-day', `#plan/${date}`, el('b', '', dateText(date)), date === today() && el('span', '', '오늘'), el('small', '', weatherText(date)), icon('next')),
    el('ul', '', ...eventsOn(date).map(event => {
      const closed = closedText(event);
      const row = button('agenda-row', '', () => (located(event) ? openEventPlace(event) : openInfo(event)));
      row.style.setProperty('--c', `var(--line-${person(event.owner).color})`);
      row.append(el('time', '', event.start ?? '미정'), el('span', '', event.title, closed && el('small', 'plan-closed', closed)));
      return el('li', '', row);
    })));
  const past = days.filter(date => date < today());
  const list = el('ol', 'agenda', ...days.filter(date => date >= today()).map(drawOne));
  const more = past.length > 0 && button('btn agenda-more', `지난 일정 ${past.length}일 보기`, () => { list.prepend(...past.map(drawOne)); more.remove(); });
  return [...head, bookingButton(), more, list, el('div', 'plan-add', button('btn wide', '전체 일정 보내기', () => shareDays(days)))].filter(Boolean);
}

// 한 달씩 보여 줍니다. 날짜를 누르면 아래에 그날 일정이 크게 나옵니다.
const MONTHS = ['2027-01', '2027-02'];
let chosen = null;
let month = null;
const startDay = () => { const now = today(); if (inTrip(now)) return now; for (let date = FIRST_DAY; date <= LAST_DAY; date = shift(date, 1)) if (eventsOn(date).length) return date; return FIRST_DAY; };
function setMonth(next) {
  if (!MONTHS.includes(next)) return false;
  month = next;
  if (chosen.slice(0, 7) !== month) chosen = month === MONTHS[0] ? (inTrip(today()) && today().startsWith(month) ? today() : FIRST_DAY) : `${month}-01`;
  draw();
  return true;
}

function drawCalendar() {
  chosen ??= startDay();
  month ??= chosen.slice(0, 7);
  const at = MONTHS.indexOf(month);
  const turn = (name, label, to) => { const node = iconButton(name, label, () => setMonth(MONTHS[to])); node.disabled = !MONTHS[to]; return node; };
  const bar = el('div', 'month-bar', turn('back', '이전 달', at - 1), el('h2', '', `${Number(month.slice(5))}월`, el('small', '', month.slice(0, 4) + '년')), turn('next', '다음 달', at + 1));

  const week = el('div', 'plan-week');
  week.setAttribute('aria-hidden', 'true');
  week.append(...[...WEEK].map(day => el('span', '', day)));

  const grid = el('div', 'plan-grid');
  const first = `${month}-01`;
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  for (let i = 0; i < utc(first).getUTCDay(); i++) grid.append(el('span', 'plan-out'));
  for (let i = 0; i < length; i++) {
    const date = shift(first, i);
    const number = el('span', 'plan-day', String(i + 1));
    if (!inTrip(date)) {
      const cell = el('span', 'plan-out', number);
      cell.setAttribute('aria-hidden', 'true');
      grid.append(cell);
      continue;
    }
    const events = eventsOn(date);
    const cell = button([date === today() && 'now', date === chosen && 'on', events.length && 'has'].filter(Boolean).join(' '), '', () => { chosen = date; draw(); root.querySelector('.day-box')?.scrollIntoView({ block: 'end', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); });
    cell.append(number);
    cell.setAttribute('aria-label', `${dateText(date)}, ${events.length ? `일정 ${events.length}개` : '일정 없음'}`);
    cell.setAttribute('aria-pressed', date === chosen);
    // 일정이 두 개까지면 이름을 두 줄로, 더 많으면 한 줄씩 보여 줍니다.
    for (const event of events.slice(0, events.length > 3 ? 2 : 3)) {
      const mark = el('span', `plan-chip${events.length < 3 ? ' two' : ''}`, event.title);
      mark.classList.add(kindOf(event));
      cell.append(mark);
    }
    if (events.length > 3) cell.append(el('span', 'plan-more', `+${events.length - 2}개`));
    grid.append(cell);
  }
  return [pageHead('캘린더', groupSwitch()), viewPicker(), bar, week, grid, drawChosen(), courseRow(), bookingButton()].filter(Boolean);
}

const kindOf = event => (event.place && window.app.place(event.place)?.c) || 'etc';
function drawChosen() {
  const events = eventsOn(chosen);
  const sky = weatherText(chosen);
  const rows = events.map(event => {
    const closed = closedText(event);
    const row = button('day-row', '', () => (located(event) ? openEventPlace(event) : openInfo(event)));
    const who = person(event.owner);
    row.classList.add(kindOf(event));
    row.append(el('time', '', event.start ?? '미정'), el('span', '', el('b', '', event.title), el('small', '', `${event.start ? `${inClock(Math.min(endOf(event), 24 * 60 - 1))}까지, ` : ''}${who.name} 추가`), closed && el('small', 'plan-closed', closed)));
    return el('li', '', row, drawShots(event));
  });
  return el('section', 'day-box', el('h2', '', dateText(chosen), chosen === today() && el('em', '', '오늘')), sky && el('p', 'sub', sky),
    rows.length ? el('ul', '', ...rows) : el('p', 'day-none', '아직 일정이 없어요.'),
    el('div', 'day-acts', link('btn', `#plan/${chosen}`, rows.length ? '하루 일정 자세히' : '코스 짜기'), button('btn key', '일정 추가', () => openForm(null, { date: chosen }))));
}

function onHold(node, action) {
  let timer = 0;
  let held = false;
  let from = null;
  const cancel = () => clearTimeout(timer);
  const run = () => {
    cancel();
    if (currentSheet() || !node.isConnected) return;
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
  if (event.place) window.app.openPlace(event.place);
  else window.app.openSpot({ lat: event.lat, lng: event.lng, name: event.title });
  opened = null;
}

/* 일정에 붙인 사진. 예약 확인 화면처럼 현장에서 보여 줄 것을 넣어 둡니다. */
const shotsOf = event => plan?.shots?.[event.id] ?? [];
function drawShots(event) {
  const shots = shotsOf(event);
  return shots.length > 0 && el('div', 'plan-shots', ...shots.map(({ id, user }, i) => {
    const image = Object.assign(el('img'), { src: photoUrl(id), alt: '', loading: 'lazy' });
    image.addEventListener('error', async () => { const kept = await keptShot(id); if (kept) image.src = kept; }, { once: true });
    const node = button('', '', () => window.app.showPhoto(image.src));
    node.setAttribute('aria-label', `${person(user).name}님이 넣은 사진 ${i + 1} 크게 보기`);
    node.append(image);
    return node;
  }));
}
// 내가 넣은 사진만 바꿉니다. 다른 사람이 넣은 사진은 그대로 남습니다.
const shotBox = event => attachBox({ photos: shotsOf(event).filter(one => one.user === me.user.id).map(one => one.id), places: [] }, true, false, 2200);
async function keepBox(event, box) {
  if (!box.changed()) return;
  await saveShots(group().id, event.id, box.value().photos);
}
function openShots(event) {
  const dialog = openSheet();
  const alert = alertLine();
  const box = shotBox(event);
  const keep = button('btn key wide', '저장', () => {
    if (box.waiting()) { alert.textContent = '사진을 올리는 중이에요. 잠시만 기다려 주세요'; return; }
    run(dialog, alert, async () => { await keepBox(event, box); await load(); dialog.close(); });
  });
  fill(dialog, `${event.title} 사진`, () => dialog.close(), el('p', 'sub', '예약 확인 화면이나 표를 넣어 두세요. 그룹 사람 모두가 볼 수 있고, 인터넷이 없어도 열려요.'), box.strip, box.tools, alert, keep);
}

/* AI 비서 앱 피클에 예약을 부탁합니다. 공개된 연동 방법이 없어서 부탁할 글을 만들어 복사하고 앱을 엽니다. */
const PICKLE = /iPhone|iPad/.test(navigator.userAgent) ? 'https://apps.apple.com/app/id6795790129' : 'https://play.google.com/store/apps/details?id=com.pickle.client';
function openPickle(place, when = {}) {
  const dialog = openSheet();
  const days = [];
  for (let day = today() > FIRST_DAY ? today() : FIRST_DAY; day <= LAST_DAY; day = shift(day, 1)) days.push([day, dateText(day)]);
  const date = select('date', days, when.date ?? lastDay);
  const start = select('start', timeOptions(when.start ?? '18:00').slice(1), when.start ?? '18:00');
  const many = select('many', Array.from({ length: 10 }, (_, i) => [String(i + 1), `${i + 1}명`]), String(Math.min(10, Math.max(2, group()?.members.length ?? 2))));
  const text = Object.assign(el('textarea', 'input area pickle-text'), { rows: 8 });
  const write = () => {
    const [, month, day] = date.value.split('-').map(Number);
    text.value = [`도쿄에 있는 가게 예약을 부탁해.`, `가게: ${place.j || place.k} (${place.k})`, place.a && `주소: ${place.a}`, `날짜: 2027년 ${month}월 ${day}일, 일본 시간 ${start.value}`, `인원: ${many.value}명`, place.bk && `예약 페이지: ${place.bk[0]}`,
      '인터넷으로 예약이 안 되면 가게에 일본어로 전화해 줘. 그 시간이 안 되면 바로 예약하지 말고 가능한 시간부터 알려 줘. 예약금이나 취소 수수료가 있으면 먼저 물어봐 줘. 예약이 되면 예약 번호와 확인 화면을 보내 줘.'].filter(Boolean).join('\n');
  };
  for (const node of [date, start, many]) node.addEventListener('change', write);
  write();
  const alert = alertLine();
  const go = button('btn key wide', '복사하고 피클 열기', async () => {
    try { await navigator.clipboard.writeText(text.value); } catch {
      text.select();
      if (!document.execCommand('copy')) { alert.textContent = '복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요'; return; }
    }
    showToast('복사했어요. 피클 대화창에 붙여 넣어 주세요');
    dialog.close();
    Object.assign(link('', PICKLE), { target: '_blank', rel: 'noopener' }).click();
  });
  fill(dialog, '피클에 예약 부탁', () => dialog.close(), el('p', 'sub', '전화로만 예약받는 일본 가게에도 일본어로 대신 전화해 주는 AI 앱이에요. 아래 글을 피클 대화창에 붙여 넣으면 돼요.'),
    el('div', 'pair', field('날짜', date), field('시각', start)), field('인원', many), field('보낼 글', text), alert, go);
}

function openInfo(event) {
  const dialog = openSheet();
  const rows = [
    ['날짜', dateText(event.date)],
    ['시작 시각', event.start ?? '시간 미정'],
    ['소요 시간', minutesText(event.min)],
    ['추가한 사람', person(event.owner).name],
  ];
  if (event.memo) rows.push(['메모', event.memo]);
  fill(dialog, event.title, () => dialog.close(),
    el('dl', 'plan-info', ...rows.flatMap(([name, value]) => [el('dt', '', name), el('dd', '', value)])), drawShots(event), button('btn wide', shotsOf(event).length ? '사진 추가·빼기' : '예약 확인 사진 넣기', () => openShots(event)));
}

function drawNote(event) {
  const note = el('div', 'plan-note',
    el('p', 'plan-version-who', `${dateText(event.date)} ${event.start ?? '시간 미정'}, ${minutesText(event.min)}`));
  if (event.memo) note.append(el('p', 'plan-note-memo', event.memo));
  note.append(...[drawShots(event), button('text', shotsOf(event).length ? '사진 추가·빼기' : '예약 확인 사진 넣기', () => openShots(event))].filter(Boolean));
  return note;
}

const endOf = event => {
  const [hour, min] = event.start.split(':').map(Number);
  return hour * 60 + min + event.min;
};

// 고른 시각에 가게가 닫혀 있으면 알려 줍니다. 영업시간을 모르면 빈칸입니다.
function closedText({ place, date, start, min }) {
  const hours = place && window.app.place(place)?.h;
  if (!hours || !globalThis.openAt || !date) return '';
  const [hour, minute] = (start ?? '12:00').split(':').map(Number);
  const now = globalThis.openAt(hours, date, hour * 60 + minute);
  if (!now || now.all) return '';
  if (now.shut) return '임시 휴업 중이에요';
  if (now.closed) return `${dateText(date)}은 휴무예요`;
  if (!start) return '';
  if (now.open) return now.left < min ? `${now.till}에 문을 닫아요` : '';
  return now.next ? `${now.next}에 열어요` : '이 시각에는 영업이 끝나요';
}

// 표를 미리 사거나 예약해야 하는 곳
const booking = place => {
  const text = place ? `${place.o} / ${place.h} / ${place.p}`.replace(/카페는 예약이 필요/g, '') : '';
  if (/예매[가를]? ?(꼭 )?필요|예매 필수|온라인으로 예매/.test(text)) return '예매가 필요해요';
  if (/예약이? ?(꼭 )?필요|예약이? 필수|예약제|예약하고 가세요/.test(text)) return '예약이 필요해요';
  if (/매진|미리 예매|예매 (평일 |성인 )?\d/.test(text)) return '미리 예매하는 게 좋아요';
  return /예약하세요|예약하고 가는 게/.test(text) ? '미리 예약하는 게 좋아요' : '';
};

/* 예약할 곳: 남은 일정 가운데 예약이나 예매가 필요한 곳을 모읍니다. 마친 표시는 일정 메모에 적어서 그룹 모두가 봅니다. */
const DONE = '예약 완료';
const booked = event => event.memo.split('\n').includes(DONE);
const toBook = () => plan.events
  .filter(event => !event.gone && event.date >= today() && booking(event.place && window.app.place(event.place)))
  .sort((a, b) => (a.date + (a.start ?? '')).localeCompare(b.date + (b.start ?? '')));
const courseRow = () => link('home-row', '#course', icon('walk'), el('span', '', el('b', '', '여행 코스'), el('small', '', '갈 곳을 묶어 두고 원하는 날에 한 번에 넣기')), icon('next'));

function bookingButton() {
  const list = toBook();
  if (!list.length) return null;
  const left = list.filter(event => !booked(event)).length;
  return el('div', 'plan-book', button('btn wide', left ? `예약할 곳 ${left}곳` : `예약 ${list.length}곳 모두 완료`, openBookings));
}
function openBookings() {
  const dialog = openSheet();
  const list = el('ol', 'order course');
  const alert = alertLine();
  const show = () => list.replaceChildren(...toBook().map(event => {
    const place = window.app.place(event.place);
    const done = booked(event);
    const name = button('book-name', '', () => { dialog.close(); openEventPlace(event); });
    name.append(el('b', '', event.title), el('small', '', `${dateText(event.date)} ${event.start ?? '시간 미정'}`), el('small', done ? '' : 'plan-closed', done ? DONE : booking(place)));
    const mark = button(done ? 'btn' : 'btn key', done ? '취소' : '예약했어요', () => run(dialog, alert, async () => {
      const memo = done ? event.memo.split('\n').filter(line => line !== DONE).join('\n') : [event.memo, DONE].filter(Boolean).join('\n');
      const saved = await change(event, { memo });
      accept(saved);
      show();
      if (!done && !shotsOf(saved).length) showToast('예약 확인 화면을 넣어 둘까요?', button('text', '사진 넣기', () => openShots(saved)));
    }));
    mark.setAttribute('aria-label', `${event.title} ${done ? '예약 완료 취소' : '예약했어요'}`);
    const go = place.bk && Object.assign(link('btn', place.bk[0], '예약 페이지'), { target: '_blank', rel: 'noopener' });
    const ask = !done && button('btn', '피클에 부탁', () => openPickle(place, event));
    return el('li', '', name, el('div', 'book-acts', !done && go, ask, mark));
  }));
  show();
  fill(dialog, '예약할 곳', () => dialog.close(), el('p', 'sub', '예약 페이지에서 직접 하거나 피클에 맡기고, 끝나면 표시해 두세요. 확인 화면을 사진으로 넣으면 그룹 사람 모두가 볼 수 있어요.'), list, alert);
}

function drawEvent(event, clash) {
  const place = event.place && window.app.place(event.place);
  const mark = el('i', `plan-stop ${place?.c ?? ''}`);
  if (place) {
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', KINDS[place.c]);
    mark.append(icon(place.c));
  } else if (located(event)) mark.append(icon('map'));
  const who = person(event.owner);
  const body = el('span', 'plan-body', el('b', '', event.title), el('small', '', `${minutesText(event.min)}${clash ? ', 앞 일정과 시간이 겹쳐요' : ''}`));
  const closed = closedText(event);
  if (closed) body.append(el('span', 'plan-closed', icon('warn'), closed));
  if (place && booking(place) && !booked(event)) body.append(el('span', 'plan-closed', icon('warn'), booking(place)));
  if (event.memo) body.append(el('span', 'plan-memo', event.memo));
  body.append(el('span', 'plan-by', face(who, 'tiny'), `${who.name} 추가`));
  const row = button('plan-row', '', () => (located(event) ? openEventPlace(event) : openInfo(event)));
  onHold(row, () => openForm(event));
  row.append(el('time', '', event.start ?? ''), mark, body);
  const edit = button('sq', '', () => openForm(event));
  edit.setAttribute('aria-label', `${event.title} 수정`);
  edit.append(icon('pen'));
  const shots = drawShots(event);
  return el('li', `${clash ? 'clash' : ''}${shots ? ' with-shots' : ''}`.trim(), row, edit, shots);
}

const located = event => Boolean(event.place ? window.app.place(event.place) : event.lat !== null && event.lat !== undefined);

// 그날 일정을 지도에 번호 순서로 보여 줍니다.
function showOnMap(date) {
  const stops = eventsOn(date).filter(located).map(event => {
    const [lat, lng] = event.place ? window.app.place(event.place).g : [event.lat, event.lng];
    return { lat, lng, title: event.title, start: event.start, open: () => openEventPlace(event) };
  });
  location.hash = '';
  window.app.showDay({ title: dateText(date), stops, back: () => { location.hash = `#plan/${date}`; } });
}

const pointOf = event => {
  if (!located(event)) return null;
  const [lat, lng] = event.place ? window.app.place(event.place).g : [event.lat, event.lng];
  return { lat, lng };
};
// 앞뒤 일정 사이 이동. 직선거리에 1.3을 곱하고 1분에 75m를 걷는 것으로 계산합니다.
// label을 주면 걸리는 시간(분)과 이동 방법을 받아 문구를 만듭니다.
function drawMove(before, after, label) {
  const [a, b] = [before, after].map(pointOf);
  const far = a && b ? meters(a, b) * 1.3 : 0;
  if (far < 60) return null;
  const walk = Math.max(1, Math.round(far / 75));
  const way = walk > 15 && globalThis.rail?.route([a.lat, a.lng], [b.lat, b.lng]);
  const hash = location.hash;
  const node = button('plan-move', '', () => window.app.openWay({ from: { g: [a.lat, a.lng], name: before.title }, to: { g: [b.lat, b.lng], name: after.title }, back: () => { location.hash = hash; } }));
  const names = way ? [...new Set(way.rides.map(one => one.name.replace(/ \(.*/, '')))] : [];
  node.append(way ? label?.(way.min, '전철') ?? `전철 약 ${way.min}분, ${names[0]}${names.length > 1 ? `, 갈아타기 ${way.rides.length - 1}번` : ''}` : label?.(walk, '걸어서') ?? `걸어서 약 ${walk}분`, icon('next'));
  return el('li', 'move', node);
}

// 앞 일정이 끝나는 시각에 근처에서 여는 곳을 추천합니다. 누르면 그 시각으로 일정을 추가하는 창이 열립니다.
const SUGGEST = [['food', '맛집', 60], ['cafe', '카페·빵집', 60], ['see', '볼거리', 60], ['play', '놀거리', 90], ['shop', '쇼핑', 60]];
const AROUND = 1000;
function openSuggest(event) {
  const from = pointOf(event);
  const at = Math.ceil((endOf(event) + 10) / 15) * 15;
  const start = at < 24 * 60 ? `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}` : null;
  const used = new Set(plan.events.filter(other => !other.gone).map(other => other.place));
  const near = window.app.all().filter(place => !used.has(place.id)).map(place => ({ place, far: meters(from, { lat: place.g[0], lng: place.g[1] }) * 1.3 }))
    .filter(({ place, far }) => far <= AROUND && !closedText({ place: place.id, date: event.date, start, min: 30 }))
    .sort((a, b) => (b.place.gs || 0) - (a.place.gs || 0) || a.far - b.far);
  const dialog = openSheet();
  const list = el('ul', 'fav-pick');
  const kinds = SUGGEST.filter(([kind]) => near.some(({ place }) => place.c === kind));
  const show = kind => {
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', tab.dataset.kind === kind);
    const min = SUGGEST.find(([name]) => name === kind)[2];
    list.replaceChildren(...near.filter(({ place }) => place.c === kind).slice(0, 15).map(({ place, far }) => {
      const node = button('spot', '', () => openForm(null, { date: event.date, start, min, title: place.k, place: place.id }));
      node.append(el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k),
        el('small', '', [place.gs && `★ ${place.gs.toFixed(1)}`, `걸어서 ${Math.max(1, Math.round(far / 75))}분`, place.w].filter(Boolean).join(', '))), icon('plus'));
      return el('li', '', node);
    }));
  };
  const tabs = el('div', 'choices', ...kinds.map(([kind, name]) => { const tab = button('', name, () => show(kind)); tab.dataset.kind = kind; return tab; }));
  fill(dialog, '다음에 갈 만한 곳', () => dialog.close(),
    el('p', 'sub', `${placeText(event) || event.title}에서 걸어서 15분 안쪽이에요.${start ? ` ${start}에 닫는 곳은 뺐지만, 영업시간을 모르는 곳은 가기 전에 확인하세요.` : ''}`),
    kinds.length ? tabs : el('p', '', '근처에 추천할 곳이 없어요.'), list);
  if (kinds.length) show(kinds[0][0]);
}

// 하루 일정을 글로 바꿔 카카오톡 같은 앱으로 보냅니다.
async function shareDays(days) {
  const text = days.map(date => [`${dateText(date)} 일정`, ...eventsOn(date).map(event => [event.start ?? '시간 미정', event.title, event.memo && `(${event.memo})`].filter(Boolean).join(' '))].join('\n')).join('\n\n');
  const url = `${location.origin}/#plan${days.length === 1 ? `/${days[0]}` : ''}`;
  if (navigator.share) return navigator.share({ text, url }).catch(() => {});
  await navigator.clipboard.writeText(`${text}\n${url}`);
  showToast('일정을 복사했어요');
}

/* 홈에 보이는 일정. 여행 전에는 일정이 있는 첫날을, 여행 중에는 오늘을 보여 줍니다. */
const tellHome = () => document.dispatchEvent(new Event('plan-change'));
export function homePlan() {
  if (me.state === 'out') return [el('section', 'home-part', el('h2', '', '오늘 일정'), el('p', 'sub', '로그인하면 가족과 함께 짠 일정이 여기에 보여요.'), link('btn key', '#group', '로그인'))];
  if (me.state === 'in' && !group()) return [el('section', 'home-part', el('h2', '', '오늘 일정'), el('p', 'sub', '그룹을 만들거나 가입하면 함께 짠 일정이 여기에 보여요.'), link('btn key', '#group', '그룹 시작하기'))];
  if (!ready()) return [];
  const now = today();
  const days = [...new Set(plan.events.filter(event => !event.gone && event.date >= now).map(event => event.date))].sort();
  const date = now >= FIRST_DAY ? now : days[0] ?? FIRST_DAY;
  const events = eventsOn(date);
  const name = date === now ? '오늘 일정' : `${dateText(date)} 일정`;
  const all = link('', `#plan/${date}`, '전체 보기');
  const head = el('div', 'home-title', el('h2', '', name), events.length > 0 && all);
  const clockNow = clock(Date.now());
  const minuteNow = inMinutes(clockNow);
  const over = event => date === now && event.start && endOf(event) <= minuteNow;
  const on = event => date === now && event.start && event.start <= clockNow && !over(event);
  const timed = events.filter(event => event.start);
  const rows = events.map(event => {
    const closed = closedText(event);
    const row = button(`home-event${over(event) ? ' over' : ''}`, '', () => (located(event) ? openEventPlace(event) : openInfo(event)));
    const place = event.place && window.app.place(event.place);
    const shot = place?.i?.[0]?.[0];
    const pic = shot ? Object.assign(el('img', 'home-pic'), { src: shot, alt: '', loading: 'lazy' }) : el('i', `home-pic ${place?.c ?? ''}`, icon(place?.c ?? 'calendar'));
    row.append(pic, el('span', '', el('b', '', event.title), el('small', '', [event.start ?? '시간 미정', minutesText(event.min)].join(', ')), closed && el('small', 'plan-closed', closed)));
    if (on(event)) row.append(el('em', '', '지금'));
    const before = event === timed[0] ? goOut(event) : event.start && event === timed.find(one => !over(one) && !on(one)) && drawMove(timed[timed.indexOf(event) - 1], event);
    return [before && !over(event) && before, el('li', '', row)];
  }).flat().filter(Boolean);
  const tomorrow = shift(date, 1);
  const next = date === now && inTrip(tomorrow) && eventsOn(tomorrow).length > 0 && link('home-row', `#plan/${tomorrow}`, icon('calendar'), el('span', '', el('b', '', '내일 일정'), el('small', '', eventsOn(tomorrow).map(event => event.title).join(', '))), icon('next'));
  const body = events.length ? el('ul', 'home-list', ...rows) : el('p', 'sub', '아직 일정이 없어요.');
  const acts = !events.length && inTrip(date) && el('div', 'plan-add', button('btn wide', '코스 짜기', () => openCourse(date)), button('btn key wide', '일정 추가', () => openForm(null, { date })));
  return [el('section', 'home-part', head, body, acts, next, bookingButton())];
}

/* 순서 정리: 왔다 갔다 하지 않게 하루 일정의 순서와 시각을 다시 짭니다. */
const inMinutes = start => Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
const inClock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const MOST = 8;
// 전철 길찾기로 구한 이동 시간. 같은 구간을 여러 번 계산하지 않게 기억해 둡니다.
const trips = new Map();
function trip(a, b) {
  if (!a || !b) return 0;
  const key = `${a}/${b}`;
  if (!trips.has(key)) trips.set(key, globalThis.rail?.route(a, b)?.min ?? travel(a, b));
  return trips.get(key);
}
function openOrder(date) {
  const events = eventsOn(date).filter(event => event.start);
  const dialog = openSheet();
  const alert = alertLine();
  const fixed = new Set(events.filter(event => !located(event)).map(event => event.id));
  const list = el('ol', 'order');
  const say = el('p', 'sub');
  const keep = button('btn key wide', '이 순서로 저장', () => run(dialog, alert, async () => {
    for (const { stop, start } of result.plan) {
      const event = stop.event;
      const latest = plan.events.find(one => one.id === event.id);
      if (inClock(start) !== event.start) accept(await change(latest, { start: inClock(start) }));
    }
    dialog.close();
    const back = button('text', '되돌리기', async () => {
      closeToast();
      for (const { id, start } of events) {
        const event = plan.events.find(one => one.id === id);
        if (event && !event.gone && event.start !== start) try { accept(await change(event, { start })); } catch (error) { showToast(error.message); return; }
      }
      showToast('원래 순서로 되돌렸어요');
    });
    showToast('일정 순서를 바꿨어요', back);
  }));
  let result = null;
  const home = window.app.home();
  const show = () => {
    const stops = events.map(event => {
      const spot = pointOf(event);
      const place = event.place && window.app.place(event.place);
      return { event, at: spot && [spot.lat, spot.lng], start: inMinutes(event.start), min: event.min, fixed: fixed.has(event.id), meal: place?.c === 'food',
        shut: start => start < 24 * 60 && Boolean(closedText({ place: event.place, date, start: inClock(start), min: 30 })) };
    });
    const now = walkThrough(stops, home, trip);
    result = bestOrder(stops, home, trip);
    const saved = Math.round(now.moving - result.moving);
    const moved = result.plan.some(({ stop, start }) => inClock(start) !== stop.event.start);
    const late = result.plan.at(-1);
    keep.disabled = !moved || late.start >= 24 * 60;
    say.textContent = saved >= 5 ? `이동 시간이 약 ${Math.round(now.moving)}분에서 ${Math.round(result.moving)}분으로 줄어요.` : moved ? '거리는 비슷하지만 이동 시간과 영업시간에 맞춰 시각을 고쳤어요.' : '지금 순서가 이동 거리가 가장 짧아요.';
    list.replaceChildren(...result.plan.map(({ stop, start }) => {
      const event = stop.event;
      const box = Object.assign(el('input'), { type: 'checkbox', checked: fixed.has(event.id), disabled: !located(event) });
      box.addEventListener('change', () => { if (box.checked) fixed.add(event.id); else fixed.delete(event.id); show(); });
      const was = inClock(start) !== event.start && `원래 ${event.start}`;
      const shut = stop.shut(start) && '영업시간 확인 필요';
      return el('li', '', el('time', '', inClock(start)), el('span', '', el('b', '', event.title), (was || shut) && el('small', '', [was, shut].filter(Boolean).join(', '))), el('label', '', box, '시간 고정'));
    }));
  };
  fill(dialog, '순서 정리', () => dialog.close(), say, list, el('p', 'sub', '예약한 일정은 시간 고정을 눌러 주세요. 이동 시간은 거리로 어림잡은 값이에요.'), alert, keep);
  show();
}

/* 코스 짜기: 동네만 고르면 그날 여는 곳으로 끼니와 볼거리를 채웁니다. */
const STARTS = [[10 * 60, '오전 10시부터'], [12 * 60, '낮 12시부터'], [15 * 60, '오후 3시부터']];
let lastHood = '';
function openCourse(date) {
  const dialog = openSheet();
  const alert = alertLine();
  const hoods = window.app.hoods();
  const busy = eventsOn(date).filter(event => event.start).map(event => [inMinutes(event.start), endOf(event)]);
  const taken = new Set(plan.events.filter(event => !event.gone).map(event => event.place));
  const liked = new Set(window.app.favs());
  const where = select('hood', hoods.map(hood => [hood.name, hood.name]), lastHood || hoods[0].name);
  const from = select('from', STARTS.map(([value, text]) => [String(value), text]), String(STARTS[0][0]));
  const list = el('ol', 'order course');
  const say = el('p', 'sub');
  const skip = new Map();
  let course = [];
  const open = (place, start, min) => {
    const now = place.h && globalThis.openAt?.(place.h, date, start);
    return now ? Boolean(now.all || (now.open && now.left >= min)) : null;
  };
  const keep = button('btn key wide', '', () => run(dialog, alert, async () => {
    const made = [];
    for (const { place, start, slot } of course) {
      const event = await create({ id: crypto.randomUUID(), date, start: inClock(start), min: slot.min, title: place.k, place: place.id, lat: null, lng: null, memo: '' });
      made.push(event.id);
      accept(event);
    }
    dialog.close();
    showToast(`일정 ${made.length}개를 넣었어요`, button('text', '되돌리기', async () => {
      closeToast();
      for (const id of made) {
        const event = plan.events.find(one => one.id === id);
        if (event && !event.gone) try { accept(await change(event, { gone: true })); } catch (error) { showToast(error.message); return; }
      }
      showToast('넣은 일정을 뺐어요');
    }));
  }));
  const show = () => {
    const hood = hoods.find(one => one.name === where.value);
    lastHood = hood.name;
    const slots = SLOTS.filter(slot => slot.at >= Number(from.value) && !busy.some(([a, b]) => slot.at < b && slot.at + slot.min > a));
    const places = window.app.all().filter(place => walkMinutes(hood.at, place.g) * 75 / 1.3 <= hood.far);
    course = makeCourse({ places, from: hood.at, slots, open, taken, skip, liked });
    keep.textContent = `일정 ${course.length}개 넣기`;
    keep.disabled = !course.length;
    say.textContent = course.length ? '그 시각에 여는 곳 중에서 별점이 높고 서로 가까운 곳을 골랐어요. 찜한 곳이 있으면 먼저 넣어요.' : '이 시간에 넣을 만한 곳이 없어요. 동네나 시작 시각을 바꿔 보세요.';
    list.replaceChildren(...course.map(({ place, start, walk, sure, slot }, i) => {
      const other = button('btn', '다른 곳', () => { if (!skip.has(slot.name)) skip.set(slot.name, new Set()); skip.get(slot.name).add(place.id); show(); });
      const facts = [place.tg?.[0], place.gs && `★ ${place.gs.toFixed(1)}`, /^(무료|[\d,~]+엔( 이하|대)?)/.exec(place.p)?.[0]].filter(Boolean).join(', ');
      return el('li', '', el('time', '', inClock(start)), el('span', '', el('b', '', place.k), el('small', '', facts), el('small', '', [i && `앞 장소에서 걸어서 ${Math.max(1, walk)}분`, !sure && '영업시간 확인 필요'].filter(Boolean).join(', ')), booking(place) && el('small', 'plan-closed', booking(place))), other);
    }));
  };
  where.addEventListener('change', () => { skip.clear(); show(); });
  from.addEventListener('change', show);
  fill(dialog, '코스 짜기', () => dialog.close(), el('div', 'pair', field('동네', where), field('시작', from)), say, list, alert, keep);
  show();
}

// 여행 코스에서 한꺼번에 넣기
export async function addStops(date, rows) {
  if (!ready()) await load();
  const made = [];
  for (const row of rows) {
    const event = await create({ id: crypto.randomUUID(), date, ...row });
    made.push(event.id);
    if (ready()) accept(event);
  }
  showToast(`일정 ${made.length}개를 넣었어요`, button('text', '되돌리기', async () => {
    closeToast();
    for (const id of made) {
      const event = plan.events.find(one => one.id === id);
      if (event && !event.gone) try { accept(await change(event, { gone: true })); } catch (error) { showToast(error.message); return; }
    }
    showToast('넣은 일정을 뺐어요');
  }));
}

// 첫 일정에 맞춰 숙소에서 나갈 시각과, 마지막 일정을 마치고 숙소에 도착할 시각. 나갈 때는 5분 여유를 둡니다.
const stay = () => ({ title: '숙소', lat: window.app.home()[0], lng: window.app.home()[1] });
const late = value => value >= 24 * 60 + 15;
const goOut = first => drawMove(stay(), first, (min, how) => { const at = Math.floor((inMinutes(first.start) - min - 5) / 5) * 5; return at >= 0 && `${inClock(at)} 숙소에서 출발, ${how} ${min}분`; });
const goBack = last => drawMove(last, stay(), (min, how) => { const at = Math.ceil((endOf(last) + min) / 5) * 5; return how === '전철' && late(at) ? `숙소까지 ${how} ${min}분, 막차 시간 확인` : `${inClock(at % (24 * 60))} 숙소 도착, ${how} ${min}분`; });

function drawDay(date, notice) {
  const back = link('sq', '#plan', icon('back'));
  back.setAttribute('aria-label', '캘린더로 돌아가기');
  const head = el('header', 'head sub-head', back, el('h1', '', dateText(date)));
  for (const [text, target, name] of [['전날', shift(date, -1), 'back'], ['다음 날', shift(date, 1), 'next']]) {
    if (!inTrip(target)) continue;
    const move = link('sq small', `#plan/${target}`, icon(name));
    move.setAttribute('aria-label', text);
    head.append(move);
  }
  const events = eventsOn(date);
  if (events.length) head.insertBefore(iconButton('share', '이날 일정 보내기', () => shareDays([date])), head.children[2] ?? null);
  const sky = weatherText(date);
  if (sky) notice = [...notice, el('p', 'plan-sky', sky, Object.assign(link('', 'https://open-meteo.com/', 'Open-Meteo'), { target: '_blank', rel: 'noopener' }))];
  const canOrder = events.filter(event => event.start && located(event)).length > 2 && events.filter(event => event.start).length <= MOST;
  const add = () => el('div', 'plan-add', events.some(located) && button('btn wide', '지도 보기', () => showOnMap(date)), canOrder ? button('btn wide', '순서 정리', () => openOrder(date)) : button('btn wide', '코스 짜기', () => openCourse(date)), button('btn key wide', '일정 추가', () => openForm(null, { date })));
  if (!events.length) {
    return [head, ...notice, el('div', 'blank', el('h2', '', '비어 있는 날이에요'), el('p', 'sub', '코스 짜기를 누르면 동네만 골라서 하루를 채울 수 있어요. 지도에서 장소를 열고 "일정에 추가"를 눌러도 돼요.')), add()];
  }
  const timed = events.filter(event => event.start);
  const loose = events.filter(event => !event.start);
  const parts = [head, ...notice];
  let end = 0;
  if (timed.length) {
    parts.push(el('ol', 'plan-line', ...timed.flatMap((event, i) => {
      const [hour, min] = event.start.split(':').map(Number);
      const clash = hour * 60 + min < end;
      end = Math.max(end, endOf(event));
      const next = timed[i + 1];
      const gap = (next ? Number(next.start.slice(0, 2)) * 60 + Number(next.start.slice(3)) : 23 * 60) - endOf(event);
      const idea = gap >= 90 && pointOf(event) && button('plan-move', '', () => openSuggest(event));
      if (idea) idea.append(icon('plus'), next ? `${minutesText(gap)} 비어 있어요. 근처 추천` : '다음에 갈 만한 곳');
      return [i > 0 ? drawMove(timed[i - 1], event) : goOut(event), drawEvent(event, clash), idea && el('li', 'move', idea), !next && goBack(event)].filter(Boolean);
    })));
  }
  if (loose.length) parts.push(el('h2', 'plan-loose', '시간 미정'), el('ul', 'plan-line loose', ...loose.map(event => drawEvent(event))));
  parts.push(add());
  return parts;
}

function accept(event) {
  if (!plan) return;
  plan.events = [...plan.events.filter(other => other.id !== event.id), event];
  draw();
  load();
  tellHome();
}

async function addFromPlace(where, trigger) {
  const draft = { date: lastDay, ...where };
  if (me.state === 'in' && group() && !ready()) {
    trigger.disabled = true;
    await load();
    trigger.disabled = false;
    if (isOpen() || !trigger.isConnected) return;
  }
  if (me.state !== 'in' || !group()) joinFirst(draft);
  else openForm(null, draft);
}

// 로그인하거나 그룹에 들어간 다음 쓰던 일정으로 돌아옵니다.
function joinFirst(draft) {
  waiting = draft;
  location.hash = '#plan';
}

function resume() {
  const draft = waiting;
  waiting = null;
  // 주소가 바뀔 때 열린 창을 닫으므로, 지도로 돌아간 다음에 엽니다.
  addEventListener('hashchange', () => openForm(null, draft), { once: true });
  if (draft.place) window.app.openPlace(draft.place);
  else window.app.openSpot(draft);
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
    if (!event.gone && !isOpen()) showToast(`${dateText(event.date)}에 넣었어요`, link('', `#plan/${event.date}`, '일정 보기'));
  } catch (error) {
    setBusy(dialog, false);
    if (error.status === 401) {
      closeSheet();
      signedOut();
      if (draft && !isOpen()) joinFirst(draft);
      else draw();
    } else if (error.status === 409 && error.event && dialog.isConnected) onConflict(error.event);
    else alert.textContent = error.message;
  }
}

const change = async (event, changes) => (await editEvent(group().id, event.id, { rev: event.rev, ...changes })).event;

const differences = (from, to) =>
  Object.fromEntries(FIELDS.filter(name => from[name] !== to[name]).map(name => [name, to[name]]));

// 응답만 끊긴 뒤 내용을 바꿔 다시 보내면 서버에는 처음 내용이 남아 있어서 차이를 이어서 저장합니다.
async function create(draft) {
  const { event } = await addEvent(group().id, draft);
  const left = differences(event, draft);
  return Object.keys(left).length ? change(event, left) : event;
}

function select(name, options, value) {
  const node = el('select', 'input');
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
  const group = el('fieldset', 'plan-lengths', el('legend', 'label', '소요 시간'));
  const minutes = el('input', 'input');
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

const placeText = spot => (spot.place ? window.app.place(spot.place)?.k : spot.lat != null && window.app.spotName(spot.lat, spot.lng)) || '';

// typed는 지도에 다녀오기 전에 적어 둔 내용입니다.
function openForm(event, draft, typed) {
  const base = event ?? { id: crypto.randomUUID(), start: null, min: 60, title: '', place: null, lat: null, lng: null, memo: '', ...draft };
  const shown = { ...base, ...typed };
  const spot = { place: shown.place, lat: shown.lat, lng: shown.lng };
  const dialog = openSheet();
  const alert = alertLine();
  const box = typed?.box ?? shotBox(base);

  const title = el('input', 'input');
  Object.assign(title, { name: 'title', value: shown.title, maxLength: 80, required: true, placeholder: '예: 점심 먹기', autocomplete: 'off' });
  const memo = el('textarea', 'input area');
  Object.assign(memo, { name: 'memo', value: shown.memo, maxLength: 500, placeholder: '예약 번호나 준비물을 적어요' });
  const days = [];
  for (let day = FIRST_DAY; day <= LAST_DAY; day = shift(day, 1)) days.push([day, dateText(day)]);

  const submit = el('button', 'btn key wide', event ? '저장' : '추가');
  submit.type = 'submit';
  const actions = el('div', 'actions', submit);
  const where = el('div', 'plan-where');
  const closed = el('p', 'plan-closed');
  closed.setAttribute('role', 'status');
  const read = () => {
    const data = new FormData(form);
    return {
      title: title.value.trim(),
      date: data.get('date'),
      start: data.get('start') || null,
      min: Number(data.get('length') === 'custom' ? data.get('minutes') : data.get('length')),
      ...spot,
      memo: memo.value,
      box,
    };
  };
  const pick = async () => {
    const now = read();
    const back = location.hash;
    dialog.close();
    const found = await window.app.pick();
    if (location.hash !== back) return;
    if (found) {
      const old = placeText(now);
      Object.assign(now, found.id ? { place: found.id, lat: null, lng: null } : { place: null, lat: found.lat, lng: found.lng });
      // 이름을 비워 두었거나 전에 고른 장소 이름 그대로면 새 장소 이름을 넣습니다.
      if (found.id && (!now.title || now.title === old)) now.title = window.app.place(found.id).k;
    }
    openForm(event, base, { ...now, min: now.min || base.min });
  };
  // 내 찜과 그룹 사람들의 찜에서 고릅니다. 고른 날 쉬는 곳은 표시합니다.
  const pickFav = async () => {
    const now = read();
    const list = el('ul', 'fav-pick');
    const back = () => { dialog.replaceChildren(); openForm(event, base, { ...now, min: now.min || base.min }); };
    const show = owners => {
      const ids = [...new Set([...window.app.favs(), ...Object.keys(owners)])].map(id => window.app.place(id)).filter(Boolean);
      const count = place => (owners[place.id] ?? []).length + (window.app.favs().includes(place.id) ? 1 : 0);
      list.replaceChildren(...ids.sort((a, b) => count(b) - count(a) || a.d - b.d).map(place => {
        const shut = closedText({ place: place.id, date: now.date, start: now.start, min: now.min || 60 });
        const who = (owners[place.id] ?? []).map(id => person(id).name);
        if (window.app.favs().includes(place.id)) who.unshift('나');
        const node = button('spot', '', () => {
          if (!now.title) now.title = place.k;
          Object.assign(now, { place: place.id, lat: null, lng: null });
          back();
        });
        node.append(el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k), el('small', '', shut || [place.tg?.[0], `${who.join(', ')} 찜`].filter(Boolean).join(', '))));
        return el('li', '', node);
      }));
      if (!ids.length) list.replaceChildren(el('li', 'sub', '찜한 곳이 없어요. 지도에서 하트를 눌러 두면 여기에 나와요.'));
    };
    fill(dialog, '찜에서 고르기', back, list);
    show({});
    try {
      const { favs } = await groupFavs(group().id);
      const owners = {};
      for (const { user, place } of favs) if (user !== me.user.id) (owners[place] ??= []).push(user);
      if (list.isConnected) show(owners);
    } catch { /* 내 찜만 보여 줍니다. */ }
  };
  const drawWhere = () => {
    const name = placeText(spot);
    where.replaceChildren(el('span', 'label', '장소'), name
      ? el('div', 'plan-spot', icon(window.app.place(spot.place)?.c ?? 'map'), el('b', '', name), button('text', '바꾸기', pick), iconButton('x', '장소 빼기', () => { Object.assign(spot, { place: null, lat: null, lng: null }); drawWhere(); drawClosed(); }))
      : el('div', 'pair', button('btn', '지도에서 고르기', pick), button('btn', '찜에서 고르기', pickFav)));
  };
  const form = el('form', '',
    field('일정 이름', title), where,
    el('div', 'pair',
      field('날짜', select('date', days, shown.date)),
      field('시작 시각', select('start', timeOptions(shown.start), shown.start ?? ''))),
    ...lengthField(shown.min), closed, field('메모', memo), el('div', 'plan-photo', el('span', 'label', '예약 확인 사진'), box.strip, box.tools), alert, actions);
  const drawClosed = () => {
    const text = closedText(read());
    closed.replaceChildren(...(text ? [icon('warn'), `${text}. 영업시간: ${window.app.place(spot.place).h}`] : []));
    closed.hidden = !text;
  };
  form.addEventListener('input', drawClosed);

  const show = () => fill(dialog, event ? '일정 수정' : '일정 추가', () => dialog.close(), form);
  const push = changes => save(dialog, alert, () => change(base, changes), latest => showConflict(dialog, latest, changes, show));
  if (event) actions.prepend(button('btn danger', '삭제', () => push({ gone: true })));

  form.addEventListener('submit', submitted => {
    submitted.preventDefault();
    const { box: photos, ...typedNow } = read();
    const next = { ...base, ...typedNow };
    if (photos.waiting()) { alert.textContent = '사진을 올리는 중이에요. 잠시만 기다려 주세요'; return; }
    const withPhotos = async event => { await keepBox(event, photos); return event; };
    if (!next.title) {
      alert.textContent = '일정 이름을 적어 주세요';
      return;
    }
    if (!event) {
      save(dialog, alert, async () => withPhotos(await create(next)), latest => showConflict(dialog, latest, differences(latest, next), show), next);
      return;
    }
    const changes = differences(base, next);
    if (Object.keys(changes).length) save(dialog, alert, async () => withPhotos(await change(base, changes)), latest => showConflict(dialog, latest, changes, show));
    else if (photos.changed()) save(dialog, alert, () => withPhotos(base), () => {});
    else dialog.close();
  });
  drawWhere();
  drawClosed();
  show();
}

function versionCard(label, event, other) {
  const card = el('div', 'plan-version', el('p', 'plan-version-who', label));
  if (event.gone) {
    card.append(el('p', 'plan-name', '일정을 지웠어요'));
    return card;
  }
  if (event.date !== other.date) card.append(el('p', 'sub', dateText(event.date)));
  card.append(el('p', 'plan-name', `${event.start ?? '시간 미정'}  ${event.title}`), el('p', 'sub', minutesText(event.min)));
  if (placeText(event) !== placeText(other)) card.append(el('p', 'sub', placeText(event) || '장소 없음'));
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
  const name = person(latest.by).name;
  const wanted = latest.gone ? { ...changes, gone: false } : changes;
  const mine = { ...latest, ...wanted };
  const alert = alertLine();
  const keep = latest.gone ? '지운 그대로 두기' : `${name} 님 내용 그대로 두기`;
  fill(dialog, latest.gone ? `방금 ${name} 님이 지웠어요` : `방금 ${name} 님이 먼저 고쳤어요`, back,
    el('p', 'sub', '어느 쪽으로 저장할지 골라 주세요.'),
    versionCard(`${name} 님이 고친 내용`, latest, mine),
    versionCard('내가 고친 내용', mine, latest),
    alert,
    button('btn key wide', removing ? '그래도 지우기' : '내 내용으로 저장', () =>
      save(dialog, alert, () => change(latest, wanted), newer => showConflict(dialog, newer, changes, back))),
    button('btn wide', keep, () => dialog.close()));
}

async function restore() {
  const event = removed;
  removed = null;
  try {
    accept(await change(event, { gone: false }));
  } catch (error) {
    if (error.status === 401) {
      signedOut();
      draw();
      return;
    }
    if (error.event) accept(error.event);
    problem = error.message;
    draw();
  }
}

const ready = () => plan && planOf === group()?.id;

function draw() {
  if (!isOpen()) return;
  const blocked = gate('일정을 같이 짜려면 로그인해 주세요.', { title: '캘린더', text: '그룹을 만들면 같은 캘린더에 일정을 넣고 함께 고칠 수 있어요.' });
  if (blocked) {
    root.replaceChildren(...blocked);
    return;
  }
  const notice = [];
  if (problem) {
    const bar = el('div', 'plan-problem', el('p', '', problem), button('btn', '다시 시도', load));
    bar.setAttribute('role', 'alert');
    notice.push(bar);
  }
  if (!ready()) {
    root.replaceChildren(...(problem ? notice : [el('div', 'loading', el('i'), el('i'), el('i'))]));
    return;
  }
  const day = openDay();
  if (day && removed) {
    const bar = el('div', 'plan-problem', el('p', '', '일정을 지웠어요'), button('btn', '되돌리기', restore));
    bar.setAttribute('role', 'status');
    notice.push(bar);
  }
  loadWeather(skyChanged);
  root.replaceChildren(...(day ? drawDay(day, notice) : [...notice, ...(listView() ? drawAgenda() : drawCalendar())]));
}

async function load() {
  const target = group()?.id;
  if (!target) return;
  const mine = ++turn;
  let next = null;
  let failed = '';
  try {
    next = await getPlan(target, ready() ? plan.rev : undefined);
  } catch (error) {
    if (mine !== turn) return;
    if (error.status === 401) {
      signedOut();
      draw();
      return;
    }
    failed = offlineSince() ? '' : error.message;
  }
  if (mine !== turn) return;
  const changed = next || failed !== problem;
  if (next) {
    [plan, planOf] = [next, target];
    if (!offlineSince()) keepShots(Object.values(next.shots ?? {}).flat().map(one => one.id));
  }
  problem = failed;
  if (changed) draw();
  if (changed) tellHome();
}

const refresh = () => {
  if (isOpen() && !document.hidden && me.state === 'in') load();
};

function skyChanged() {
  tellHome();
  draw();
}

function start() {
  let wasOpen = false;
  loadWeather(skyChanged);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadWeather(skyChanged); });
  const move = () => {
    closeSheet();
    closeToast();
    removed = null;
    lastDay = openDay() ?? lastDay;
    if (openDay()) { chosen = openDay(); month = chosen.slice(0, 7); }
    if (!isOpen()) {
      waiting = null;
      wasOpen = false;
      return;
    }
    // 캘린더에서 고치면 달라질 수 있어서 장소 상세에 남은 메모를 지웁니다.
    document.querySelector('.plan-note')?.remove();
    draw();
    root.scrollTop = 0;
    if (me.state === 'loading' || me.state === 'off') loadMe();
    else if (!wasOpen) refresh();
    wasOpen = true;
  };
  onMe(async () => {
    draw();
    tellHome();
    if (me.state !== 'in' || !group()) return;
    if (waiting && isOpen()) {
      await load();
      if (waiting && ready()) resume();
    } else load();
  });
  addEventListener('hashchange', move);
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, POLL);
  // 캘린더를 열지 않아도 지도에 다음 일정이 보이게 가끔 확인합니다.
  const peek = () => { if (!isOpen() && !document.hidden && me.state === 'in') load(); };
  document.addEventListener('visibilitychange', peek);
  setInterval(peek, 180_000);
  root.addEventListener('swipe', event => {
    if (!ready()) return;
    const { dir } = event.detail;
    const day = openDay();
    if (day) {
      const next = shift(day, dir);
      if (inTrip(next)) { event.preventDefault(); location.replace(`#plan/${next}`); }
    } else if (!listView() && MONTHS[MONTHS.indexOf(month) + dir]) { event.preventDefault(); setMonth(MONTHS[MONTHS.indexOf(month) + dir]); }
  });
  move();
}

document.addEventListener('place-open', ({ detail: { id, spot, slot } }) => {
  const place = id && window.app?.place(id);
  if (!place && !spot) return;
  const add = button('btn', '일정에 추가', () => addFromPlace(place ? { title: place.k, place: place.id } : { title: spot.name ?? '', lat: spot.lat, lng: spot.lng }, add));
  add.setAttribute('aria-label', `${place ? place.k : '이 위치를'} 일정에 추가`);
  slot.replaceChildren(add);
  if (place && (booking(place) || place.c === 'food')) {
    const ask = button('btn wide book-go', '피클에 예약 부탁', () => openPickle(place, opened && opened.place === id ? opened : undefined));
    const row = slot.parentElement;
    row.after(ask);
  }
  if (opened && (id ? opened.place === id : opened.lat === spot.lat && opened.lng === spot.lng)) {
    const head = slot.closest('#detail')?.querySelector('.dh');
    if (head) head.after(drawNote(opened));
    else slot.parentElement.before(drawNote(opened));
  }
});

export { start };
