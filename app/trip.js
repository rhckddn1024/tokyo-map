/* 여행 코스: 갈 곳을 순서대로 넣으면 도착하고 떠나는 시각과 이동 시간을 계산하고, 지도에 길을 그립니다.
   가족이 만든 코스는 그룹에 저장하고, 유튜버 코스는 courses.json에서 읽습니다. */
import { deletePost, getCourses, savePost } from './api.js';
import { SLOTS, makeCourse, walkMinutes } from './course.js';
import { gate, group, me, onMe, person } from './me.js';
import { FIRST_DAY, LAST_DAY, addStops } from './plan.js';
import { bestOrder, travel } from './route.js';
import { ago, alertLine, ask, button, dateText, el, face, field, fill, icon, iconButton, input, link, minutesText, NS, openSheet, run, segment, shift, showToast } from './ui.js';

const MOST = 15;
const root = document.getElementById('course');
const route = () => { const [, page = '', id = ''] = /^#course(?:\/([a-z]+))?(?:\/([\w-]+))?$/.exec(location.hash) ?? []; return { open: /^#course(\/|$)/.test(location.hash), page, id }; };
const go = hash => { location.hash = hash; };
let ours = null;
let of = null;
let stars = null;
let tab = 'ours';
let who = '';
let draft = null;
let problem = '';

const inMinutes = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
const inClock = value => `${value >= 1440 ? '다음 날 ' : ''}${String(Math.floor(value / 60) % 24).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const five = value => Math.ceil(value / 5) * 5;
const placeOf = stop => stop.id && window.app.place(stop.id);
const nameOf = stop => placeOf(stop)?.k ?? stop.name ?? '지도에서 지워진 곳';
const at = stop => placeOf(stop)?.g ?? (stop.lat === undefined ? null : [stop.lat, stop.lng]);
const openStop = stop => (placeOf(stop) ? window.app.openPlace(stop.id) : at(stop) && window.app.openSpot({ lat: stop.lat, lng: stop.lng, name: stop.name }));

/* 이동 시간. 먼저 거리로 어림잡아 보여 주고, 길찾기가 끝나면 실제 길로 바꿉니다. */
const ways = new Map();
const keyOf = (a, b) => `${a}/${b}`;
function rough(a, b) {
  if (!a || !b) return null;
  const walk = Math.max(1, Math.round(walkMinutes(a, b)));
  return walk <= 20 ? { kind: 'walk', min: walk } : { kind: 'train', min: globalThis.rail?.route(a, b)?.min ?? Math.round(travel(a, b)) };
}
const wayOf = (a, b) => (a && b ? ways.get(keyOf(a, b)) ?? rough(a, b) : null);
async function measure(stops) {
  const pairs = stops.slice(1).map((stop, i) => [at(stops[i]), at(stop)]).filter(([a, b]) => a && b && !ways.has(keyOf(a, b)));
  // 길을 못 찾은 구간도 기억합니다. 그러지 않으면 화면을 그릴 때마다 다시 찾습니다.
  const found = await Promise.all(pairs.map(async ([a, b]) => { const way = await window.app.way(a, b).catch(() => null); ways.set(keyOf(a, b), way); return Boolean(way); }));
  return found.includes(true);
}
export function schedule(course) {
  let time = inMinutes(course.start);
  return course.stops.map((stop, i) => {
    const way = i ? wayOf(at(course.stops[i - 1]), at(stop)) : null;
    const arrive = i ? five(time + (way?.min ?? 0)) : time;
    const from = stop.at ? Math.max(arrive, inMinutes(stop.at)) : arrive;
    time = from + stop.min;
    return { stop, way, from, to: time, wait: i ? from - arrive : 0 };
  });
}
const wayText = way => (way.kind === 'walk' ? `걸어서 ${way.min}분` : `전철 ${way.min}분${way.names?.length ? `, ${way.names.join(', ')}` : ''}`);
const spanText = rows => `${inClock(rows[0].from)}~${inClock(rows.at(-1).to)}`;

const colorOf = course => `var(--line-${course.who ? 1 : person(course.user ?? me.user?.id).color})`;
const kindOf = stop => placeOf(stop)?.c ?? '';
const shotOf = stop => placeOf(stop)?.i?.[0]?.[0];
const lineOf = (a, b) => wayOf(a, b)?.line ?? [a, b];

/* 코스 그림. 실제 이동하는 길을 노선도처럼 줄여 그리고, 번호마다 장소 종류의 색을 칠합니다. */
function art(course, width, height) {
  const points = course.stops.map(at);
  const node = (name, props) => { const one = document.createElementNS(NS, name); for (const [key, value] of Object.entries(props)) one.setAttribute(key, value); return one; };
  const svg = node('svg', { viewBox: `0 0 ${width} ${height}`, class: 'trip-art', 'aria-hidden': 'true' });
  const seen = points.filter(Boolean);
  if (!seen.length) return svg;
  const line = seen.slice(1).flatMap((point, i) => lineOf(seen[i], point));
  const all = [...seen, ...line];
  const wide = Math.cos(seen[0][0] * Math.PI / 180);
  const [x0, x1] = [Math.min(...all.map(one => one[1])) * wide, Math.max(...all.map(one => one[1])) * wide];
  const [y0, y1] = [Math.min(...all.map(one => one[0])), Math.max(...all.map(one => one[0]))];
  const pad = 24;
  const scale = Math.min((width - pad * 2) / Math.max(x1 - x0, 1e-4), (height - pad * 2) / Math.max(y1 - y0, 1e-4));
  const spot = ([lat, lng]) => [width / 2 + (lng * wide - (x0 + x1) / 2) * scale, height / 2 - (lat - (y0 + y1) / 2) * scale];
  const path = line.map((point, i) => `${i ? 'L' : 'M'}${spot(point).map(value => value.toFixed(1)).join(' ')}`).join('');
  if (path) svg.append(node('path', { d: path, class: 'edge' }), node('path', { d: path, class: 'way' }));
  course.stops.forEach((stop, i) => {
    if (!points[i]) return;
    const [x, y] = spot(points[i]);
    const dot = node('g', { class: `dot ${kindOf(stop)}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    const text = node('text', { 'text-anchor': 'middle', dy: '.35em' });
    text.textContent = i + 1;
    dot.append(node('circle', { r: 12 }), text);
    svg.append(dot);
  });
  return svg;
}

/* 지도에 보기 */
function showMap(course) {
  const rows = schedule(course).map((row, i) => ({ ...row, number: i + 1 })).filter(row => at(row.stop));
  if (!rows.length) return;
  const back = location.hash;
  const line = rows.slice(1).flatMap((row, i) => lineOf(at(rows[i].stop), at(row.stop)));
  const list = timeline(course, row => window.app.focus(at(row.stop)));
  const panel = el('div', 'trip-panel', facts(course), list);
  panel.style.setProperty('--line-color', colorOf(course));
  const pick = row => { const node = list.querySelectorAll('.trip-stop')[row.number - 1]; node.scrollIntoView({ block: 'center', behavior: 'smooth' }); for (const other of list.querySelectorAll('.trip-stop')) other.classList.toggle('on', other === node); };
  window.app.showDay({ title: course.title, panel, line, color: colorOf(course), back: () => go(back),
    stops: rows.map(row => ({ mark: el('span', `trip-pin ${kindOf(row.stop)}`, String(row.number)), title: nameOf(row.stop), lat: at(row.stop)[0], lng: at(row.stop)[1], open: () => pick(row) })) });
}

function facts(course) {
  const rows = schedule(course);
  const moving = rows.reduce((sum, row) => sum + (row.way?.min ?? 0), 0);
  return el('div', 'trip-facts', ...[['clock', spanText(rows)], ['walk', `이동 ${minutesText(moving) || '없음'}`], ['map', `${rows.length}곳`]].map(([name, text]) => el('span', '', icon(name), text)));
}

function timeline(course, onPick) {
  const list = el('ol', 'trip-line');
  schedule(course).forEach((row, i) => {
    if (row.way) {
      const [a, b] = [at(course.stops[i - 1]), at(row.stop)];
      const back = location.hash;
      const move = button('trip-move', '', () => window.app.openWay({ from: { g: a, name: nameOf(course.stops[i - 1]) }, to: { g: b, name: nameOf(row.stop) }, back: () => go(back) }));
      move.append(icon(row.way.kind === 'walk' ? 'walk' : 'turn'), wayText(row.way), icon('next'));
      list.append(el('li', 'move', move));
    }
    const place = placeOf(row.stop);
    const shot = shotOf(row.stop);
    const node = button(`trip-stop ${kindOf(row.stop)}`, '', () => onPick(row));
    node.append(el('i', 'trip-no', String(i + 1)),
      el('span', 'trip-text', el('span', 'trip-time', el('b', '', inClock(row.from)), `${inClock(row.to)}까지`), el('b', 'trip-what', nameOf(row.stop)),
        el('small', '', [place?.tg?.[0], `${minutesText(row.stop.min)} 머물기`, row.wait >= 15 && `${minutesText(row.wait)} 여유`].filter(Boolean).join(', ')), row.stop.note && el('small', 'trip-note', row.stop.note)),
      shot ? Object.assign(el('img'), { src: shot, alt: '', loading: 'lazy' }) : el('span', 'trip-pic', icon(place?.c ?? 'map')));
    list.append(el('li', '', node));
  });
  return list;
}

/* 목록 */
const makerOf = course => (course.who ? { name: course.who, color: 7 } : person(course.user));
const fromTube = course => Boolean(course.who);
function card(course) {
  const node = link('trip-card', `#course/view/${course.id}`);
  const shots = course.stops.map(shotOf).filter(Boolean).slice(0, course.stops.length > 1 ? 2 : 1);
  const many = course.stops.length > 1;
  const top = el('div', `trip-top-art${many && shots.length ? ' pair' : ''}`, many && art(course, shots.length ? 200 : 330, 132), shots.length > 0 && el('div', 'trip-shots', ...shots.map(src => Object.assign(el('img'), { src, alt: '', loading: 'lazy' }))));
  node.style.setProperty('--line-color', colorOf(course));
  node.append(many || shots.length ? top : '', el('b', '', course.title),
    el('p', '', course.stops.length > 1 ? course.stops.map(nameOf).join(' → ') : nameOf(course.stops[0])),
    el('small', '', fromTube(course) ? icon('video') : face(makerOf(course), 'tiny'), `${makerOf(course).name}${fromTube(course) ? '' : '님이 만듦'}`, course.stops.length > 1 && `, ${course.stops.length}곳`, course.stops.length > 1 && `, ${spanText(schedule(course))}`));
  return el('li', '', node);
}

function drawList() {
  // 그림의 길을 실제 길로 바꿉니다. 한 번 구한 길은 기억해 둡니다.
  const need = ((tab === 'tube' ? stars : ours) ?? []).filter(course => course.stops.length > 1).slice(0, 12);
  Promise.all(need.map(course => measure(course.stops))).then(list => { if (list.includes(true) && route().open && !route().page) draw(); });
  const names = [...new Set((stars ?? []).map(course => course.who))];
  const loading = () => el('div', 'loading', el('i'), el('i'), el('i'));
  let body;
  if (tab === 'tube') {
    const list = (stars ?? []).filter(course => !who || course.who === who);
    const pick = names.length > 1 && el('div', 'choices', ...['', ...names].map(name => { const node = button('', name || '전체', () => { who = name; draw(); }); node.setAttribute('aria-pressed', who === name); return node; }));
    const [days, spots] = [list.filter(course => course.stops.length > 1), list.filter(course => course.stops.length === 1)];
    body = !stars ? [loading()] : !list.length ? [el('div', 'blank', el('h2', '', '아직 정리한 영상이 없어요'))]
      : [pick, days.length > 0 && el('h2', 'trip-head', '하루 코스'), days.length > 0 && el('ul', 'trips', ...days.map(card)), spots.length > 0 && el('h2', 'trip-head', '한 곳만 나온 영상'), spots.length > 0 && el('ul', 'trips', ...spots.map(card))];
  } else {
    const blocked = gate('가족과 코스를 같이 보려면 로그인해 주세요.', { title: '여행 코스', text: '그룹을 만들면 내가 만든 코스를 가족도 볼 수 있어요.' });
    body = blocked ?? (!ours ? [problem ? el('p', 'alert bar', problem) : loading()] : [
      el('div', 'trip-new', button('btn key wide', '코스 만들기', () => { draft = blank(); go('#course/edit'); })),
      ours.length ? el('ul', 'trips', ...ours.map(card)) : el('div', 'blank', el('h2', '', '아직 만든 코스가 없어요'), el('p', 'sub', '갈 곳을 고르면 시간과 이동 방법을 계산해 줘요. 동네만 골라서 자동으로 채울 수도 있어요.')),
    ]);
  }
  return [el('header', 'head sub-head', iconButton('back', '뒤로', () => (history.length > 1 ? history.back() : go('#plan'))), el('h1', '', '여행 코스')),
    names.length > 0 && segment('코스 종류', [['ours', '우리 코스'], ['tube', '유튜버 코스']], tab, key => { tab = key; draw(); }), ...body].filter(Boolean);
}

/* 코스 하나 */
const lined = (course, node) => { node.style.setProperty('--line-color', colorOf(course)); return node; };
const hero = course => { const node = button('trip-hero', '', () => showMap(course)); node.setAttribute('aria-label', '코스를 지도에서 보기'); node.append(art(course, 390, 210), el('span', '', icon('map'), '지도에서 보기')); return lined(course, node); };
const find = id => [...(ours ?? []), ...(stars ?? [])].find(course => course.id === id);
const copyOf = course => ({ id: null, title: course.title, about: course.about ?? '', start: course.start, stops: course.stops.map(stop => ({ ...stop })) });
function openAddDay(course) {
  const dialog = openSheet();
  const alert = alertLine();
  const days = [];
  for (let day = FIRST_DAY; day <= LAST_DAY; day = shift(day, 1)) days.push(new Option(dateText(day), day));
  const pick = el('select', 'input', ...days);
  const rows = schedule(course);
  const over = rows.some(row => row.to > 1440);
  fill(dialog, '캘린더에 넣기', () => dialog.close(), el('p', 'sub', `${rows.length}곳을 ${spanText(rows)} 일정으로 넣어요. 넣은 뒤에 시간을 바꿀 수 있어요.`), field('날짜', pick), over && el('p', 'plan-closed', icon('warn'), '밤 12시를 넘겨요. 시간을 줄인 다음 넣어 주세요.'), alert,
    button('btn key wide', '넣기', () => !over && run(dialog, alert, async () => {
      await addStops(pick.value, rows.map(({ stop, from }) => ({ start: inClock(from), min: stop.min, title: nameOf(stop).slice(0, 80), ...(placeOf(stop) ? { place: stop.id, lat: null, lng: null } : { place: null, lat: at(stop)?.[0] ?? null, lng: at(stop)?.[1] ?? null }), memo: stop.note ?? '' })));
      dialog.close();
      go(`#plan/${pick.value}`);
    })));
}

function drawOne(course) {
  const mine = !fromTube(course) && course.user === me.user?.id;
  const many = course.stops.length > 1;
  measure(course.stops).then(changed => { if (changed && route().id === course.id) draw(); });
  const edit = () => { draft = { ...copyOf(course), id: course.id }; go('#course/edit'); };
  const copy = () => { draft = copyOf(course); go('#course/edit'); };
  return [
    el('header', 'head sub-head', iconButton('back', '목록으로', () => (history.length > 1 ? history.back() : go('#course'))), el('h1', '', fromTube(course) ? course.who : '여행 코스'), mine && button('text', '수정', edit)),
    many && hero(course),
    el('div', 'trip-page',
      el('h2', 'trip-title', course.title),
      el('p', 'trip-by', fromTube(course) ? icon('video') : face(makerOf(course), 'small'), fromTube(course) ? `${course.who}, ${Number(course.date.slice(0, 4))}년 ${Number(course.date.slice(5))}월 영상` : `${makerOf(course).name}님이 만듦, ${ago(course.made)}`),
      course.about && el('p', 'trip-about', course.about),
      course.url && Object.assign(link('btn wide', course.url, icon('video'), '유튜브에서 영상 보기'), { target: '_blank', rel: 'noopener' }),
      many && facts(course),
      lined(course, timeline(course, row => openStop(row.stop))),
      (many || fromTube(course)) && el('p', 'sub', fromTube(course) ? '영상에서 간 순서예요. 머무는 시간은 어림잡은 값이고, 가격은 영상이 올라온 때 기준이라 달라졌을 수 있어요.' : '이동 시간은 길찾기로 계산한 값이에요.'),
      el('div', 'trip-acts', button('btn key wide', '지도에서 보기', () => showMap(course)),
        me.state === 'in' && group() && button('btn wide', '캘린더에 넣기', () => openAddDay(course)),
        me.state === 'in' && group() && !mine && button('btn wide', '내 코스로 고쳐 쓰기', copy),
        mine && button('text danger center', '코스 삭제', () => ask('코스를 삭제할까요?', '캘린더에 넣은 일정은 그대로 남아요.', '삭제', async () => { await deletePost(of, course.id); await load(); go('#course'); })))),
  ].filter(Boolean);
}

/* 만들기와 고치기 */
const blank = () => ({ id: null, title: '', about: '', start: '10:00', stops: [] });
const STAY = { food: 60, cafe: 45, bath: 120, see: 60, play: 90, shop: 60, conv: 15, mart: 30, drug: 20 };
const addStop = found => {
  if (draft.stops.length >= MOST) { showToast(`한 코스에 ${MOST}곳까지 넣을 수 있어요`); return false; }
  const place = found.id && window.app.place(found.id);
  draft.stops.push(place ? { id: place.id, min: STAY[place.c] ?? 60, note: '' } : { name: found.name.slice(0, 40), lat: found.lat, lng: found.lng, min: 60, note: '' });
  return true;
};

function openPick() {
  const dialog = openSheet();
  const query = input({ type: 'search', placeholder: '장소 이름이나 메뉴 검색' });
  const list = el('ul', 'fav-pick');
  const say = el('p', 'label');
  const show = () => {
    const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const last = draft.stops.length && at(draft.stops.at(-1));
    const has = new Set(draft.stops.map(stop => stop.id));
    const favs = window.app.favs();
    let rows = window.app.all().filter(place => !has.has(place.id) && (words.length ? words.every(word => place.t.includes(word)) : favs.includes(place.id)));
    if (!words.length && !rows.length && last) rows = window.app.all().filter(place => !has.has(place.id) && place.gs);
    if (last) rows = [...rows].sort((a, b) => walkMinutes(last, a.g) - walkMinutes(last, b.g));
    say.textContent = words.length ? '검색 결과' : favs.length ? '내 찜' : last ? '마지막 장소 근처' : '';
    list.replaceChildren(...rows.slice(0, 30).map(place => {
      const node = button('spot', '', () => { if (addStop({ id: place.id })) { dialog.close(); draw(); showToast(`${place.k}, 추가했어요`); } });
      node.append(el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k), el('small', '', [last && wayText(rough(last, place.g)), place.gs && `★ ${place.gs.toFixed(1)}`, place.w].filter(Boolean).join(', '))), icon('plus'));
      return el('li', '', node);
    }));
    if (!rows.length) list.replaceChildren(el('li', 'sub', words.length ? '검색 결과가 없어요. 지도에서 골라 보세요.' : '이름을 검색하거나 지도에서 골라 주세요.'));
  };
  query.addEventListener('input', show);
  const map = button('btn wide', '지도에서 고르기', async () => {
    dialog.close();
    const back = location.hash;
    const found = await window.app.pick();
    if (location.hash === back && found) addStop(found);
    draw();
  });
  fill(dialog, '장소 추가', () => dialog.close(), query, map, say, list);
  show();
}

// 동네만 고르면 점심, 카페, 볼거리, 저녁을 시간에 맞춰 채웁니다.
function openAuto() {
  const dialog = openSheet();
  const hoods = window.app.hoods();
  const skip = new Map();
  const pick = el('div', 'choices', ...hoods.map(hood => button('', hood.name, () => show(hood))));
  const list = el('ul', 'fav-pick');
  let made = [];
  const keep = button('btn key wide', '이대로 채우기', () => {
    draft.stops = made.map(({ place, slot }) => ({ id: place.id, min: slot.min, note: '' }));
    draft.title ||= `${now.name} 하루 코스`;
    if (made.length) draft.start = inClock(made[0].start);
    dialog.close();
    draw();
  });
  const other = button('btn wide', '다른 곳으로 다시 고르기', () => { for (const { slot, place } of made) { if (!skip.has(slot.name)) skip.set(slot.name, new Set()); skip.get(slot.name).add(place.id); } show(now); });
  let now = null;
  const show = hood => {
    if (now !== hood) skip.clear();
    now = hood;
    [...pick.children].forEach((node, i) => node.setAttribute('aria-pressed', hoods[i] === hood));
    const open = (place, start, min) => { const state = place.h && globalThis.openAt?.(place.h, '2027-01-13', start); return state ? Boolean(state.all || (state.open && state.left >= min)) : null; };
    made = makeCourse({ places: window.app.all().filter(place => walkMinutes(hood.at, place.g) * 75 / 1.3 <= hood.far), from: hood.at, slots: SLOTS, open, skip, liked: new Set(window.app.favs()) });
    list.replaceChildren(...made.map(({ place, start, slot }) => el('li', '', el('div', 'spot', el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k), el('small', '', [`${inClock(start)}, ${slot.name}`, place.gs && `★ ${place.gs.toFixed(1)}`].filter(Boolean).join(', ')))))));
    keep.hidden = other.hidden = !made.length;
    if (!made.length) list.replaceChildren(el('li', 'sub', '더 추천할 곳이 없어요. 다른 동네를 골라 보세요.'));
  };
  fill(dialog, '동네로 자동 채우기', () => dialog.close(), el('p', 'sub', '평일 영업시간에 맞춰 별점이 높고 서로 가까운 곳을 골라요. 찜한 곳을 먼저 넣어요.'), pick, list, draft.stops.length > 0 && el('p', 'plan-closed', icon('warn'), '지금 넣은 장소는 지워지고 새로 채워져요.'), keep, other);
  keep.hidden = other.hidden = true;
}

function openStopSheet(i) {
  const stop = draft.stops[i];
  const dialog = openSheet();
  const fixed = input({ type: 'time', value: stop.at ?? '' });
  const note = input({ value: stop.note ?? '', maxLength: 200, placeholder: '예: 창가 자리 예약함' });
  fill(dialog, nameOf(stop), () => dialog.close(), field('정해진 시각 (선택)', fixed, '예약 시각이 있으면 적어 주세요. 일찍 도착하면 그때까지 기다리는 것으로 계산해요.'), field('메모 (선택)', note),
    el('div', 'actions', button('btn danger', '코스에서 빼기', () => { draft.stops.splice(i, 1); dialog.close(); draw(); }),
      button('btn key', '확인', () => { if (fixed.value) stop.at = fixed.value; else delete stop.at; stop.note = note.value.trim(); dialog.close(); draw(); })));
}

function drawEdit() {
  draft ??= blank();
  const alert = alertLine();
  const title = input({ value: draft.title, maxLength: 40, placeholder: '예: 시모키타자와 산책' });
  title.addEventListener('input', () => { draft.title = title.value; });
  const start = input({ type: 'time', value: draft.start, required: true });
  start.addEventListener('change', () => { if (start.value) { draft.start = start.value; draw(); } });
  const about = Object.assign(el('textarea', 'input area'), { value: draft.about, maxLength: 500, placeholder: '준비물이나 하고 싶은 말' });
  about.addEventListener('input', () => { draft.about = about.value; });
  const rows = draft.stops.length ? schedule(draft) : [];
  measure(draft.stops).then(changed => { if (changed && route().page === 'edit' && !root.contains(document.activeElement?.closest('input,textarea'))) draw(); });
  const swap = (i, j) => { [draft.stops[i], draft.stops[j]] = [draft.stops[j], draft.stops[i]]; draw(); };
  const list = el('ol', 'trip-edit', ...rows.map(({ stop, way, from, to }, i) => {
    const length = by => { stop.min = Math.min(720, Math.max(15, stop.min + by)); draw(); };
    const small = (name, label, off, action) => { const node = iconButton(name, `${nameOf(stop)} ${label}`, action); node.disabled = off; return node; };
    const name = button('trip-name', '', () => openStopSheet(i));
    name.append(el('b', '', nameOf(stop)), el('small', '', [`${inClock(from)}~${inClock(to)}`, stop.at && `${stop.at} 예약`, stop.note].filter(Boolean).join(', ')));
    const up = small('down', '위로', i === 0, () => swap(i, i - 1));
    up.classList.add('up');
    return el('li', '', way && el('p', 'trip-way', icon(way.kind === 'walk' ? 'walk' : 'turn'), wayText(way)),
      el('div', 'trip-box', el('div', 'trip-row', name, up, small('down', '아래로', i === rows.length - 1, () => swap(i, i + 1))),
        el('div', 'trip-len', el('span', '', '머무는 시간'), small('minus', '15분 줄이기', stop.min <= 15, () => length(-15)), el('b', '', minutesText(stop.min)), small('plus', '15분 늘리기', stop.min >= 720, () => length(15)))));
  }));
  const save = button('btn key wide', '저장', async () => {
    if (!draft.title.trim()) { alert.textContent = '코스 이름을 적어 주세요'; title.focus(); return; }
    if (!draft.stops.length) { alert.textContent = '장소를 한 곳 이상 넣어 주세요'; return; }
    const id = draft.id ?? crypto.randomUUID();
    const done = await run(root, alert, async () => {
      await savePost(group().id, id, { body: '', places: [{ kind: 'course', title: draft.title.trim(), about: draft.about.trim(), start: draft.start, stops: draft.stops }] });
      await load();
    });
    if (!done) return;
    draft = null;
    tab = 'ours';
    history.replaceState(null, '', `#course/view/${id}`);
    dispatchEvent(new HashChangeEvent('hashchange'));
    showToast('코스를 저장했어요');
  });
  // 시각을 정한 곳은 그대로 두고 나머지를 이동이 짧은 순서로 바꿉니다.
  const sort = draft.stops.length > 2 && draft.stops.length <= 8 && button('btn', '가까운 순서로', () => {
    const before = rows.map(row => row.stop);
    const { plan } = bestOrder(rows.map(({ stop, from }) => ({ stop, at: at(stop), start: from, min: stop.min, fixed: Boolean(stop.at), meal: placeOf(stop)?.c === 'food' })), at(before[0]), (a, b) => wayOf(a, b)?.min ?? 0);
    draft.stops = plan.map(one => one.stop.stop);
    draw();
    showToast(draft.stops.some((stop, i) => stop !== before[i]) ? '순서를 바꿨어요' : '지금 순서가 가장 짧아요', button('', '되돌리기', () => { draft.stops = before; draw(); }));
  });
  return [
    el('header', 'head sub-head', iconButton('x', '닫기', () => (draft.stops.length ? ask('저장하지 않고 나갈까요?', '지금까지 넣은 장소가 사라져요.', '나가기', async () => { draft = null; go('#course'); }) : go('#course'))), el('h1', '', draft.id ? '코스 수정' : '코스 만들기')),
    el('div', 'trip-page', el('div', 'trip-top', field('코스 이름', title), field('시작', start)),
      draft.stops.length > 0 && el('div', 'trip-sum', el('b', '', spanText(rows)), el('span', '', `${rows.length}곳, 이동 ${minutesText(rows.reduce((sum, row) => sum + (row.way?.min ?? 0), 0)) || '없음'}`)),
      draft.stops.length ? list : el('p', 'sub trip-empty', '갈 곳을 순서대로 넣어 주세요. 시간과 이동 방법은 자동으로 계산돼요.'),
      el('div', draft.stops.length ? 'trip-tools' : 'trip-tools first', button('btn key', '장소 추가', openPick), button('btn', '동네로 자동 채우기', openAuto), sort, draft.stops.length > 1 && button('btn', '지도에서 보기', () => showMap({ ...draft, title: draft.title || '만드는 중인 코스' }))),
      field('설명 (선택)', about), alert, save),
  ].filter(Boolean);
}

function draw() {
  const { open, page, id } = route();
  if (!open || !window.app) return;
  const top = root.scrollTop;
  if (page === 'edit') {
    const blocked = gate('코스를 만들려면 로그인해 주세요.', { title: '여행 코스', text: '그룹을 만들면 내가 만든 코스를 가족도 볼 수 있어요.' });
    root.replaceChildren(...(blocked ?? drawEdit()));
  } else if (page === 'view') {
    const course = find(id);
    const wait = !stars || (me.state === 'loading') || (me.state === 'in' && !ours && !problem);
    root.replaceChildren(...(course ? drawOne(course) : wait ? [el('div', 'loading', el('i'), el('i'), el('i'))] : [el('header', 'head sub-head', iconButton('back', '목록으로', () => go('#course')), el('h1', '', '여행 코스')), el('div', 'blank', el('h2', '', '지워진 코스예요'), link('btn', '#course', '코스 목록'))]));
  } else root.replaceChildren(...drawList());
  root.scrollTop = top;
}

async function load() {
  if (me.state !== 'in' || !group()) { ours = of = null; return; }
  const target = group().id;
  try {
    const { courses } = await getCourses(target);
    if (target !== group()?.id) return;
    [ours, of, problem] = [courses, target, ''];
  } catch (error) { problem = error.message; }
  draw();
}

// 지도 첫 화면과 캘린더에서 바로 여는 길
export function openCourses(kind, name = '') {
  [tab, who] = [kind, name];
  go('#course');
  draw();
}

export function start() {
  fetch('courses.json').then(response => response.json()).then(list => { stars = list; draw(); document.dispatchEvent(new CustomEvent('courses-ready', { detail: list })); }, () => { stars = []; draw(); });
  document.addEventListener('open-courses', event => openCourses(event.detail?.kind ?? 'ours', event.detail?.who));
  onMe(() => { if (of !== group()?.id) ours = null; draw(); if (route().open) load(); });
  let was = '';
  addEventListener('hashchange', () => {
    const { open } = route();
    if (!open) { was = ''; return; }
    draw();
    if (was !== location.hash) root.scrollTop = 0;
    was = location.hash;
    load();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && route().open && route().page !== 'edit') load(); });
  if (route().open) { draw(); load(); }
}
