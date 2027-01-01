// 우리 그룹이 남긴 별점과 후기. 장소 상세, 갔던 곳, 그룹 탭에서 같이 씁니다.
import * as api from './api.js';
import { attachBox, drawAttached } from './attach.js';
import { me, onMe } from './me.js';
import * as track from './track.js';
import { ago, alertLine, ask, button, clock, dateText, el, face, field, fill, icon, iconButton, link, openSheet, run, showToast, today } from './ui.js';

const LABELS = ['', '별로예요', '그저 그래요', '괜찮아요', '좋아요', '최고예요'];
let reviews = null;
let shown = null;

const mine = row => row.user === me.user?.id;
export const myReview = place => reviews?.find(row => row.place === place && mine(row));

export async function loadReviews() {
  const before = JSON.stringify(reviews);
  reviews = (await api.getReviews()).reviews;
  if (JSON.stringify(reviews) !== before) changed();
}
function changed() {
  drawOurs();
  document.dispatchEvent(new CustomEvent('reviews-change'));
}

export function stars(count, className = '') {
  const box = el('span', `stars ${className}`);
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `별점 ${count}점`);
  for (let i = 1; i <= 5; i++) {
    const star = icon('star');
    if (i <= count) star.classList.add('on');
    box.append(star);
  }
  return box;
}

/* 별점 남기기 */
function starPicker(value) {
  const word = el('b', '', LABELS[value] || '별점을 골라 주세요');
  const box = el('fieldset', 'star-pick', el('legend', 'hidden', '별점'));
  for (let i = 1; i <= 5; i++) {
    const radio = Object.assign(el('input'), { type: 'radio', name: 'stars', value: i, checked: i === value });
    radio.setAttribute('aria-label', `${i}점, ${LABELS[i]}`);
    box.append(el('label', '', radio, icon('star')));
  }
  const draw = () => {
    const count = Number(box.querySelector(':checked')?.value ?? 0);
    word.textContent = LABELS[count] || '별점을 골라 주세요';
    [...box.querySelectorAll('.ic')].forEach((star, i) => star.classList.toggle('on', i < count));
  };
  box.addEventListener('change', draw);
  draw();
  return { node: el('div', 'star-row', box, word), value: () => Number(box.querySelector(':checked')?.value ?? 0) };
}

// 건물이 붙어 있으면 GPS만으로 가게를 정할 수 없어서 가까운 곳을 몇 군데 보여 주고 고르게 합니다.
function around(visit) {
  if (visit.lat === null || visit.lat === undefined) return [];
  return (window.app?.all() ?? []).map(place => [place, track.meters(visit, { lat: place.g[0], lng: place.g[1] })])
    .filter(([, away]) => away < 80).sort((a, b) => a[1] - b[1]).slice(0, 6).map(([place]) => place);
}

export async function openReview(first, { visit = null, count = 0 } = {}) {
  if (me.state !== 'in') { location.hash = '#group'; return; }
  let place = first;
  let old = myReview(place.id);
  if (!visit && !old) visit = (await api.lastVisit(place.g[0], place.g[1], place.id).catch(() => null))?.visits[0] ?? null;
  const dialog = openSheet();
  const alert = alertLine();
  const picker = starPicker(count || old?.stars || 0);
  const text = Object.assign(el('textarea', 'input area'), { maxLength: 1000, placeholder: '맛, 분위기, 다시 갈지 적어 보세요. 안 적어도 돼요.', value: old?.body ?? '' });
  const box = attachBox({ photos: old?.photos ?? [], places: [] }, true);
  const near = visit && !visit.place ? around(visit) : [];
  const choices = near.length > 1 && !old && el('div', 'choices', ...near.map(item => {
    const node = button('', item.k, () => {
      place = item;
      old = myReview(item.id);
      dialog.querySelector('h2').textContent = item.k;
      for (const other of choices.children) other.setAttribute('aria-pressed', other === node);
    });
    node.setAttribute('aria-pressed', item.id === place.id);
    return node;
  }));
  const been = visit ? `${dateText(visit.date)} ${clock(visit.start)}에 간 기록과 함께 저장돼요.` : old?.been ? `${dateText(old.been)}에 다녀온 후기예요.` : '';
  const save = button('btn key wide', '저장', async () => {
    if (!picker.value()) { alert.textContent = '별점을 골라 주세요'; return; }
    if (box.waiting()) { alert.textContent = '사진을 올리는 중이에요. 잠시만 기다려 주세요'; return; }
    const done = await run(dialog, alert, async () => {
      await api.saveReview(old?.id ?? crypto.randomUUID(), { place: place.id, stars: picker.value(), body: text.value, photos: box.value().photos, visit: visit?.id });
      if (visit && !visit.place) await api.editVisit(visit.id, { place: place.id });
      await loadReviews();
    });
    if (!done) return;
    dialog.close();
    if (visit) document.dispatchEvent(new CustomEvent('visits-change'));
    showToast('후기를 저장했어요');
  });
  fill(dialog, place.k, () => dialog.close(),
    choices && el('div', '', el('p', 'label', '어디에 다녀왔나요?'), choices),
    picker.node, been && el('p', 'sub been', icon('map'), been), field('후기', text), box.strip, box.tools, alert, save,
    old && button('text danger center', '후기 삭제', () => ask('후기를 삭제할까요?', '별점, 글, 사진이 지워지고 되돌릴 수 없어요.', '삭제', async () => {
      await api.deleteReview(old.id);
      await loadReviews();
    })));
}

/* 갔던 곳 아래에 붙는 줄 */
export function rateLine(place, visit) {
  const old = myReview(place.id);
  const node = button('rate-line', '', () => openReview(place, { visit }));
  node.append(old ? stars(old.stars) : '별점 남기기');
  node.setAttribute('aria-label', old ? `${place.k} 내 별점 ${old.stars}점, 고치기` : `${place.k} 별점 남기기`);
  return node;
}

const shareButton = item => {
  const node = iconButton('share', '후기 공유', () => document.dispatchEvent(new CustomEvent('share-clip', { detail: item() })));
  node.classList.add('share');
  return node;
};

/* 후기 하나 */
function card(row, withPlace) {
  const place = window.app.place(row.place);
  const head = el('div', 'by', face(row.by, 'small'), el('b', '', row.by.name), el('small', '', row.been ? `${dateText(row.been)} 방문` : ago(row.made)),
    mine(row) && place && button('text', '고치기', () => openReview(place)),
    place && row.body && shareButton(() => ({ kind: 'review', title: place.k, text: row.body, from: `${row.by.name}, 별점 ${row.stars}점`, place: row.place })));
  const name = withPlace && place && button('spot-name', '', () => window.app.openPlace(row.place));
  if (name) name.append(el('b', '', place.k), icon('next'));
  return el('li', '', head, name, stars(row.stars), row.body && el('p', 'post-text', row.body), ...drawAttached({ photos: row.photos }));
}

export function drawFeed(only) {
  if (!reviews) return [el('div', 'loading', el('i'), el('i'), el('i'))];
  const list = reviews.filter(row => (!only || row.user === only) && window.app?.place(row.place));
  if (!list.length) {
    return [el('div', 'blank', el('h2', '', '아직 후기가 없어요'), el('p', 'sub', '지도에서 다녀온 곳을 열고 별점을 남겨 보세요.'), link('btn', '#', '지도 보기'))];
  }
  return [el('ul', 'feed reviews', ...list.map(row => card(row, true)))];
}

/* 장소 상세 */
function drawOurs() {
  if (!shown?.box.isConnected) return;
  const { place, box } = shown;
  const list = (reviews ?? []).filter(row => row.place === place.id).sort((a, b) => mine(b) - mine(a));
  const average = list.length && list.reduce((sum, row) => sum + row.stars, 0) / list.length;
  const title = el('h3', '', '우리 후기', average ? el('span', 'avg', icon('star'), average.toFixed(1), ` (${list.length})`) : null);
  const mineToo = list.some(mine);
  const quick = !mineToo && el('div', 'quick', el('p', '', me.state === 'in' ? '다녀왔다면 별점을 남겨 보세요.' : '로그인하면 별점과 후기를 남길 수 있어요.'),
    el('div', '', ...[1, 2, 3, 4, 5].map(count => {
      const node = button('', '', () => openReview(place, { count }));
      node.setAttribute('aria-label', `별점 ${count}점 남기기`);
      node.append(icon('star'));
      return node;
    })));
  box.replaceChildren(...[title, quick, list.length > 0 && el('ul', 'reviews', ...list.map(row => card(row, false)))].filter(Boolean));
}

/* 다녀온 뒤에 한 번만 물어보기 */
const ASKED = 'stay-asked';
const read = () => { try { return JSON.parse(localStorage.getItem(ASKED)) ?? []; } catch { return []; } };
const remember = id => { try { localStorage.setItem(ASKED, JSON.stringify([...read(), id].slice(-60))); } catch { /* 다음에 한 번 더 물어볼 수 있습니다. */ } };

const placeOf = visit => {
  if (visit.place) return window.app.place(visit.place);
  const home = window.app.home();
  if (visit.name || (home && visit.lat !== null && track.meters(visit, { lat: home[0], lng: home[1] }) < 120)) return null;
  return around(visit)[0] ?? null;
};

async function check() {
  if (me.state !== 'in' || document.hidden) return;
  const wanted = /^#group\/review\/([\w-]+)$/.exec(location.hash)?.[1];
  if (wanted) history.replaceState(null, '', '#group');
  try {
    if (!reviews) await loadReviews();
    const { visits } = await api.myVisits(today());
    const visit = wanted ? visits.find(row => row.id === wanted)
      : visits.findLast(row => Date.now() - new Date(row.end) > 12 * 6e4 && new Date(row.end) - new Date(row.start) >= 20 * 6e4 && !read().includes(row.id));
    const place = visit && placeOf(visit);
    if (!place || (!wanted && myReview(place.id))) return;
    remember(visit.id);
    if (wanted) return openReview(place, { visit });
    const node = button('', '별점 남기기', () => openReview(place, { visit }));
    showToast(`${place.k} 어땠어요?`, node);
  } catch { /* 인터넷이 끊겼으면 다음에 다시 확인합니다. */ }
}

export function start() {
  let who = null;
  onMe(() => {
    if (me.state === 'loading' || me.state === 'off' || who === me.user?.id) return drawOurs();
    who = me.user?.id ?? null;
    reviews = null;
    if (who) { track.tellPlaces(); check(); }
    changed();
  });
  document.addEventListener('place-open', ({ detail }) => {
    shown = detail.ours ? { place: window.app.place(detail.id), box: detail.ours } : null;
    drawOurs();
    if (shown && me.state === 'in') loadReviews().catch(() => {});
  });
  addEventListener('hashchange', () => { if (location.hash.startsWith('#group/review/')) check(); });
  document.addEventListener('visibilitychange', check);
}
