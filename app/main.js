// 지도가 장소를 다 읽은 다음 나머지 화면을 시작합니다. 지도는 이 파일이 실패해도 동작합니다.
import { start as startAdd } from './add.js';
import { start as startHome } from './home.js';
import { start as startGroup } from './group.js';
import { start as startLive } from './live.js';
import { loadMe } from './me.js';
import { start as startMemo } from './memo.js';
import { start as startPlan } from './plan.js';
import { start as startTrip } from './trip.js';
import { start as startSwipe } from './swipe.js';
import { start as startReview } from './review.js';
import { start as startWatch } from './watch.js';
import { showToast } from './ui.js';

document.addEventListener('say', event => showToast(event.detail));

function start() {
  startHome();
  startPlan();
  startTrip();
  startMemo();
  startGroup();
  startLive();
  startReview();
  startSwipe();
  startAdd();
  startWatch();
  loadMe();
}

if (window.app) start();
else document.addEventListener('app-ready', start, { once: true });
