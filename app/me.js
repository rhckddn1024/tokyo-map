// 로그인, 프로필, 지금 보고 있는 그룹. 다른 화면은 onMe로 바뀐 것을 듣습니다.
import * as api from './api.js';
import { alertLine, button, closeSheet, el, face, field, fill, icon, input, openSheet, run, showToast } from './ui.js';

export const me = { state: 'loading', user: null, groups: [], watch: false, problem: '' };
const GROUP = 'stay-group';
const listeners = new Set();
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* 저장하지 못해도 화면은 동작합니다. */ } };

export const onMe = listener => listeners.add(listener);
const tell = () => { for (const listener of listeners) listener(); };

export const group = () => me.groups.find(item => item.id === read(GROUP)) ?? me.groups[0] ?? null;
export function pickGroup(id) {
  write(GROUP, id);
  tell();
}
export const person = id => group()?.members.find(member => member.id === id) ?? (id === me.user?.id ? me.user : { id, name: '나간 사람', color: 7 });

export async function loadMe() {
  try {
    const next = await api.getMe();
    Object.assign(me, { state: 'in', user: next.user, groups: next.groups, watch: next.watch === true, problem: '' });
    if (!api.offlineSince()) syncFavs(next.favs);
  } catch (error) {
    if (error.status === 401) signedOut();
    else {
      if (me.state !== 'in') me.state = 'off';
      me.problem = error.message;
    }
  }
  tell();
}

// 다른 사람이 새로 들어오거나 공개 설정을 바꿨을 때 구성원 목록을 맞춥니다.
export async function checkGroups() {
  const next = await api.getMe();
  if (me.state !== 'in' || JSON.stringify(next.groups) === JSON.stringify(me.groups)) return;
  me.groups = next.groups;
  tell();
}

export function signedOut() {
  Object.assign(me, { state: 'out', user: null, groups: [], watch: false, problem: '' });
  write('stay-synced', null);
  api.clearSaved();
}

// 이 기기에 있던 찜은 처음 로그인할 때 계정에 합치고, 그 뒤로는 계정을 기준으로 맞춥니다.
let queue = Promise.resolve();
async function syncFavs(server) {
  if (!window.app) {
    document.addEventListener('app-ready', () => syncFavs(server), { once: true });
    return;
  }
  const mine = window.app.favs();
  if (read('stay-synced') === me.user.id) {
    window.app.setFavs(server);
    return;
  }
  const add = mine.filter(id => !server.includes(id));
  window.app.setFavs([...server, ...add]);
  try {
    if (add.length) await api.editFavs({ add });
    write('stay-synced', me.user.id);
  } catch { /* 다음에 열 때 다시 합칩니다. */ }
}

document.addEventListener('favs-change', ({ detail: { add = [], remove = [] } }) => {
  if (me.state !== 'in') return;
  queue = queue.then(() => api.editFavs({ add, remove })).catch(error => {
    if (error.status === 401) {
      signedOut();
      tell();
    } else write('stay-synced', null);
  });
});

addEventListener('online', () => { if (api.offlineSince() || me.state === 'off') loadMe(); });

export async function leave() {
  await api.logout().catch(error => { if (error.status !== 401) throw error; });
  signedOut();
  tell();
}

/* 로그인과 가입 */
let mode = 'login';

function showRecovery(code) {
  const dialog = openSheet();
  dialog.dataset.keep = '1';
  const text = code.match(/.{4}/g).join('-');
  const copy = button('btn', '복사', async () => {
    await navigator.clipboard.writeText(text).then(() => { copy.textContent = '복사했어요'; }, () => { copy.textContent = '길게 눌러 복사하세요'; });
  });
  fill(dialog, '복구 코드를 적어 두세요', () => dialog.close(),
    el('p', 'sub', '비밀번호를 잊었을 때 필요한 코드예요. 다시 볼 수 없으니 캡처하거나 메모해 두세요.'),
    el('p', 'code', text),
    el('div', 'actions', copy, button('btn key', '적어 뒀어요', () => dialog.close())));
}

const COLORS = 8;
export function colorPicker(value) {
  const box = el('fieldset', 'colors', el('legend', 'label', '내 노선 색'));
  for (let color = 0; color < COLORS; color++) {
    const radio = Object.assign(el('input'), { type: 'radio', name: 'color', value: color, checked: color === value });
    radio.setAttribute('aria-label', `색 ${color + 1}`);
    const dot = el('span');
    dot.style.setProperty('--line-color', `var(--line-${color})`);
    box.append(el('label', '', radio, dot));
  }
  return box;
}

export function drawAuth(reason) {
  const alert = alertLine();
  const id = input({ name: 'login', required: true, minLength: 3, maxLength: 20, pattern: '[A-Za-z0-9_]+', autocapitalize: 'none', spellcheck: false, autocomplete: 'username', title: '영어, 숫자, 밑줄' });
  const password = input({ name: 'password', type: 'password', required: true, minLength: 8, autocomplete: mode === 'login' ? 'current-password' : 'new-password' });
  const swap = next => button('text', { login: '로그인', signup: '새로 가입하기', recover: '비밀번호를 잊었어요' }[next], () => { mode = next; tell(); });
  const titles = { login: '로그인', signup: '가입', recover: '비밀번호 바꾸기' };
  const parts = {
    login: () => [field('아이디', id), field('비밀번호', password)],
    signup: () => [
      field('이름', input({ name: 'name', required: true, maxLength: 12 }), '그룹 사람들에게 보이는 이름이에요.'),
      field('아이디', id, '영어, 숫자, 밑줄로 3자 이상'), field('비밀번호', password, '8자 이상'), colorPicker(Math.floor(Math.random() * COLORS)),
    ],
    recover: () => [field('아이디', id), field('복구 코드', input({ name: 'code', required: true, autocapitalize: 'characters' }), '가입할 때 받은 12자리 코드예요.'), field('새 비밀번호', password, '8자 이상')],
  }[mode]();
  const submit = el('button', 'btn key wide', { login: '로그인', signup: '가입하기', recover: '바꾸고 로그인' }[mode]);
  submit.type = 'submit';
  const form = el('form', 'stack', ...parts, alert, submit);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    let code = '';
    const done = await run(form, alert, async () => {
      if (mode === 'login') await api.login(data.login, data.password);
      else if (mode === 'signup') code = (await api.signup({ ...data, color: Number(data.color) })).recovery;
      else code = (await api.recover(data.login, data.code, data.password)).recovery;
    });
    if (!done) return;
    mode = 'login';
    await loadMe();
    if (code) showRecovery(code);
  });
  return el('div', 'auth',
    el('h1', '', titles[mode]), el('p', 'sub', reason), form,
    el('div', 'swaps', ...['login', 'signup', 'recover'].filter(key => key !== mode).map(swap)));
}

/* 그룹이 없을 때 */
export function openGroupForm(kind) {
  const dialog = openSheet();
  const alert = alertLine();
  const make = kind === 'make';
  const box = make
    ? input({ name: 'value', required: true, maxLength: 20, placeholder: '예: 도쿄 한달살이' })
    : input({ name: 'value', required: true, autocapitalize: 'characters', placeholder: '예: 7KQ2-MW9P' });
  const submit = el('button', 'btn key wide', make ? '만들기' : '들어가기');
  submit.type = 'submit';
  const form = el('form', 'stack', field(make ? '그룹 이름' : '초대 코드', box), alert, submit);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    let id = '';
    if (await run(dialog, alert, async () => { ({ id } = await (make ? api.addGroup : api.joinGroup)(box.value)); })) {
      write(GROUP, id);
      closeSheet();
      loadMe();
    }
  });
  fill(dialog, make ? '그룹 만들기' : '그룹 들어가기', () => dialog.close(), form);
}

// 이미 있는 그룹에서 골라 가입합니다. 바로 들어가는 그룹이 아니면 그룹 사람이 수락할 때까지 기다립니다.
export function openGroupList() {
  const dialog = openSheet();
  const alert = alertLine();
  const list = el('ul', 'people', el('li', '', el('span', 'sub', '불러오는 중이에요.')));
  const row = item => {
    const act = button(item.asked ? 'btn' : 'btn key', item.asked ? '신청 취소' : item.door === 'open' ? '가입' : '가입 신청', async () => {
      const done = await run(dialog, alert, async () => {
        if (item.asked) await api.dropAsk(item.id, me.user.id);
        else if ((await api.askGroup(item.id)).joined) {
          write(GROUP, item.id);
          dialog.close();
          return loadMe();
        }
        return load();
      });
      if (done && !item.asked && item.door !== 'open') showToast('신청했어요. 그룹 사람이 수락하면 들어가요');
    });
    return el('li', '', el('div', 'who', el('b', '', item.name), el('small', '', `${item.owner} 님이 만든 그룹, ${item.count}명${item.asked ? ', 수락 기다리는 중' : ''}`)), act);
  };
  const load = async () => {
    const { groups } = await api.getGroups();
    list.replaceChildren(...groups.map(row));
    if (!groups.length) list.replaceChildren(el('li', '', el('span', 'sub', '가입할 수 있는 그룹이 없어요. 새로 만들어 보세요.')));
  };
  fill(dialog, '그룹 가입하기', () => dialog.close(), list, alert,
    el('div', 'actions', button('btn', '초대 코드 입력', () => openGroupForm('join')), button('btn', '새 그룹 만들기', () => openGroupForm('make'))));
  load().catch(error => { list.replaceChildren(); alert.textContent = error.message; });
}

export function drawNoGroup(text) {
  return el('div', 'blank',
    el('h2', '', '아직 그룹이 없어요'), el('p', 'sub', text),
    button('btn key wide', '그룹 가입하기', openGroupList),
    button('btn wide', '그룹 만들기', () => openGroupForm('make')),
    button('btn wide', '초대 코드로 들어가기', () => openGroupForm('join')));
}

// 로그인이나 그룹이 필요한 화면은 이 함수가 준 내용을 대신 보여 줍니다.
export function gate(reason, needGroup) {
  if (me.state === 'in' && (!needGroup || group())) return null;
  if (me.state === 'in') return [pageHead(needGroup.title), drawNoGroup(needGroup.text)];
  if (me.state === 'out') return [drawAuth(reason)];
  if (me.state === 'off') {
    return [el('div', 'blank', el('h2', '', '연결하지 못했어요'), el('p', 'sub', me.problem), button('btn', '다시 시도', () => { me.state = 'loading'; tell(); loadMe(); }))];
  }
  return [el('div', 'loading', el('i'), el('i'), el('i'))];
}

/* 화면 위쪽 제목 줄. 오른쪽에는 항상 내 프로필이 있습니다. */
export function pageHead(title, ...extra) {
  const profile = el('a', 'me-link', face(me.user));
  profile.href = `#group/p/${me.user.id}`;
  profile.setAttribute('aria-label', `${me.user.name}, 내 기록과 설정`);
  return el('header', 'head', el('h1', '', title), ...extra, profile);
}

export function groupSwitch() {
  if (me.groups.length < 2) return el('span', 'group-name', group().name);
  const select = el('select', '');
  select.setAttribute('aria-label', '그룹 바꾸기');
  select.append(...me.groups.map(item => new Option(item.name, item.id, false, item.id === group().id)));
  select.addEventListener('change', () => pickGroup(select.value));
  return el('span', 'group-name pick', select, icon('down'));
}
