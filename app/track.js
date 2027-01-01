// 앱을 켜 둔 동안 갔던 곳을 기록합니다. 안드로이드 앱에서는 화면이 꺼져도 앱이 직접 기록하고, 여기서는 켜고 끄기만 합니다.
import { saveVisit } from './api.js';
import { step } from './stay.js';

export { meters } from './stay.js';
const native = () => window.StayNative;
export const canRunHidden = () => Boolean(native());

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장 공간이 없으면 이번 기록만 잃습니다. */ } };
let watch = null;
let who = null;
// 여행 첫날(일본 시각)부터 위치를 씁니다. 그 전에 켜 둔 기록은 멈춥니다.
export const ready = () => Date.now() >= Date.parse('2027-01-07T00:00+09:00');
const LATER = '위치 기능은 1월 7일부터 쓸 수 있어요';

export const isOn = () => (native() ? native().isOn() : read('stay-track', false) === who && who !== null);

async function flush() {
  const waiting = read('stay-visits', {});
  for (const [id, visit] of Object.entries(waiting)) {
    if (visit.who !== who) continue;
    try {
      await saveVisit(id, { start: new Date(visit.start).toISOString(), end: new Date(visit.end).toISOString(), lat: visit.lat, lng: visit.lng });
    } catch (error) {
      if (error.status !== 400 && error.status !== 404) return;
    }
    const now = read('stay-visits', {});
    if (now[id]?.end === visit.end) delete now[id];
    write('stay-visits', now);
  }
  document.dispatchEvent(new CustomEvent('visits-change'));
}

function got({ coords, timestamp }) {
  const saved = read('stay-now', null);
  const { state, visit } = step(saved?.who === who ? saved.state : null, { t: timestamp, lat: coords.latitude, lng: coords.longitude, acc: coords.accuracy });
  write('stay-now', { who, state });
  if (!visit) return;
  write('stay-visits', { ...read('stay-visits', {}), [visit.id]: { ...visit, who } });
  flush();
}

function sync() {
  const run = ready() && !native() && isOn() && !document.hidden;
  if (run && watch === null) watch = navigator.geolocation?.watchPosition(got, () => {}, { enableHighAccuracy: true, maximumAge: 30_000 }) ?? null;
  if (!run && watch !== null) {
    navigator.geolocation.clearWatch(watch);
    watch = null;
  }
  if (run) flush();
}

export function locate() {
  return new Promise((resolve, reject) => {
    if (!ready()) return reject(new Error(LATER));
    if (!navigator.geolocation) return reject(new Error('이 브라우저에서는 위치를 쓸 수 없어요'));
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      error => reject(new Error(error.code === 1 ? '위치 권한이 꺼져 있어요. 휴대폰 설정에서 허용해 주세요' : '위치를 찾지 못했어요. 잠시 뒤에 다시 해 주세요')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });
  });
}

// 설치 앱이 가게에서 나올 때 "어땠어요?" 알림에 이름을 넣을 수 있게 장소 목록을 알려 줍니다.
export function tellPlaces() {
  if (!native()?.places || !window.app) return;
  native().places(JSON.stringify({ home: window.app.home(), list: window.app.all().map(place => [place.k, ...place.g]) }));
}

export async function setOn(on) {
  if (on && !ready()) throw new Error(LATER);
  if (native()) {
    if (on) await new Promise((resolve, reject) => {
      window.stayAnswer = ok => (ok ? resolve() : reject(new Error('위치 권한이 필요해요. 휴대폰 설정에서 허용해 주세요')));
      native().start(location.origin);
    });
    else native().stop();
    tellPlaces();
    return;
  }
  if (on) await locate();
  write('stay-track', on ? who : false);
  sync();
}

// 로그인한 사람이 바뀌면 기록을 이어 붙이지 않습니다.
export function setUser(id) {
  if (who === id) return;
  who = id;
  // 아직 확인하지 못했거나 인터넷이 끊긴 때(undefined)는 끄지 않습니다.
  if (native() && (id === null || !ready()) && native().isOn()) native().stop();
  sync();
}
document.addEventListener('visibilitychange', sync);
addEventListener('online', sync);
