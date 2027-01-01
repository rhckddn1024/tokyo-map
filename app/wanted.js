/* 조사하기: 지도에 없는 곳을 요청합니다. 한 시간마다 요청을 모아 조사하고, 결과는 asked.json에 적힙니다. */
import { deletePost, getWanted, savePost } from './api.js';
import { group, me } from './me.js';
import { alertLine, ago, ask, button, el, field, fill, input, openSheet, run, showToast } from './ui.js';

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
  const name = input({ name: 'name', maxLength: 60, placeholder: '예: 이치란 시부야점', required: true, autocomplete: 'off' });
  const hint = input({ name: 'hint', maxLength: 300, placeholder: '동네, 인스타그램이나 구글 지도 링크', autocomplete: 'off' });
  name.value = (known.name ?? '').slice(0, 60);
  hint.value = (known.hint ?? '').slice(0, 300);
  const send = button('btn key wide', '조사 요청', () => form.requestSubmit());
  const form = el('form', 'form', field('이름', name), field('위치나 링크 (선택)', hint), alert, send);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!name.value.trim()) { alert.textContent = '이름을 적어 주세요'; name.focus(); return; }
    run(dialog, alert, async () => {
      await savePost(group().id, crypto.randomUUID(), { body: '', places: [{ kind: 'wanted', name: name.value.trim(), hint: hint.value.trim() }] });
      await loadWanted();
      dialog.close();
      showToast('요청했어요. 한두 시간 뒤에 확인해 보세요');
    });
  });
  const items = el('ul', 'wanted', ...list.map(item => row(item, true)));
  fill(dialog, '지도에 없는 곳 조사하기', () => dialog.close(),
    el('p', 'sub', '위치, 영업시간, 가격, 후기를 찾아서 지도에 추가해요. 한 시간마다 확인하니 한두 시간쯤 걸려요. 적은 내용은 공개되니 개인 정보는 쓰지 마세요.'),
    form, list.length > 0 && el('h3', 'wanted-title', '요청한 곳'), list.length > 0 && items);
}

export function wantedBox() {
  const current = group()?.id === of ? list : [];
  return el('section', 'home-part wanted-box', el('h2', '', '지도에 없는 곳이 있나요?'), el('p', 'sub', '이름을 알려 주거나 구글 지도, 유튜브, 인스타그램 주소를 넣으면 찾아서 지도에 추가해요.'),
    current.length > 0 && el('ul', 'wanted', ...current.slice(0, 3).map(item => row(item))), el('div', 'actions', button('btn', '이름으로 조사하기', () => openWanted()), button('btn', '주소로 찾기', () => document.dispatchEvent(new Event('open-paste')))));
}

document.addEventListener('want', event => openWanted(event.detail));
