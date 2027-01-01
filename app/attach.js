// 메모와 그룹 글에 붙이는 사진과 장소입니다.
import { photoUrl, savePhoto } from './api.js';
import { alertLine, button, el, field, fill, icon, input, link, openSheet, showToast } from './ui.js';

export const MAX_PHOTOS = 6;
const MAX_PLACES = 10;
const MAX_BYTES = 850_000;

// 긴 쪽을 줄여 JPEG로 바꿉니다. 이 과정에서 사진에 들어 있던 촬영 위치 정보도 빠집니다.
export async function shrink(file, longest, square = false) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('열 수 없는 사진이에요. 다른 사진을 골라 주세요'); });
  const side = Math.min(image.width, image.height);
  const [w, h] = square ? [side, side] : [image.width, image.height];
  const scale = Math.min(1, longest / Math.max(w, h));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.84, 0.7, 0.5, 0.3]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size < MAX_BYTES) return blob;
  }
  throw new Error('사진이 너무 커요. 다른 사진을 골라 주세요');
}

export function choosePhotos(multiple) {
  return new Promise(resolve => {
    const box = Object.assign(el('input'), { type: 'file', accept: 'image/*', multiple, hidden: true });
    const done = files => { box.remove(); resolve(files); };
    box.addEventListener('change', () => done([...box.files]));
    box.addEventListener('cancel', () => done([]));
    document.body.append(box);
    box.click();
  });
}

const placeOf = item => (item.id ? window.app?.place(item.id) : null);
export const placeName = item => (item.kind ? item.title || item.text : placeOf(item)?.k ?? item.name ?? '지도에 없는 장소');

/* 후기, 인스타 게시물, 영상, 메뉴 */
const KINDS = { review: ['talk', '후기'], insta: ['photo', '인스타'], video: ['video', '영상'], menu: ['conv', '메뉴'], vote: ['vote', '투표'] };
const same = (a, b) => (a.kind === 'vote' ? a.id === b.id : a.kind ? a.kind === b.kind && a.title === b.title && a.text === b.text : a.id ? a.id === b.id : !b.kind && a.lat === b.lat && a.lng === b.lng);

export function clipCard(item, plain) {
  const [name, label] = KINDS[item.kind] ?? KINDS.review;
  const place = item.place && window.app?.place(item.place);
  const out = item.url && Object.assign(link('text', item.url, item.kind === 'menu' ? '출처' : item.kind === 'video' ? '유튜브에서 보기' : '원문 보기'), { target: '_blank', rel: 'noopener' });
  const go = place && button('text', '지도에서 보기', () => window.app.openPlace(item.place));
  return el('div', 'clip', el('p', 'clip-by', icon(name), item.kind === 'review' && item.from ? item.from : [label, item.from].filter(Boolean).join(', ')),
    item.title && el('b', '', item.title), item.text && el('p', 'clip-text', item.text),
    !plain && (out || go) && el('div', 'clip-go', go, out));
}

function openItem(item) {
  if (item.id) window.app.openPlace(item.id);
  else window.app.openSpot(item);
}

function photo(id, count) {
  const image = Object.assign(el('img'), { src: photoUrl(id), alt: '', loading: 'lazy' });
  image.addEventListener('error', () => image.closest('button')?.classList.add('lost'));
  const node = button('', '', () => window.app.showPhoto(image.src));
  node.setAttribute('aria-label', count > 1 ? `사진 ${count}장 중 하나 크게 보기` : '사진 크게 보기');
  node.append(image);
  return node;
}

export function drawAttached({ photos, places = [] }, drawVote = null) {
  return [
    photos.length > 0 && el('div', `shots n${Math.min(photos.length, 3)}`, ...photos.map(id => photo(id, photos.length))),
    places.length > 0 && el('ul', 'spots', ...places.map(item => {
      if (item.kind === 'vote') return el('li', '', drawVote ? drawVote(item) : el('div', 'clip', el('p', 'clip-by', icon('vote'), '투표'), el('b', '', item.title), el('p', 'clip-text', item.options.map(one => one.text).join(', '))));
      if (item.kind) return el('li', '', clipCard(item));
      const node = button('spot', '', () => openItem(item));
      const place = placeOf(item);
      node.append(el('i', place?.c ?? '', icon(place?.c ?? 'map')), el('span', '', el('b', '', placeName(item)), el('small', '', place?.w ?? '지도에서 고른 위치')), icon('next'));
      return el('li', '', node);
    })),
  ].filter(Boolean);
}

// 글쓰기 화면 아래에 붙는 부분. value()로 지금 붙어 있는 것을 읽습니다.
export function attachBox(first, onlyPhotos = false, fresh = false, longest = 1400) {
  const state = { photos: [...first.photos], places: [...first.places] };
  const before = JSON.stringify(state);
  const strip = el('div', 'strip');
  let busy = 0;

  const removable = (node, name, take) => {
    const x = button('drop', '', () => { take(); draw(); });
    x.setAttribute('aria-label', `${name} 빼기`);
    x.append(icon('x'));
    node.append(x);
    return node;
  };
  const draw = () => {
    strip.replaceChildren(
      ...state.photos.map(id => removable(el('div', 'shot', Object.assign(el('img'), { src: photoUrl(id), alt: '' })), '사진', () => { state.photos = state.photos.filter(other => other !== id); })),
      ...Array.from({ length: busy }, () => el('div', 'shot wait')),
      ...state.places.map(item => removable(el('div', 'chosen', icon(item.kind ? KINDS[item.kind][0] : placeOf(item)?.c ?? 'map'), el('span', '', placeName(item))), placeName(item), () => { state.places = state.places.filter(other => other !== item); })));
    strip.hidden = !strip.children.length;
  };

  async function addPhotos() {
    const files = await choosePhotos(true);
    const room = MAX_PHOTOS - state.photos.length;
    if (files.length > room) showToast(`사진은 ${MAX_PHOTOS}장까지 붙일 수 있어요`);
    const list = files.slice(0, Math.max(0, room));
    busy += list.length;
    draw();
    for (const file of list) {
      try {
        const id = crypto.randomUUID();
        await savePhoto(id, await shrink(file, longest));
        state.photos.push(id);
      } catch (error) { showToast(error.message); }
      busy--;
      draw();
    }
  }
  const full = () => state.places.length >= MAX_PLACES && (showToast(`장소와 후기는 ${MAX_PLACES}개까지 붙일 수 있어요`), true);
  function add(item) {
    if (!item || full()) return false;
    if (!state.places.some(other => same(item, other))) state.places.push(item);
    draw();
    return true;
  }
  const addPlace = async () => { if (!full()) add(await window.app?.pick()); };
  const addVote = () => { if (!full()) openVote(add); };
  const addClip = () => { if (!full()) findClip(add); };
  const tool = (name, text, run) => { const node = button('tool', '', run); node.append(icon(name), text); return node; };
  draw();
  return {
    strip,
    tools: el('div', 'tools', tool('photo', '사진', addPhotos), !onlyPhotos && tool('map', '장소', addPlace), !onlyPhotos && tool('talk', '후기·게시물', addClip)),
    add,
    addVote,
    value: () => ({ photos: [...state.photos], places: [...state.places] }),
    changed: () => fresh || JSON.stringify(state) !== before,
    waiting: () => busy > 0,
  };
}

/* 글을 쓰다가 후기, 게시물, 영상, 메뉴를 검색해서 붙이는 창 */
function findClip(onPick) {
  const dialog = openSheet();
  const list = el('ul', 'clip-list');
  const note = alertLine();
  note.className = 'sub';
  const box = input({ type: 'search', placeholder: '가게 이름, 메뉴, 지역', enterKeyHint: 'search' });
  box.setAttribute('aria-label', '후기와 게시물 검색');
  const draw = () => {
    const word = box.value.trim();
    const found = word ? window.app.findClips(word) : [];
    note.textContent = !word ? '장소 후기, 인스타 게시물, 유튜브 영상, 편의점 메뉴를 찾아서 붙일 수 있어요.' : found.length ? '' : '검색 결과가 없어요. 다른 이름으로 검색해 보세요.';
    note.hidden = !note.textContent;
    list.replaceChildren(...found.map(item => {
      const node = button('clip-pick', '', () => { dialog.close(); onPick(item); });
      node.append(clipCard(item, true));
      return el('li', '', node);
    }));
  };
  box.addEventListener('input', draw);
  fill(dialog, '후기·게시물 붙이기', () => dialog.close(), box, note, list);
  draw();
  box.focus();
}

/* 투표 만들기 */
function openVote(onDone) {
  const dialog = openSheet();
  dialog.dataset.keep = '1';
  const alert = alertLine();
  const title = input({ maxLength: 80, placeholder: '예: 내일 점심 어디로 갈까?' });
  const list = el('div', 'vote-form');
  const line = () => {
    const box = input({ maxLength: 60, placeholder: `항목 ${list.children.length + 1}` });
    box.setAttribute('aria-label', box.placeholder);
    box.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      (box.nextElementSibling ?? (list.children.length < 8 ? line() : box)).focus();
    });
    list.append(box);
    more.hidden = list.children.length >= 8;
    return box;
  };
  const more = button('text', '항목 추가', () => line().focus());
  line(); line(); line();
  fill(dialog, '투표', () => dialog.close(), field('제목', title), el('span', 'label', '항목'), list, more, alert, button('btn key wide', '글에 붙이기', () => {
    const texts = [...new Set([...list.children].map(box => box.value.trim()).filter(Boolean))];
    if (!title.value.trim()) { alert.textContent = '투표 제목을 적어 주세요'; return; }
    if (texts.length < 2) { alert.textContent = '서로 다른 항목을 2개 이상 적어 주세요'; return; }
    onDone({ kind: 'vote', id: crypto.randomUUID(), title: title.value.trim(), options: texts.map(text => ({ text, users: [] })) });
    dialog.close();
  }));
  title.focus();
}
