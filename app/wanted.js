/* 조사하기: 이름을 적으면 먼저 지도에서 찾아 보여 주고, 없으면 조사를 요청합니다. 하루 세 번 요청을 모아 조사하고, 결과는 asked.json에 적힙니다. */
import { deletePost, getWanted, savePost } from './api.js';
import { group, me } from './me.js';
import { alertLine, ago, ask, button, el, field, fill, icon, input, openSheet, run, showToast } from './ui.js';

let list = [];
let done = {};
let of = null;
const tell = () => document.dispatchEvent(new Event('plan-change'));

export async function loadWanted() {
  if (me.state !== 'in' || !group()) { list = []; return; }
  const id = group().id;
  try {
    const [next, results] = await Promise.all([getWanted(id), fetch('asked.json').then(response => response.json()).catch(() => done)]);
    [list, done, of] = [next.wanted, results, id];
    tell();
  } catch { /* 인터넷이 없으면 다음에 다시 봅니다. */ }
}

// 결과: { state: 'added' | 'none', place: 'p743', note }
function stateOf(item) {
  const result = done[item.id];
  const place = result?.place && window.app?.place(result.place);
  if (result?.state === 'added' && place) return { text: '지도에 추가했어요', place, look: 'on' };
  if (result?.state === 'added') return { text: '추가했어요. 앱을 다시 열면 보여요', look: 'on' };
  if (result?.state === 'none') return { text: result.note || '찾지 못했어요', look: 'off' };
  return { text: '조사 중이에요', look: 'wait' };
}

function row(item, redraw) {
  const state = stateOf(item);
  const text = el('span', '', el('b', '', item.name), el('small', '', `${state.text}, ${ago(item.made)} 요청`));
  const open = state.place ? button('wanted-row', '', () => window.app.openPlace(state.place.id)) : el('div', 'wanted-row');
  open.append(el('i', `dot ${state.look}`), text);
  const mine = item.user === me.user.id && redraw && button('text', '지우기', () => ask('요청을 지울까요?', '이미 지도에 추가된 곳은 그대로 남아요.', '지우기', async () => {
    await deletePost(group().id, item.id);
    await loadWanted();
  }));
  return el('li', '', open, mine);
}

export function openWanted(known = {}) {
  if (me.state !== 'in' || !group()) { location.hash = '#group'; return; }
  const dialog = openSheet();
  const alert = alertLine();
  const name = input({ name: 'name', maxLength: 60, placeholder: '가게 이름이나 메뉴', required: true, autocomplete: 'off' });
  const hint = input({ name: 'hint', maxLength: 300, placeholder: '동네, 인스타그램이나 구글 지도 링크', autocomplete: 'off' });
  name.value = (known.name ?? '').slice(0, 60);
  hint.value = (known.hint ?? '').slice(0, 300);
  // 이름을 적는 동안 이미 있는 곳을 찾습니다. 늦게 온 결과는 버립니다.
  const found = el('div', 'wanted-found');
  found.setAttribute('aria-live', 'polite');
  let turn = 0;
  let wait = 0;
  let auto = '';
  const spot = (place, text, mark, action) => {
    const node = button('spot', '', action);
    node.append(el('i', place.c, icon(place.c)), el('span', '', el('b', '', place.k), el('small', '', text)), mark);
    return el('li', '', node);
  };
  const far = place => (place.min <= 45 ? `걸어서 ${place.min}분` : `${(place.d / 1000).toFixed(1)}km`);
  const search = async () => {
    const mine = ++turn;
    const text = name.value.trim();
    if (text.length < 2 || /^https?:/.test(text) || !window.app?.lookup) { found.replaceChildren(); return; }
    const { known: here, rest } = await window.app.lookup(text);
    if (mine !== turn) return;
    found.replaceChildren(...[
      here.length > 0 && el('h3', 'wanted-title', '지도에 있는 곳'),
      here.length > 0 && el('ul', 'spots', ...here.map(place => spot(place, [place.gs && `★ ${place.gs.toFixed(1)}`, far(place), place.w].filter(Boolean).join(', '), icon('next'), () => { dialog.close(); window.app.openPlace(place.id); }))),
      rest.length > 0 && el('h3', 'wanted-title', '아직 조사하지 않은 곳'),
      rest.length > 0 && el('ul', 'spots', ...rest.map(place => spot(place, [place.kind, place.j !== place.k && place.j, far(place)].filter(Boolean).join(', '), icon('plus'), () => {
        name.value = (place.k === place.j ? place.k : `${place.k} (${place.j})`).slice(0, 60);
        hint.value = auto = `${place.kind}, ${place.g.join(', ')}`;
        turn++;
        found.replaceChildren(el('p', 'sub', '위치까지 넣었어요. 아래 단추를 누르면 이 가게를 조사해요.'));
        send.scrollIntoView({ block: 'nearest' });
      }))),
      !here.length && !rest.length && el('p', 'sub', '지도에 없는 곳이에요. 아래에서 조사를 요청하세요.'),
    ].filter(Boolean));
  };
  const send = button('btn key wide', '조사 요청', () => form.requestSubmit());
  const form = el('form', 'form', field('이름', name), found, field('위치나 링크 (선택)', hint), alert, send);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!name.value.trim()) { alert.textContent = '이름을 적어 주세요'; name.focus(); return; }
    run(dialog, alert, async () => {
      await savePost(group().id, crypto.randomUUID(), { body: '', places: [{ kind: 'wanted', name: name.value.trim(), hint: hint.value.trim() }] });
      await loadWanted();
      dialog.close();
      showToast('요청했어요. 다음 확인 때 조사해서 넣어요');
    });
  });
  name.addEventListener('input', () => { if (auto && hint.value === auto) hint.value = auto = ''; clearTimeout(wait); wait = setTimeout(search, 200); });
  const items = el('ul', 'wanted', ...list.map(item => row(item, true)));
  fill(dialog, '조사하기', () => dialog.close(),
    el('p', 'sub', '지도에 없는 곳은 위치, 영업시간, 가격, 후기를 찾아서 넣어요. 오전 7시, 오후 3시, 오후 11시쯤 요청을 확인해요. 적은 내용은 공개되니 개인 정보는 쓰지 마세요.'),
    form, list.length > 0 && el('h3', 'wanted-title', '요청한 곳'), list.length > 0 && items);
}

export function wantedBox() {
  const current = group()?.id === of ? list : [];
  return el('section', 'home-part wanted-box', el('h2', '', '지도에 없는 곳이 있나요?'), el('p', 'sub', '이름을 알려 주거나 구글 지도, 유튜브, 인스타그램 주소를 넣으면 찾아서 지도에 추가해요.'),
    current.length > 0 && el('ul', 'wanted', ...current.slice(0, 3).map(item => row(item))), el('div', 'actions', button('btn', '이름으로 조사하기', () => openWanted()), button('btn', '주소로 찾기', () => document.dispatchEvent(new Event('open-paste')))));
}

document.addEventListener('want', event => openWanted(event.detail));
