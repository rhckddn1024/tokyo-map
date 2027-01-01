/* 좌우로 밀어서 넘기기. 화면은 손가락을 따라 움직이고, 충분히 밀면 옆 화면으로 바뀝니다.
   화면이 'swipe'를 받아 preventDefault()하면 그 화면이 직접 처리합니다(캘린더의 달과 날짜). */
const TABS = ['home', 'map', 'plan', 'memo', 'group'];
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const wide = matchMedia('(min-width:860px)');
const nowTab = () => TABS.find(id => id !== 'map' && new RegExp(`^#${id}(/|$)`).test(location.hash)) ?? (location.hash.startsWith('#course') ? 'plan' : 'map');

// 가로로 밀리는 목록이나 입력 칸 위에서 시작한 손짓은 건드리지 않습니다.
function busy(node, root) {
  for (let at = node; at && at !== root.parentElement; at = at.parentElement) {
    if (at.matches?.('input,textarea,select,.leaflet-container,.photo-body')) return true;
    if (at.scrollWidth > at.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
  }
  return false;
}

const show = (node, from) => { if (!calm.matches) node.animate([{ transform: `translateX(${from * 28}%)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.23,1,.32,1)' }); };

function turn(page, dir) {
  const event = new CustomEvent('swipe', { cancelable: true, detail: { dir } });
  if (!page.dispatchEvent(event)) { show(page, dir); return true; }
  const next = TABS[TABS.indexOf(nowTab()) + dir];
  // 안쪽 화면(#group/me 등)에서는 오른쪽으로 밀면 뒤로 갑니다.
  if (location.hash.includes('/') || location.hash === '#course') { if (dir < 0) { history.back(); return true; } return false; }
  if (!next) return false;
  location.hash = next === 'map' ? '' : next;
  const node = next === 'map' ? null : document.getElementById(next);
  if (node) show(node, dir);
  return true;
}

export function start() {
  let page = null;
  let [x0, y0, t0, dx, state] = [0, 0, 0, 0, ''];
  const reset = () => { if (page && page.id !== 'sheet') { page.style.transform = ''; page.style.willChange = ''; } page = null; state = ''; };
  document.addEventListener('touchstart', event => {
    reset();
    if (wide.matches || event.touches.length !== 1 || document.querySelector('dialog[open]') || document.body.matches('.routing,.picking,.aiming')) return;
    const node = event.target.closest('.page') ?? event.target.closest('#list,#bar');
    if (!node || busy(event.target, node)) return;
    page = node.classList.contains('page') ? node : document.getElementById('sheet');
    [x0, y0, t0, dx, state] = [event.touches[0].clientX, event.touches[0].clientY, event.timeStamp, 0, 'wait'];
    if (x0 < 18 || x0 > innerWidth - 18) reset(); // 휴대폰의 뒤로 가기 손짓
  }, { passive: true });
  document.addEventListener('touchmove', event => {
    if (!page) return;
    dx = event.touches[0].clientX - x0;
    const dy = event.touches[0].clientY - y0;
    if (state === 'wait') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.6) { reset(); return; }
      state = 'on';
    }
    if (event.cancelable) event.preventDefault();
    if (page.id !== 'sheet' && !calm.matches) { page.style.willChange = 'transform'; page.style.transform = `translateX(${dx * 0.55}px)`; }
  }, { passive: false });
  const end = event => {
    if (state === 'on') {
      const fast = Math.abs(dx) / Math.max(1, event.timeStamp - t0) > 0.35;
      const node = page;
      const go = Math.abs(dx) > innerWidth * 0.28 || (fast && Math.abs(dx) > 40);
      const was = node.style.transform;
      reset();
      if (!(go && event.type === 'touchend' && turn(node, dx < 0 ? 1 : -1)) && was && !calm.matches) node.animate([{ transform: was }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.23,1,.32,1)' });
    } else reset();
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
}
