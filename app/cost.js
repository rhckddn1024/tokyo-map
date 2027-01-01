import * as api from './api.js';
import { group, me, person } from './me.js';
import { alertLine, ask, button, dateText, el, face, field, fill, icon, iconButton, input, link, openSheet, run, shift, showToast, today } from './ui.js';

/* 그룹 경비: 누가 냈고 누구와 나눴는지 적으면, 누가 누구에게 얼마를 보내면 되는지 계산합니다. */
let costs = null;
let costsOf = '';
const yen = value => `${value.toLocaleString('ko-KR')}엔`;
const won = value => window.app?.won(value) ?? '';

export async function loadCosts() {
  const id = group()?.id;
  if (!id) return;
  const next = (await api.getCosts(id)).costs;
  if (id === group()?.id) [costs, costsOf] = [next, id];
}

// 1엔 단위로 나누고, 나누어떨어지지 않는 만큼은 앞사람부터 1엔씩 더 냅니다.
export function balance(list) {
  const net = new Map();
  const add = (user, value) => net.set(user, (net.get(user) ?? 0) + value);
  for (const item of list) {
    const each = Math.floor(item.yen / item.for.length);
    const left = item.yen - each * item.for.length;
    add(item.by, item.yen);
    [...item.for].sort().forEach((user, i) => add(user, -(each + (i < left ? 1 : 0))));
  }
  return net;
}

// 받을 돈이 가장 많은 사람과 보낼 돈이 가장 많은 사람을 차례로 맞춰서 보내는 횟수를 줄입니다.
export function transfers(net) {
  const rest = [...net].map(([user, value]) => ({ user, value })).filter(one => one.value);
  const list = [];
  while (rest.some(one => one.value > 0)) {
    rest.sort((a, b) => a.value - b.value || (a.user < b.user ? -1 : 1));
    const [from, to] = [rest[0], rest.at(-1)];
    const value = Math.min(-from.value, to.value);
    list.push({ from: from.user, to: to.user, yen: value });
    from.value += value;
    to.value -= value;
  }
  return list;
}

const mine = () => (costs && costsOf === group()?.id ? costs : null);

/* 그룹 화면 위쪽에 붙는 줄 */
export function costLink() {
  const list = mine();
  const total = (list ?? []).filter(item => !item.paid).reduce((sum, item) => sum + item.yen, 0);
  const my = list ? balance(list).get(me.user.id) ?? 0 : 0;
  const node = link('next-card', '#group/cost', icon('wallet'), el('span', '', el('b', '', '경비 정산'),
    el('small', '', !total ? '쓴 돈을 적으면 누가 얼마를 보내야 하는지 계산해요' : `지금까지 ${yen(total)}${my > 0 ? `, 내가 받을 돈 ${yen(my)}` : my < 0 ? `, 내가 보낼 돈 ${yen(-my)}` : ', 보낼 돈 없음'}`)), icon('next'));
  return el('div', 'cost-link', node);
}

const dropCost = (item, redraw) => ask(item.paid ? '보낸 기록을 지울까요?' : '이 내역을 지울까요?', '정산 금액도 다시 계산돼요.', '삭제', async () => {
  await api.deletePost(group().id, item.id);
  await loadCosts();
  redraw();
});

function openCost(item, redraw) {
  const dialog = openSheet();
  const alert = alertLine();
  const members = group().members;
  const money = input({ name: 'yen', inputMode: 'numeric', required: true, placeholder: '0', autocomplete: 'off', value: item ? item.yen.toLocaleString('ko-KR') : '' });
  const note = el('p', 'sub cost-won');
  const amount = () => Number(money.value.replace(/\D/g, ''));
  const draw = () => {
    const count = form.querySelectorAll('[name=for]:checked').length;
    money.value = amount() ? amount().toLocaleString('ko-KR') : '';
    note.textContent = amount() ? [won(amount()), count > 1 && `한 사람에 ${yen(Math.ceil(amount() / count))}`].filter(Boolean).join(', ') : '';
  };
  const title = input({ name: 'title', required: true, maxLength: 40, placeholder: '예: 저녁 라멘', autocomplete: 'off', value: item?.title ?? '' });
  const pick = (type, name, on) => el('div', 'cost-people', ...members.map(member => {
    const box = Object.assign(el('input'), { type, name, value: member.id, checked: on(member.id) });
    return el('label', '', box, face(member, 'small'), el('span', '', member.name));
  }));
  const days = el('select', 'input');
  days.name = 'day';
  const last = item?.day ?? today();
  days.append(...Array.from({ length: 31 }, (_, i) => shift(today(), -i)).concat(last).filter((day, i, all) => all.indexOf(day) === i).map(day => new Option(dateText(day), day, false, day === last)));
  const submit = el('button', 'btn key wide', item ? '저장' : '추가');
  submit.type = 'submit';
  const form = el('form', '', field('금액 (엔)', money), note, field('내용', title), field('날짜', days),
    el('fieldset', '', el('legend', 'label', '낸 사람'), pick('radio', 'by', id => id === (item?.by ?? me.user.id))),
    el('fieldset', '', el('legend', 'label', '나눌 사람'), pick('checkbox', 'for', id => !item || item.for.includes(id))),
    alert, el('div', 'actions', item && button('btn danger', '삭제', () => dropCost(item, redraw)), submit));
  form.addEventListener('input', draw);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    if (!data.getAll('for').length) { alert.textContent = '나눌 사람을 골라 주세요'; return; }
    await run(form, alert, async () => {
      await send({ id: item?.id, title: title.value, yen: amount(), day: data.get('day'), by: data.get('by'), for: data.getAll('for') });
      dialog.close();
      redraw();
    });
  });
  fill(dialog, item ? '경비 수정' : '경비 추가', () => dialog.close(), form);
  draw();
  if (!item) money.focus();
}

async function send({ id = crypto.randomUUID(), ...item }) {
  await api.savePost(group().id, id, { body: '', photos: [], places: [{ kind: 'cost', ...item }] });
  await loadCosts();
}

export function drawCosts(redraw) {
  const list = mine();
  const head = el('header', 'head sub-head', iconButton('back', '그룹으로 돌아가기', () => { location.hash = '#group'; }), el('h1', '', '경비 정산'));
  const add = button('btn key wide', '경비 추가', () => openCost(null, redraw));
  if (!list) return [head, el('div', 'loading', el('i'), el('i'), el('i'))];
  if (!list.length) return [head, el('div', 'blank', el('h2', '', '적어 둔 경비가 없어요'), el('p', 'sub', '한 사람이 먼저 낸 돈을 적어 두면, 나중에 누가 누구에게 얼마를 보내면 되는지 계산해요.')), el('div', 'plan-add', add)];
  const spent = list.filter(item => !item.paid);
  const total = spent.reduce((sum, item) => sum + item.yen, 0);
  const todo = transfers(balance(list));
  const moves = todo.length ? el('ul', 'cost-moves', ...todo.map(({ from, to, yen: value }) => {
    const done = button('btn', '보냈어요', () => ask(`${person(from).name} 님이 ${person(to).name} 님에게 보냈나요?`, `${yen(value)}을 보낸 기록을 남기고 남은 금액에서 빼요.`, '기록', async () => {
      await send({ title: '보낸 돈', yen: value, day: today(), by: from, for: [to], paid: true });
      redraw();
      showToast('보낸 돈을 기록했어요');
    }, 'btn key'));
    return el('li', '', face(person(from), 'small'), el('span', '', el('b', '', `${person(from).name} → ${person(to).name}`), el('small', '', [yen(value), won(value)].filter(Boolean).join(', '))), done);
  })) : el('p', 'sub', '모두 정산했어요. 보낼 돈이 없어요.');
  const paid = new Map();
  const used = new Map();
  for (const item of spent) {
    paid.set(item.by, (paid.get(item.by) ?? 0) + item.yen);
    for (const user of item.for) used.set(user, (used.get(user) ?? 0) + item.yen / item.for.length);
  }
  const people = [...new Set([...group().members.map(member => member.id), ...paid.keys(), ...used.keys()])];
  const table = el('ul', 'cost-sum', ...people.map(id => el('li', '', face(person(id), 'small'), el('b', '', person(id).name),
    el('span', '', el('small', '', '낸 돈'), yen(paid.get(id) ?? 0)), el('span', '', el('small', '', '쓴 돈'), yen(Math.round(used.get(id) ?? 0))))));
  const days = [...new Set(list.map(item => item.day))].sort().reverse();
  const rows = days.flatMap(day => {
    const items = list.filter(item => item.day === day);
    const sum = items.filter(item => !item.paid).reduce((all, item) => all + item.yen, 0);
    return [el('h3', '', dateText(day), sum > 0 && el('small', '', yen(sum))), el('ul', 'cost-list', ...items.map(item => {
      const names = item.for.length === group().members.length ? '모두' : item.for.map(id => person(id).name).join(', ');
      const text = item.paid ? `${person(item.by).name} → ${names}` : `${person(item.by).name}, ${item.for.length === 1 && item.for[0] === item.by ? '혼자 씀' : `${names} 나눔`}`;
      const node = button('', '', () => (item.user === me.user.id ? (item.paid ? dropCost(item, redraw) : openCost(item, redraw)) : showToast(`${person(item.user).name} 님이 적은 내역이라 수정할 수 없어요`)));
      node.append(face(person(item.by), 'small'), el('span', '', el('b', '', item.title), el('small', '', text)), el('strong', '', yen(item.yen)));
      return el('li', item.paid ? 'paid' : '', node);
    }))];
  });
  return [head, el('div', 'cost-total', el('small', '', '지금까지 쓴 돈'), el('strong', '', yen(total)), el('span', '', won(total))), add,
    el('h2', '', '보낼 돈'), moves, el('h2', '', '사람별'), table, el('h2', '', '내역'), ...rows];
}
