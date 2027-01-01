// 캘린더, 메모, 그룹 화면이 같이 쓰는 부품입니다.
import { photoUrl } from './api.js';

export const NS = 'http://www.w3.org/2000/svg';

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function link(className, href, ...children) {
  const node = el('a', className, ...children);
  node.href = href;
  return node;
}

export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function iconButton(name, label, onClick) {
  const node = button('sq', '', onClick);
  node.setAttribute('aria-label', label);
  node.append(icon(name));
  return node;
}

export function alertLine() {
  const alert = el('p', 'alert');
  alert.setAttribute('role', 'alert');
  return alert;
}

export function field(label, control, hint) {
  return el('label', 'field', el('span', 'label', label), control, hint && el('span', 'hint', hint));
}

export function input(props) {
  return Object.assign(el('input', 'input'), { autocomplete: 'off' }, props);
}

// 역 번호판처럼 동그란 노선 색 테두리 안에 이름 첫 글자를 넣습니다.
export function face(person, size = '') {
  const node = el('span', `face ${size}`, [...person.name][0]?.toUpperCase() ?? '');
  node.style.setProperty('--line-color', `var(--line-${person.color})`);
  node.setAttribute('aria-hidden', 'true');
  if (person.photo) {
    const image = Object.assign(el('img'), { src: photoUrl(person.photo), alt: '' });
    image.addEventListener('error', () => image.remove());
    node.append(image);
  }
  return node;
}

let sheet = null;
export const currentSheet = () => sheet;
export const closeSheet = () => sheet?.close();

export function openSheet() {
  sheet?.close();
  const dialog = el('dialog', 'panel');
  dialog.setAttribute('aria-labelledby', 'panel-title');
  dialog.addEventListener('cancel', event => {
    if (dialog.dataset.busy) event.preventDefault();
  });
  // 지도도 Esc로 장소 상세를 닫으므로 창 밖으로 보내지 않습니다.
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog && !dialog.dataset.busy && !dialog.dataset.keep) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (sheet === dialog) sheet = null;
  });
  document.body.append(dialog);
  sheet = dialog;
  return dialog;
}

export function fill(dialog, title, onClose, ...parts) {
  const heading = el('h2', '', title);
  heading.id = 'panel-title';
  dialog.replaceChildren(el('div', 'panel-in', el('header', '', heading, iconButton('x', '닫기', onClose)), ...parts));
  if (!dialog.open) dialog.showModal();
}

export function setBusy(node, busy) {
  if (busy) node.dataset.busy = '1';
  else delete node.dataset.busy;
  for (const control of node.querySelectorAll('button')) control.disabled = busy;
}

// 서버에 보내는 단추: 기다리는 동안 막고, 실패하면 이유를 보여 줍니다.
export async function run(node, alert, task) {
  setBusy(node, true);
  alert.textContent = '';
  try {
    await task();
    return true;
  } catch (error) {
    alert.textContent = error.message;
    return false;
  } finally {
    setBusy(node, false);
  }
}

export function ask(title, text, action, task, look = 'btn danger') {
  const dialog = openSheet();
  const alert = alertLine();
  fill(dialog, title, () => dialog.close(),
    el('p', 'sub', text), alert,
    el('div', 'actions', button('btn', '취소', () => dialog.close()),
      button(look, action, async () => {
        if (await run(dialog, alert, task)) dialog.close();
      })));
}

let toast = null;
export function closeToast() {
  clearTimeout(toast?.timer);
  toast?.node.remove();
  toast = null;
}

export function showToast(text, action) {
  closeToast();
  action?.addEventListener('click', closeToast);
  const node = el('div', 'toast', el('p', '', text), action);
  node.setAttribute('role', 'status');
  document.body.append(node);
  toast = { node, timer: setTimeout(closeToast, 6000) };
}

export function segment(label, options, value, onPick) {
  const box = el('div', 'segment');
  box.setAttribute('role', 'tablist');
  box.setAttribute('aria-label', label);
  for (const [key, text] of options) {
    const tab = button('', text, () => onPick(key));
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', key === value);
    box.append(tab);
  }
  return box;
}

export function toggle(label, hint, on, onChange) {
  const box = Object.assign(el('input'), { type: 'checkbox', checked: on });
  box.setAttribute('role', 'switch');
  box.addEventListener('change', async () => {
    box.disabled = true;
    try {
      await onChange(box.checked);
    } catch (error) {
      box.checked = !box.checked;
      showToast(error.message);
    }
    box.disabled = false;
  });
  return el('label', 'toggle', el('span', '', el('b', '', label), hint && el('small', '', hint)), box, el('i'));
}

// 날짜는 도쿄 시간으로 정하고, 기기 시간대와 상관없이 UTC로 계산합니다.
const WEEK = '일월화수목금토';
export const utc = date => new Date(`${date}T00:00:00Z`);
export function shift(date, days) {
  const next = utc(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}
export function dateText(date) {
  const day = utc(date);
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일 (${WEEK[day.getUTCDay()]})`;
}
export function minutesText(min) {
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return [hours && `${hours}시간`, rest && `${rest}분`].filter(Boolean).join(' ');
}
const tokyo = time => new Date(new Date(time).getTime() + 9 * 36e5).toISOString();
export const today = () => tokyo(Date.now()).slice(0, 10);
export const clock = time => tokyo(time).slice(11, 16);
export function ago(time) {
  const min = Math.floor((Date.now() - new Date(time)) / 6e4);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}시간 전`;
  const date = tokyo(time).slice(0, 10);
  return `${utc(date).getUTCMonth() + 1}월 ${utc(date).getUTCDate()}일`;
}
