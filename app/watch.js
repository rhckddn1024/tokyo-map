/* 어메이즈핏 시계 연결: 숫자 코드 발급, 연결 끊기, 시계로 보내기. 시계가 읽는 내용은 server/watch.js에 있습니다. */
import * as api from './api.js';
import { loadMe, me, onMe } from './me.js';
import { alertLine, ask, button, el, fill, icon, openSheet, showToast } from './ui.js';

const WAIT = 'stay-watch-home';
const store = (key, value) => { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch { /* 저장하지 못해도 화면은 동작합니다. */ } };
const waiting = () => { try { return localStorage.getItem(WAIT); } catch { return null; } };
const homePoint = () => { const [lat, lng] = window.app.home(); return { lat, lng }; };

export function openWatch() {
  const dialog = openSheet();
  const alert = alertLine();
  const code = el('p', 'code watch-code', '········');
  const left = el('p', 'sub');
  const again = button('btn wide', '새 코드 받기', () => issue());
  let until = 0;
  let asking = false;
  const issue = async () => {
    again.disabled = true;
    alert.textContent = '';
    try {
      const made = await api.watchCode(homePoint());
      until = Date.now() + 10 * 6e4;
      code.textContent = `${made.code.slice(0, 4)} ${made.code.slice(4)}`;
      tick();
    } catch (error) { alert.textContent = error.message; }
    again.disabled = false;
  };
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    left.textContent = !until ? '' : seconds ? `${Math.floor(seconds / 60)}분 ${seconds % 60}초 남았어요.` : '시간이 지나서 쓸 수 없는 코드예요. 새 코드를 받아 주세요.';
    code.classList.toggle('over', until > 0 && !seconds);
    return seconds;
  };
  // Zepp 앱에서 코드를 넣으면 이 화면도 바로 바뀝니다.
  const timer = setInterval(async () => {
    if (!dialog.isConnected) return clearInterval(timer);
    const seconds = tick();
    if (!until || asking || document.hidden || seconds % 3 || !dialog.isConnected) return;
    asking = true;
    const linked = await api.watchLinked().then(answer => answer.linked, () => false);
    asking = false;
    if (!linked || !dialog.isConnected) return;
    clearInterval(timer);
    dialog.close();
    await loadMe();
    showToast('시계를 연결했어요');
  }, 1000);
  dialog.addEventListener('close', () => clearInterval(timer));
  fill(dialog, '시계 연결', () => dialog.close(),
    el('p', 'sub', 'Zepp 앱에서 도쿄 여행 시계 앱의 설정을 열고 아래 숫자를 입력하세요. 한 번만 쓸 수 있는 코드예요.'), code, left, alert, again,
    el('p', 'sub', '연결하면 시계에서 오늘 일정, 찜한 곳, 숙소 위치를 볼 수 있어요. 숙소 위치는 연결해 둔 동안만 서버에 저장해요.'));
  issue();
}

export const watchPart = () => [el('h2', 'part', '시계'),
  el('p', 'sub', me.watch ? '시계가 연결돼 있어요. 장소나 일정 화면에서 시계 버튼을 누르면 목적지를 시계로 보내요.' : '어메이즈핏 시계를 연결하면 목적지를 시계로 보낼 수 있어요.'),
  me.watch ? button('text danger', '시계 연결 끊기', () => ask('시계 연결을 끊을까요?', '시계에서 일정과 찜을 더 불러올 수 없어요. 서버에 저장한 숙소 위치와 목적지도 지워져요.', '연결 끊기', async () => { await api.dropWatch(); store(WAIT, ''); await loadMe(); }))
    : button('btn', '시계 연결하기', openWatch)];

// 시계를 연결한 사람에게만 보입니다.
export function watchButton(className, { name, lat, lng }) {
  if (!me.watch) return null;
  const node = button(className, '', async () => {
    node.disabled = true;
    try {
      await api.sendGoal({ name: name.slice(0, 80), lat, lng });
      showToast(`시계로 보냈어요: ${name}`);
    } catch (error) {
      if (error.error === 'unlinked') await loadMe();
      showToast(error.message);
    }
    node.disabled = false;
  });
  node.append(icon('watch'));
  if (className.includes('btn')) node.append('시계로 보내기');
  else node.setAttribute('aria-label', `${name} 시계로 보내기`);
  return node;
}

// 숙소는 이 기기에만 있으므로, 옮기면 서버에도 알려 줍니다. 인터넷이 없으면 다음에 앱을 열 때 보냅니다.
async function tellHome() {
  if (!waiting() || me.state !== 'in' || api.offlineSince()) return;
  if (!me.watch) return store(WAIT, '');
  try { await api.sendHome(homePoint()); store(WAIT, ''); } catch (error) { if (error.status === 409) store(WAIT, ''); }
}

export function start() {
  onMe(tellHome);
  document.addEventListener('home-change', () => { store(WAIT, '1'); tellHome(); });
  addEventListener('online', tellHome);
  document.addEventListener('place-open', ({ detail: { id, spot, slot } }) => {
    const place = id && window.app.place(id);
    if (!place && !spot) return;
    const [lat, lng] = place ? place.g : [spot.lat, spot.lng];
    const send = watchButton('btn wide watch-send', { name: place?.k || spot?.name || window.app.spotName(lat, lng), lat, lng });
    if (send) slot.parentElement.after(send);
  });
}
