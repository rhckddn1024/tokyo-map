import { watchPart } from './watch.js';
import * as api from './api.js';
import { choosePhotos, shrink } from './attach.js';
import { checkGroups, colorPicker, gate, group, groupSwitch, leave, loadMe, me, onMe, openGroupForm, openGroupList, pageHead, signedOut } from './me.js';
import { drawFeed, loadReviews, myReview, openReview, rateLine } from './review.js';
import * as track from './track.js';
import { APK, drawLive, liveOf, liveRow, stopLive, updateRow } from './live.js';
import { drawWritten, loadWritten } from './memo.js';
import { canSave, missing, saveAll } from './saved.js';
import { alertLine, ask, button, clock, dateText, el, face, field, fill, icon, iconButton, input, link, minutesText, openSheet, run, segment, shift, showToast, today, toggle } from './ui.js';

const root = document.getElementById('group');
const POLL = 60_000;
const HOME = 120;
let tab = 'visits';
let only = null;
let day = today();
let visits = null;
let favs = null;
let loadedFor = '';
let problem = '';
let lines = {};

const route = () => ({ open: /^#group(\/|$)/.test(location.hash), page: location.hash.split('/')[1] ?? '', who: /^#group\/p\/([\w-]+)$/.exec(location.hash)?.[1] ?? null });
const places = () => window.app?.all() ?? [];

function handle(error) {
  if (error.status === 401) signedOut();
  problem = error.status === 401 ? '' : error.message;
  draw();
}

// 좌표만 있는 기록은 지도에 있는 가장 가까운 장소 이름을 붙입니다. 이름은 화면에서만 붙이고 저장하지 않습니다.
function nearest(spot, limit = 60) {
  let best = null;
  let far = limit;
  for (const place of places()) {
    const away = track.meters(spot, { lat: place.g[0], lng: place.g[1] });
    if (away < far) [best, far] = [place, away];
  }
  return best;
}

function nameOf(visit) {
  const place = visit.place && window.app?.place(visit.place);
  if (place) return { text: visit.name || place.k, place };
  if (visit.name) return { text: visit.name };
  const home = window.app?.home();
  if (home && track.meters(visit, { lat: home[0], lng: home[1] }) < HOME) return { text: '숙소 부근', home: true };
  const near = nearest(visit);
  if (near) return { text: `${near.k} 근처`, place: near };
  return { text: '지도에 없는 곳' };
}

const stayText = visit => {
  const min = Math.round((new Date(visit.end) - new Date(visit.start)) / 6e4);
  return min >= 5 ? minutesText(min) : '';
};

/* 갔던 곳 */
function openStop(visit, mine) {
  const { text, place } = nameOf(visit);
  const dialog = openSheet();
  const alert = alertLine();
  const where = place ? null : visit.lat !== null && link('btn wide', `https://www.google.com/maps/search/?api=1&query=${visit.lat},${visit.lng}`, '구글 지도에서 보기');
  if (where) Object.assign(where, { target: '_blank', rel: 'noopener' });
  const name = mine && input({ value: visit.name, maxLength: 40, placeholder: text });
  fill(dialog, text, () => dialog.close(),
    el('p', 'sub', `${dateText(visit.date)} ${clock(visit.start)}${stayText(visit) ? `부터 ${stayText(visit)}` : ''}`),
    mine && field('이름 바꾸기', name),
    mine && toggle('나만 보기', '그룹에 공개해도 이 장소는 보이지 않아요.', visit.hide, async on => {
      await api.editVisit(visit.id, { hide: on });
      visit.hide = on;
      draw();
    }),
    alert, mine && place && button('btn key wide', myReview(place.id) ? '내 후기 고치기' : '별점 남기기', () => openReview(place, { visit })), place && button('btn wide', '지도에서 보기', () => { dialog.close(); window.app.openPlace(place.id); }), where,
    mine && el('div', 'actions', button('btn danger', '삭제', async () => {
      if (!await run(dialog, alert, () => api.deleteVisit(visit.id))) return;
      dialog.close();
      load();
    }), button('btn key', '저장', async () => {
      if (name.value.trim() !== visit.name && !await run(dialog, alert, () => api.editVisit(visit.id, { name: name.value }))) return;
      dialog.close();
      load();
    })));
}

function drawLine(member) {
  const mine = member.id === me.user.id;
  const list = (visits ?? []).filter(visit => visit.user === member.id);
  const state = mine ? (member.share ? '공개 중' : '나만 보는 중') : member.share ? '' : '비공개';
  const block = el('section', 'line', el('h2', '', face(member), el('span', '', member.name), state && el('small', '', state)));
  block.style.setProperty('--line-color', `var(--line-${member.color})`);
  if (list.length) {
    block.append(el('ol', '', ...list.map(visit => {
      const { text, home, place } = nameOf(visit);
      const stop = button('stop', '', () => openStop(visit, mine));
      stop.append(el('time', '', clock(visit.start)), el('i', home ? 'home' : ''), el('span', '', el('b', '', text), stayText(visit) && el('small', '', stayText(visit))));
      if (visit.hide) stop.append(icon('lock'));
      return el('li', '', stop, mine && place && rateLine(place, visit));
    })));
  } else if (!trailOf(member.id)) block.append(el('p', 'sub', !mine && !member.share ? '갔던 곳을 공개하지 않았어요.' : '이날 기록이 없어요.'));
  if (list.some(visit => visit.lat !== null || visit.place) || trailOf(member.id)) {
    const open = button('btn wide trail-open', '', () => openTrail(member, list));
    open.append(icon('map'), '지도에서 하루 기록 보기');
    block.append(open);
  }
  return block;
}

/* 하루 이동 기록. 지나온 길과 머문 곳을 지도에 그리고, 아래에 시간순으로 적습니다. */
const trailOf = user => (lines[`${user} ${day}`]?.length > 1 ? lines[`${user} ${day}`] : null);
const atOf = visit => { const place = visit.place && window.app.place(visit.place); return place ? place.g : visit.lat !== null ? [visit.lat, visit.lng] : null; };
function openTrail(member, list) {
  const line = trailOf(member.id) ?? [];
  const back = location.hash;
  let length = 0;
  for (let i = 1; i < line.length; i++) length += track.meters({ lat: line[i - 1][1], lng: line[i - 1][2] }, { lat: line[i][1], lng: line[i][2] });
  const rows = list.map(visit => ({ visit, at: atOf(visit), ...nameOf(visit) }));
  const dots = rows.filter(row => row.at);
  const times = [...line.map(([t]) => t * 1000), ...list.flatMap(visit => [Date.parse(visit.start), Date.parse(visit.end)])];
  const [first, last] = [Math.min(...times), Math.max(...times)];
  const fact = (label, value) => el('div', '', el('small', '', label), el('b', '', value));
  const panel = el('div', 'trail', el('div', 'trail-facts',
    fact('다닌 시간', last - first >= 6e4 ? minutesText(Math.round((last - first) / 6e4)) : clock(first)),
    length > 0 && fact('이동 거리', length < 1000 ? `${Math.round(length / 10) * 10}m` : `${(length / 1000).toFixed(1)}km`), fact('머문 곳', `${list.length}곳`)));
  let n = 0;
  const steps = el('ol', '', ...rows.map(row => {
    const node = button('', '', () => (row.at ? window.app.focus(row.at) : openStop(row.visit, member.id === me.user.id)));
    node.append(el('i', '', row.at ? String(++n) : '·'), el('time', '', clock(row.visit.start)), el('span', '', el('b', '', row.text), stayText(row.visit) && el('small', '', `${stayText(row.visit)} 머물렀어요`)));
    return el('li', '', node);
  }));
  panel.append(list.length ? steps : el('p', 'sub', '20분 넘게 머문 곳이 없어서 지나온 길만 보여요.'));
  window.app.showDay({
    title: `${member.name}, ${dateText(day)}`, panel, line: line.map(([, lat, lng]) => [lat, lng]), color: `var(--line-${member.color})`,
    stops: dots.map(row => ({ start: clock(row.visit.start), title: row.text, lat: row.at[0], lng: row.at[1], open: () => openStop(row.visit, member.id === me.user.id) })),
    back: () => { location.hash = back; },
  });
}

/* 한 사람의 기록 모아 보기. 내 것이면 메모와 설정까지 나옵니다. */
function drawPerson(member) {
  const mine = member.id === me.user.id;
  const live = liveOf(member.id);
  return [
    el('header', 'head sub-head', iconButton('back', '뒤로', () => (history.length > 1 ? history.back() : (location.hash = '#group'))), el('h1', '', mine ? '내 기록' : `${member.name}님 기록`), mine && iconButton('gear', '내 설정', () => { location.hash = '#group/me'; })),
    el('div', 'person', face(member, 'big'), el('div', '', el('b', '', member.name), el('small', '', mine ? me.user.login : member.share ? '갔던 곳을 공개하고 있어요' : '갔던 곳은 공개하지 않았어요')),
      live && !mine && link('btn', '#group/live', '지금 위치')),
    segment('볼 내용', [['visits', '이동 기록'], ['favs', '찜'], ['reviews', '후기'], ['memos', mine ? '메모' : '글']], tab, key => { tab = key; draw(); load(); }),
    problem ? el('p', 'alert bar', problem) : '', ...drawTab(),
  ].filter(Boolean);
}
const drawTab = () => (tab === 'visits' ? drawVisits() : tab === 'reviews' ? drawFeed(only) : tab === 'memos' ? drawWritten(only ?? me.user.id) : drawFavs()).filter(Boolean);

function drawVisits() {
  const members = [...group().members].sort((a, b) => (b.id === me.user.id) - (a.id === me.user.id)).filter(member => !only || member.id === only);
  const next = iconButton('next', '다음 날', () => setDay(shift(day, 1)));
  next.disabled = day >= today();
  const date = Object.assign(el('input'), { type: 'date', value: day, max: today() });
  date.setAttribute('aria-label', '날짜 고르기');
  date.addEventListener('change', () => date.value && setDay(date.value));
  const bar = el('div', 'daybar', iconButton('back', '전날', () => setDay(shift(day, -1))),
    el('label', '', el('b', '', day === today() ? `오늘, ${dateText(day)}` : dateText(day)), date), next);
  const start = !track.isOn() && !only && el('div', 'hint-box',
    el('p', '', el('b', '', track.ready() ? '갔던 곳을 자동으로 기록해 보세요' : '1월 7일부터 자동으로 기록할 수 있어요'), '한곳에 20분 넘게 있으면 기록돼요. 처음에는 나만 볼 수 있어요.'),
    track.ready() && button('btn key', '기록 켜기', turnOn));
  return [bar, start, installHint(), visits ? el('div', 'lines', ...members.map(drawLine)) : loading(), (!only || only === me.user.id) && button('btn wide add', '갔던 곳 직접 추가', openAdd)];
}

// 안드로이드 브라우저에서 열었을 때만 설치 앱을 알려 줍니다. 설치 앱 안에서는 보이지 않습니다.
const canInstall = () => /Android/.test(navigator.userAgent) && !track.canRunHidden();
const installLink = className => link(className, APK, '앱 받기 (약 45MB)');
const installHint = () => canInstall() && !only && el('div', 'hint-box',
  el('p', '', el('b', '', '화면을 꺼도 기록하려면'), '안드로이드 앱을 설치하세요. 가게에서 나오면 별점 알림도 보내 줘요. 설치할 때 브라우저가 물어보면 이 출처의 앱 설치를 허용해 주세요.'), installLink('btn'));

function setDay(date) {
  day = date;
  visits = null;
  lines = {};
  draw();
  load();
}

async function turnOn() {
  try {
    await track.setOn(true);
    showToast(track.canRunHidden() ? '화면을 꺼도 기록해요' : '앱을 켜 둔 동안 기록해요', link('', '#group/me', '설정'));
  } catch (error) { showToast(error.message); }
  draw();
}

function openAdd() {
  const dialog = openSheet();
  const alert = alertLine();
  const query = input({ type: 'search', placeholder: '장소 이름 검색' });
  query.setAttribute('aria-label', '장소 이름');
  const list = el('ul', 'picks');
  const time = input({ type: 'time', value: day === today() ? clock(Date.now()) : '12:00', required: true });
  let picked = null;
  let here = null;
  const show = () => {
    const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let found = words.length ? places().filter(place => words.every(word => place.t.includes(word))) : here ? [...places()] : [];
    if (here) found.sort((a, b) => track.meters(here, { lat: a.g[0], lng: a.g[1] }) - track.meters(here, { lat: b.g[0], lng: b.g[1] }));
    found = found.slice(0, 6);
    const free = query.value.trim();
    list.replaceChildren(...found.map(place => row({ place: place.id }, place.k, place.w)), ...(free ? [row({ name: free.slice(0, 40) }, `"${free}" 그대로 쓰기`, '지도에 없는 곳이에요')] : []));
  };
  const row = (value, title, text) => {
    const node = button('pick', '', () => {
      picked = value;
      for (const other of list.querySelectorAll('.pick')) other.setAttribute('aria-pressed', other === node);
    });
    node.setAttribute('aria-pressed', 'false');
    node.append(el('b', '', title), el('small', '', text));
    return el('li', '', node);
  };
  query.addEventListener('input', () => { picked = null; show(); });
  const near = button('btn', '내 위치에서 찾기', async () => {
    if (await run(dialog, alert, async () => { here = await track.locate(); })) show();
  });
  fill(dialog, `${dateText(day)}에 갔던 곳`, () => dialog.close(), el('div', 'find-row', query, near), list, field('도착한 시각', time), alert,
    button('btn key wide', '추가', async () => {
      if (!picked) { alert.textContent = '장소를 골라 주세요'; return; }
      const start = `${day}T${time.value}:00+09:00`;
      if (await run(dialog, alert, () => api.saveVisit(crypto.randomUUID(), { start, end: start, ...picked, ...(here && !query.value ? here : {}) }))) {
        dialog.close();
        load();
      }
    }));
}

/* 찜 */
function drawFavs() {
  if (!favs || !window.app) return [loading()];
  const by = new Map();
  for (const { user, place } of favs) if (!only || user === only) by.set(place, [...(by.get(place) ?? []), user]);
  const rows = [...by].map(([id, users]) => ({ place: window.app.place(id), users })).filter(row => row.place).sort((a, b) => b.users.length - a.users.length);
  if (!rows.length) {
    return [el('div', 'blank', el('h2', '', '아직 찜한 곳이 없어요'), el('p', 'sub', '지도에서 하트를 누르면 여기에 모여요.'), link('btn', '#', '지도 보기'))];
  }
  const all = group().members;
  return [el('ul', 'favs', ...rows.map(({ place, users }) => {
    const node = button('', '', () => window.app.openPlace(place.id));
    const faces = el('span', 'faces', ...users.map(id => all.find(member => member.id === id)).filter(Boolean).slice(0, 5).map(member => face(member, 'small')));
    node.append(el('span', '', el('b', '', place.k), el('small', '', place.w)), faces);
    node.setAttribute('aria-label', `${place.k}, ${users.map(id => all.find(member => member.id === id)?.name).filter(Boolean).join(', ')} 찜`);
    return el('li', '', node);
  }))];
}

/* 그룹 설정 */
const codeText = code => `${code.slice(0, 4)}-${code.slice(4)}`;

function openInvite() {
  const item = group();
  const dialog = openSheet();
  const text = `${item.name} 그룹 초대 코드: ${codeText(item.code)}\n${location.origin}${location.pathname}#group`;
  const share = button('btn key wide', '보내기', async () => {
    if (window.StayNative?.share) return window.StayNative.share(text);
    if (navigator.share) return navigator.share({ text }).catch(() => {});
    await navigator.clipboard.writeText(text).then(() => { share.textContent = '복사했어요'; }, () => { share.textContent = '코드를 길게 눌러 복사하세요'; });
  });
  fill(dialog, '초대하기', () => dialog.close(), el('p', 'sub', '가입한 다음 이 코드를 넣으면 들어올 수 있어요.'), el('p', 'code', codeText(item.code)), share);
}

function openGroupSettings() {
  const item = group();
  const owner = item.owner === me.user.id;
  const dialog = openSheet();
  const alert = alertLine();
  const name = input({ value: item.name, maxLength: 20 });
  const act = async task => { if (await run(dialog, alert, task)) { dialog.close(); await loadMe(); } };
  fill(dialog, '그룹 설정', () => dialog.close(),
    owner ? el('div', 'find-row', name, button('btn', '저장', () => act(() => api.editGroup(item.id, { name: name.value })))) : null,
    el('ul', 'people', ...item.members.map(member => el('li', '', face(member), el('b', '', member.name), member.id === item.owner && el('small', '', '만든 사람'),
      owner && member.id !== me.user.id && button('text danger', '내보내기', () => ask(`${member.name} 님을 내보낼까요?`, '초대 코드를 알면 다시 들어올 수 있으니 코드도 바꿔 주세요.', '내보내기', async () => {
        await api.removeMember(item.id, member.id);
        await loadMe();
      }))))),
    alert,
    owner && toggle('바로 가입 허용', '켜면 그룹 목록에서 누구나 바로 들어올 수 있어요. 가족이 모두 가입하면 꺼 두세요.', item.door === 'open', async on => {
      await api.editGroup(item.id, { door: on ? 'open' : 'ask' });
      await loadMe();
    }),
    owner && button('btn wide', '초대 코드 바꾸기', () => act(() => api.editGroup(item.id, { newCode: true }))),
    el('div', 'actions', button('btn', '새 그룹', () => openGroupForm('make')), button('btn', '다른 그룹 가입', openGroupList)),
    button('text danger center', '그룹 나가기', () => ask(`${item.name}에서 나갈까요?`, item.members.length > 1 ? '내가 올린 글과 일정은 그룹에 남아요.' : '마지막 사람이라 일정과 글이 모두 지워져요.', '나가기', async () => {
      await api.removeMember(item.id, me.user.id);
      await loadMe();
    })));
}

/* 프로필과 설정 */
function drawProfile() {
  const alert = alertLine();
  const name = input({ name: 'name', value: me.user.name, maxLength: 12, required: true });
  const save = el('button', 'btn key', '저장');
  save.type = 'submit';
  const form = el('form', 'stack', field('이름', name), colorPicker(me.user.color), alert, save);
  const setPhoto = async photo => {
    await api.editMe({ photo });
    await loadMe();
  };
  const choose = button('btn', me.user.photo ? '사진 바꾸기' : '사진 등록', async () => {
    const [file] = await choosePhotos(false);
    if (!file) return;
    await run(form, alert, async () => {
      const id = crypto.randomUUID();
      await api.savePhoto(id, await shrink(file, 320, true));
      await setPhoto(id);
    });
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (await run(form, alert, () => api.editMe({ name: name.value, color: Number(new FormData(form).get('color')) }))) {
      await loadMe();
      showToast('프로필을 바꿨어요');
    }
  });
  return [
    el('header', 'head sub-head', iconButton('back', '내 기록으로', () => { location.hash = `#group/p/${me.user.id}`; }), el('h1', '', '내 설정')),
    el('div', 'profile', face(me.user, 'big'), el('div', '', el('b', '', me.user.name), el('small', '', me.user.login))),
    el('div', 'photo-acts', choose, me.user.photo && button('text', '사진 지우기', () => run(form, alert, () => setPhoto(null)))),
    form,
    el('h2', 'part', '갔던 곳'),
    !track.ready() ? el('p', 'sub', '1월 7일부터 자동으로 기록할 수 있어요.') : toggle('자동으로 기록하기', track.canRunHidden() ? '화면을 꺼도 기록해요. 한곳에 20분 넘게 있으면 남아요.' : '앱을 켜 둔 동안만 기록돼요. 안드로이드 앱은 화면을 꺼도 기록해요.', track.isOn(), on => track.setOn(on)),
    canInstall() && installLink('btn'),
    ...me.groups.map(item => toggle(`${item.name}에 공개`, '이 그룹 사람들이 내가 갔던 곳, 머문 시간, 지나온 길을 볼 수 있어요.', item.members.find(member => member.id === me.user.id).share, async on => {
      await api.editShare(item.id, on);
      await loadMe();
    })),
    button('text danger', '갔던 곳 모두 지우기', () => ask('갔던 곳을 모두 지울까요?', '모든 날짜의 기록과 지나온 길이 지워지고 되돌릴 수 없어요.', '모두 지우기', async () => {
      await api.deleteVisits();
      visits = null;
      lines = {};
    })),
    ...watchPart(),
    ...drawSave(),
    el('h2', 'part', '계정'),
    button('text', '로그아웃', () => stopLive().then(leave).catch(error => showToast(error.message))),
    button('text danger', '계정 삭제', () => ask('계정을 삭제할까요?', '메모, 찜, 갔던 곳, 올린 글이 모두 지워지고 되돌릴 수 없어요.', '계정 삭제', async () => {
      await api.deleteMe();
      signedOut();
      location.hash = '#group';
      draw();
    })),
  ].filter(Boolean);
}

// 지하나 데이터가 안 되는 곳에서도 지도와 사진이 보이게 와이파이에서 미리 받아 둡니다.
function drawSave() {
  if (!canSave()) return [];
  const state = el('p', 'sub', '받아 둔 지도를 확인하고 있어요.');
  state.setAttribute('role', 'status');
  const go = button('btn save-map', '지도와 사진 받기', async () => {
    go.disabled = true;
    let all = 0;
    try {
      all = (await missing()).length;
      const left = await saveAll(done => { state.textContent = `${all}개 중 ${done}개를 받았어요. 화면을 켜 두세요.`; });
      if (left) throw new Error();
    } catch { state.textContent = '다 받지 못했어요. 다시 누르면 남은 것부터 받아요.'; go.disabled = false; return; }
    check();
  });
  const check = async () => {
    const left = await missing().catch(() => null);
    go.hidden = left?.length === 0;
    state.textContent = left?.length === 0 ? '지도와 장소 사진을 모두 받았어요. 인터넷이 없어도 볼 수 있어요.' : '와이파이에서 받아 두면 인터넷이 없어도 지도와 장소 사진을 볼 수 있어요. 전체 용량은 약 33MB예요.';
  };
  check();
  return [el('h2', 'part', '인터넷 없이 보기'), state, go];
}

const loading = () => el('div', 'loading', el('i'), el('i'), el('i'));

function draw() {
  const { open, page, who } = route();
  if (!open) return;
  const need = page === 'me' ? null : { title: '그룹', text: '그룹을 만들면 서로의 찜과 갔던 곳, 일정을 같이 볼 수 있어요.' };
  const blocked = gate('서로의 찜과 갔던 곳을 보려면 로그인해 주세요.', need);
  if (blocked) return root.replaceChildren(...blocked);
  if (page === 'me') return root.replaceChildren(...drawProfile());
  const item = group();
  if (page === 'live') { const top = root.scrollTop; root.replaceChildren(...drawLive()); root.scrollTop = top; return; }
  only = who;
  const picked = who && item.members.find(member => member.id === who);
  if (who && !picked) return root.replaceChildren(el('header', 'head sub-head', iconButton('back', '그룹으로', () => { location.hash = '#group'; }), el('h1', '', '기록')), el('div', 'blank', el('h2', '', '이 그룹에 없는 사람이에요'), link('btn', '#group', '그룹으로')));
  if (picked) { const top = root.scrollTop; root.replaceChildren(...drawPerson(picked)); root.scrollTop = top; return; }
  if (tab === 'memos') tab = 'visits';
  const members = el('div', 'members', ...item.members.map(member => {
    const node = button('', '', () => { location.hash = `#group/p/${member.id}`; });
    node.append(face(member, 'big'), el('span', '', member.name));
    node.setAttribute('aria-label', `${member.name}님 기록 보기`);
    return node;
  }), el('button', 'invite', el('span', 'face big', icon('plus')), el('span', '', '초대')));
  members.lastChild.type = 'button';
  members.lastChild.addEventListener('click', openInvite);
  const asks = item.asks.map(person => {
    const act = (label, className, task) => {
      const node = button(className, label, async () => {
        node.disabled = true;
        try { await task(item.id, person.id); await loadMe(); } catch (error) { showToast(error.message); node.disabled = false; }
      });
      return node;
    };
    return el('div', 'ask', face(person), el('p', '', el('b', '', person.name), el('small', '', `${person.login}, 가입 신청`)), act('거절', 'btn', api.dropAsk), act('수락', 'btn key', api.acceptAsk));
  });
  const top = root.scrollTop;
  root.replaceChildren(
    pageHead('그룹', groupSwitch(), iconButton('gear', '그룹 설정', openGroupSettings)), ...asks, members, updateRow() || '', liveRow(),
    segment('볼 내용', [['visits', '갔던 곳'], ['reviews', '후기'], ['favs', '찜']], tab, key => { tab = key; draw(); load(); }),
    problem ? el('p', 'alert bar', problem) : '', ...drawTab());
  root.scrollTop = top;
}

async function load() {
  const { open, page } = route();
  const item = group();
  if (!open || page === 'me' || page === 'live' || me.state !== 'in' || document.hidden) return;
  if (!item) return checkGroups().catch(handle);
  const want = `${item.id} ${day}`;
  try {
    await checkGroups();
    if (tab === 'visits') {
      const next = (await api.groupVisits(item.id, day)).visits;
      if (want !== `${group()?.id} ${day}`) return;
      visits = next;
      const shown = item.members.filter(member => (!only || member.id === only) && (member.id === me.user.id || member.share));
      const found = await Promise.all(shown.map(member => api.groupTrail(item.id, member.id, day).then(({ line }) => [`${member.id} ${day}`, line], () => null)));
      if (want !== `${group()?.id} ${day}`) return;
      lines = Object.fromEntries(found.filter(Boolean));
    } else if (tab === 'reviews') await loadReviews();
    else if (tab === 'memos') await loadWritten(only);
    else favs = (await api.groupFavs(item.id)).favs;
    loadedFor = item.id;
    problem = '';
    draw();
  } catch (error) { handle(error); }
}

// 그룹 사람들이 찜한 곳을 지도 목록에 이름과 함께 보여 줍니다. 내 찜은 하트로 이미 보이므로 뺍니다.
let told = '[]';
async function tellOurs() {
  if (!window.app || me.state === 'loading' || me.state === 'off') return;
  let list = [];
  const item = me.state === 'in' && group();
  if (item) {
    try {
      const by = new Map();
      for (const { user, place } of (await api.groupFavs(item.id)).favs) {
        const name = user !== me.user?.id && item.members.find(member => member.id === user)?.name;
        if (name) by.set(place, [...(by.get(place) ?? []), name]);
      }
      list = [...by];
    } catch { return; }
  }
  const text = JSON.stringify(list);
  if (text === told) return;
  told = text;
  window.app.setOurs(list);
}

export function start() {
  onMe(tellOurs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tellOurs(); });
  setInterval(() => { if (!document.hidden) tellOurs(); }, 180_000);
  onMe(() => {
    if (loadedFor !== group()?.id) visits = favs = null;
    track.setUser(me.state === 'in' ? me.user.id : me.state === 'out' ? null : undefined);
    draw();
    load();
  });
  addEventListener('hashchange', () => {
    if (!route().open) return;
    draw();
    root.scrollTop = 0;
    if (me.state === 'loading' || me.state === 'off') loadMe();
    load();
  });
  document.addEventListener('app-ready', draw);
  document.addEventListener('visits-change', load);
  document.addEventListener('live-change', () => { if (['', 'live'].includes(route().page)) draw(); });
  document.addEventListener('reviews-change', draw);
  document.addEventListener('visibilitychange', load);
  setInterval(load, POLL);
  draw();
}
