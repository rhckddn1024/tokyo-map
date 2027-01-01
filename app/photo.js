/* 사진 번역: 찍은 사진을 서버의 AI가 읽고 한국에서 쓰는 말로 바꿔 줍니다. */
import { translatePhoto } from './api.js';
import { shrink } from './attach.js';
import { me } from './me.js';
import { button, el, fill, icon, openSheet } from './ui.js';

const pick = camera => new Promise(resolve => {
  const box = Object.assign(el('input'), { type: 'file', accept: 'image/*', hidden: true });
  if (camera) box.setAttribute('capture', 'environment');
  const done = file => { box.remove(); resolve(file); };
  box.addEventListener('change', () => done(box.files[0]));
  box.addEventListener('cancel', () => done(null));
  document.body.append(box);
  box.click();
});

const big = (name, text, action) => { const node = button('btn photo-go', '', action); node.append(icon(name), text); return node; };

function row({ ja, ko, price, note }) {
  const text = el('p', '', ja);
  text.lang = 'ja';
  return el('li', '', el('div', '', el('b', '', ko), price && el('strong', '', price)), note && el('small', '', note), ja && text);
}

export function openPhoto() {
  if (me.state !== 'in') { location.hash = '#group'; return; }
  const dialog = openSheet();
  const body = el('div', 'photo-body');
  let turn = 0;
  const take = async camera => {
    const file = await pick(camera);
    if (!file || !dialog.isConnected) return;
    const mine = ++turn;
    let url = '';
    try {
      const blob = await shrink(file, 1600);
      url = URL.createObjectURL(blob);
      const shot = Object.assign(el('img', 'photo-shot'), { src: url, alt: '찍은 사진' });
      const wait = el('p', 'photo-wait', '사진을 읽고 있어요. 글자가 많으면 30초쯤 걸려요.');
      wait.setAttribute('role', 'status');
      body.replaceChildren(shot, wait);
      const result = await translatePhoto(blob);
      if (mine !== turn) return;
      body.replaceChildren(shot, el('h3', '', result.kind || '사진 속 글'), result.summary && el('p', 'photo-sum', result.summary),
        result.items.length > 0 ? el('ul', 'photo-list', ...result.items.map(row)) : el('p', 'sub', '사진에서 일본어를 찾지 못했어요.'),
        result.unclear && el('p', 'sub', result.unclear),
        el('p', 'sub', 'AI가 옮긴 거라 틀릴 수 있어요. 알레르기, 약, 돈처럼 중요한 건 직원에게 한 번 더 물어보세요.'));
      dialog.scrollTop = 0;
    } catch (error) {
      if (mine === turn) body.replaceChildren(el('p', 'alert', error.message));
    } finally { if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); }
  };
  body.append(el('p', 'sub', '메뉴판이나 안내문을 찍으면 한국 가게에 적혀 있을 법한 말로 바꿔 줘요. 글자가 화면에 꽉 차게 찍으면 더 정확해요. 사진은 번역한 뒤에 저장하지 않아요.'));
  fill(dialog, '사진 번역', () => dialog.close(), el('div', 'photo-acts2', big('photo', '사진 찍기', () => take(true)), big('memo', '앨범에서 고르기', () => take(false))), body);
  dialog.addEventListener('close', () => { turn++; });
}
