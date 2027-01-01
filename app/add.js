/* 공유받기: 구글 지도, 유튜브, 인스타그램에서 보낸 주소를 알아보고, 앱에 있으면 보여 주고 없으면 조사를 맡깁니다. */
import { editFavs, openLink, savePost } from './api.js';
import { findPlace, postId, readList, readMaps, readShare, unzip } from './links.js';
import { group, me, onMe } from './me.js';
import { loadWanted, openWanted } from './wanted.js';
import { alertLine, button, el, field, fill, icon, input, link, openSheet, run, showToast } from './ui.js';

const NAMES = { video: '유튜브 영상', insta: '인스타그램 게시물' };
const SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.co)\//;

const row = (place, sub, onClick) => {
  const node = button('spot', '', onClick);
  node.append(el('i', place.c ?? '', icon(place.c ?? 'map')), el('span', '', el('b', '', place.k), el('small', '', sub)), icon('next'));
  return el('li', '', node);
};

function showPost(dialog, post, title) {
  const { places, item } = window.app.byPost(post.id);
  const open = Object.assign(link('btn wide', post.url, '원본 열기'), { target: '_blank', rel: 'noopener' });
  const send = button('btn wide', '그룹에 공유', () => { dialog.close(); document.dispatchEvent(new CustomEvent('share-clip', { detail: item ?? { kind: post.kind, title: title || NAMES[post.kind], text: '', from: '', url: post.url } })); });
  if (places.length) {
    fill(dialog, '앱에 정리된 곳이에요', () => dialog.close(), title && el('p', 'sub', title), el('ul', 'fav-pick', ...places.map(place => row(place, place.w, () => { dialog.close(); window.app.openPlace(place.id); }))), send, open);
    return;
  }
  fill(dialog, '아직 정리하지 않은 게시물이에요', () => dialog.close(), title && el('p', 'sub', title), el('p', 'sub', '조사를 맡기면 게시물에 나온 가게를 찾아서 지도에 넣어요.'),
    button('btn key wide', '나온 곳 조사하기', () => openWanted({ name: (title || `${NAMES[post.kind]}에 나온 곳`).slice(0, 60), hint: post.url })), send, open);
}

async function showSpot(dialog, spot, text) {
  const known = findPlace(window.app.all(), spot);
  if (known) { dialog.close(); window.app.openPlace(known.id); showToast('앱에 있는 곳이에요'); return; }
  const name = spot.name || '이름 없는 위치';
  const other = spot.at && findPlace(await window.app.shopsNear(spot.at), spot);
  const ask = button('btn key wide', '이곳 조사하기', () => openWanted({ name: name.slice(0, 60), hint: spot.at ? spot.at.join(', ') : text.slice(0, 300) }));
  const map = spot.at && button('btn wide', '지도에서 보기', () => { dialog.close(); if (other) window.app.openPoi(other); else window.app.openSpot({ lat: spot.at[0], lng: spot.at[1], name }); });
  const find = !spot.at && spot.name && button('btn wide', '앱에서 검색하기', () => { dialog.close(); window.app.find(spot.name); });
  fill(dialog, name, () => dialog.close(), el('p', 'sub', '아직 조사하지 않은 곳이에요. 조사를 맡기면 후기, 메뉴, 가격, 영업시간을 찾아서 지도에 넣어요.'), ask, map, find);
}

export async function openAdd(text) {
  const { link: url, title } = readShare(text);
  const dialog = openSheet();
  const post = postId(url);
  if (post) return showPost(dialog, post, title);
  let maps = readMaps(url);
  if (SHORT.test(url)) {
    fill(dialog, '주소를 확인하고 있어요', () => dialog.close(), el('div', 'loading', el('i'), el('i'), el('i')));
    if (me.state === 'in') maps = readMaps((await openLink(url).catch(() => null))?.url ?? '');
    if (!dialog.isConnected) return undefined;
  }
  if (maps || title) return showSpot(dialog, { name: title || maps?.name || '', at: maps?.at ?? null, sure: maps?.sure ?? false, ...(maps?.name && !title ? { name: maps.name } : {}) }, text);
  fill(dialog, '알아볼 수 없는 주소예요', () => dialog.close(), el('p', 'sub', '구글 지도, 유튜브, 인스타그램 주소를 넣어 주세요. 다른 사이트는 가게 이름과 함께 조사를 맡길 수 있어요.'), button('btn key wide', '조사 맡기기', () => openWanted({ name: '', hint: url })));
  return undefined;
}

/* 아이폰처럼 다른 앱의 공유 목록에 나오지 않는 휴대폰에서는 주소를 붙여 넣습니다. */
export function openPaste() {
  const dialog = openSheet();
  const alert = alertLine();
  const box = input({ name: 'url', placeholder: '주소 붙여넣기', autocapitalize: 'none', inputMode: 'url' });
  const go = () => { if (!box.value.trim()) { alert.textContent = '주소를 넣어 주세요'; return; } openAdd(box.value.trim()); };
  const paste = navigator.clipboard?.readText && button('btn wide', '복사한 주소 붙여넣기', async () => { box.value = await navigator.clipboard.readText().catch(() => ''); if (box.value.trim()) go(); else alert.textContent = '복사한 주소를 읽지 못했어요. 칸을 길게 눌러 붙여 넣어 주세요'; });
  box.addEventListener('keydown', event => { if (event.key === 'Enter') go(); });
  fill(dialog, '주소로 찾기', () => dialog.close(), el('p', 'sub', '구글 지도, 유튜브, 인스타그램 주소를 넣으면 앱에 있는 곳인지 찾아봐요. 없으면 조사를 맡길 수 있어요.'), field('주소', box), alert, button('btn key wide', '찾기', go), paste,
    el('p', 'sub', '안드로이드 앱은 구글 지도나 유튜브에서 공유를 누르고 도쿄 여행을 고르면 바로 열려요.'), button('text center', '구글 지도에 저장해 둔 곳 가져오기', openImport));
}

/* 구글 지도 저장 목록 */
async function readFiles(files) {
  const all = [];
  for (const file of files) {
    const parts = /\.zip$/i.test(file.name) ? await unzip(await file.arrayBuffer()) : [{ name: file.name, text: await file.text() }];
    for (const part of parts) all.push(...readList(part.name, part.text));
  }
  const seen = new Set();
  return all.filter(item => { const key = `${item.name}${item.at ?? ''}`; if (seen.has(key)) return false; seen.add(key); return true; });
}
const inTokyo = item => !item.at || (item.at[0] > 35.4 && item.at[0] < 35.95 && item.at[1] > 139.3 && item.at[1] < 140.1);

function openImport() {
  const dialog = openSheet();
  const alert = alertLine();
  const box = Object.assign(el('input'), { type: 'file', accept: '.zip,.csv,.json,.geojson,.kml,application/zip,text/csv,application/json', multiple: true, hidden: true });
  const steps = el('ol', 'steps', el('li', '', '아래 단추로 구글 테이크아웃을 열고 저장한 곳이 있는 계정으로 들어가요.'), el('li', '', '모두 선택 해제를 누른 다음 저장됨과 지도(내 장소)만 골라요.'), el('li', '', '내보내기를 누르고, 메일로 온 주소에서 압축 파일을 받아요.'), el('li', '', '받은 파일을 여기서 골라요. 압축은 풀지 않아도 돼요.'));
  const body = el('div', '');
  const pick = button('btn key wide', '받은 파일 고르기', () => box.click());
  box.addEventListener('change', () => run(dialog, alert, async () => {
    const items = (await readFiles([...box.files])).filter(inTokyo);
    if (!items.length) throw new Error('도쿄에 저장한 곳을 찾지 못했어요. 저장됨이 들어 있는 파일인지 확인해 주세요');
    showFound(body, items);
  }));
  fill(dialog, '구글 지도에서 가져오기', () => dialog.close(), body, box, alert);
  body.append(el('p', 'sub', '구글 지도는 저장한 곳을 다른 앱에 바로 넘겨 주지 않아서 파일로 옮겨야 해요.'), steps, Object.assign(link('btn wide', 'https://takeout.google.com/', '구글 테이크아웃 열기'), { target: '_blank', rel: 'noopener' }), pick);
}

function showFound(body, items) {
  const found = new Map();
  const left = [];
  for (const item of items) { const place = findPlace(window.app.all(), { sure: true, ...item }); if (place) found.set(place.id, place); else left.push(item); }
  const have = new Set(window.app.favs());
  const fresh = [...found.values()].filter(place => !have.has(place.id));
  const keep = button('btn key wide', `${fresh.length}곳 찜하기`, async () => {
    window.app.setFavs([...have, ...fresh.map(place => place.id)]);
    if (me.state === 'in') await editFavs({ add: fresh.map(place => place.id) }).catch(error => showToast(error.message));
    keep.disabled = true;
    keep.textContent = '찜에 넣었어요';
  });
  const boxes = left.slice(0, 60).map(item => ({ item, box: Object.assign(el('input'), { type: 'checkbox' }) }));
  const most = 10;
  const ask = button('btn wide', '고른 곳 조사하기', async () => {
    const chosen = boxes.filter(({ box }) => box.checked && !box.disabled);
    if (!chosen.length || chosen.length > most) { showToast(chosen.length ? `한 번에 ${most}곳까지 맡길 수 있어요` : '조사할 곳을 골라 주세요'); return; }
    if (me.state !== 'in' || !group()) { location.hash = '#group'; return; }
    ask.disabled = true;
    try {
      for (const { item, box } of chosen) { await savePost(group().id, crypto.randomUUID(), { body: '', places: [{ kind: 'wanted', name: item.name.slice(0, 60), hint: item.at?.join(', ') ?? '' }] }); box.disabled = true; }
      await loadWanted();
      showToast(`${chosen.length}곳을 요청했어요`);
    } catch (error) { showToast(error.message); }
    ask.disabled = false;
  });
  body.replaceChildren(...[el('p', 'sub', `저장한 ${items.length}곳 중에서 ${found.size}곳이 앱에 있어요.${items.some(item => !item.at) ? ' 위치가 적혀 있지 않은 목록이라 다른 도시에서 저장한 곳도 섞여 있을 수 있어요.' : ''}`),
    fresh.length > 0 && el('ul', 'fav-pick', ...fresh.slice(0, 30).map(place => el('li', '', el('div', 'spot', el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k), el('small', '', place.w)))))), fresh.length > 0 && keep,
    left.length > 0 && el('h3', 'wanted-title', '아직 조사하지 않은 곳'), left.length > 0 && el('ul', 'order', ...boxes.map(({ item, box }) => el('li', '', el('label', 'pick-line', box, el('span', '', el('b', '', item.name)))))), left.length > 0 && ask].filter(Boolean));
}

// 설치 앱은 #add=글, 안드로이드에 설치한 웹앱은 ?title=&text=&url= 로 넘겨 줍니다.
let waiting = '';
function take() {
  const query = new URLSearchParams(location.search);
  const shared = ['title', 'text', 'url'].map(name => query.get(name)).filter(Boolean).join('\n');
  const hash = location.hash.startsWith('#add=') ? location.hash.slice(5) : '';
  if (!shared && !hash) return;
  try { waiting = hash ? decodeURIComponent(hash) : shared; } catch { waiting = ''; }
  history.replaceState(null, '', `${location.pathname}#home`);
  dispatchEvent(new HashChangeEvent('hashchange'));
  ready();
}
function ready() {
  if (!waiting || me.state === 'loading') return;
  const text = waiting;
  waiting = '';
  setTimeout(() => openAdd(text), 50);
}
export function start() {
  onMe(ready);
  addEventListener('hashchange', take);
  document.addEventListener('open-paste', openPaste);
  take();
}
