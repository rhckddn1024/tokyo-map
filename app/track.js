// 앱을 켜 둔 동안 갔던 곳을 기록합니다. 안드로이드 앱에서는 화면이 꺼져도 앱이 직접 기록하고, 여기서는 켜고 끄기만 합니다.
import { saveHere, saveVisit } from './api.js';
import { step } from './stay.js';

export { meters } from './stay.js';
const native = () => window.StayNative;
export const canRunHidden = () => Boolean(native());

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장 공간이 없으면 이번 기록만 잃습니다. */ } };
let watch = null;
let who = null;
let live = false;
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

// 다닌 길은 25m 넘게 움직였을 때만 점을 하나씩 남기고, 지금 위치와 함께 30초에 한 번 보냅니다.
const LINE = { rough: 60, far: 25, every: 30_000, most: 800 };
let sentAt = 0;
const lineOf = () => { const saved = read('stay-line', null); return saved?.who === who ? saved.line : []; };
function addPoint(at, t) {
  const line = lineOf();
  const last = line.at(-1);
  if (at.acc > LINE.rough || (last && meters({ lat: last[1], lng: last[2] }, at) < LINE.far)) return;
  write('stay-line', { who, line: [...line, [Math.round(t / 1000), Number(at.lat.toFixed(5)), Number(at.lng.toFixed(5))]].slice(-4000) });
}
async function sendHere(at) {
  if (Date.now() - sentAt < LINE.every) return;
  const line = lineOf();
  // 마지막 점은 다음 점까지의 거리를 재려고 남겨 두므로, 그것 하나뿐이면 보낼 길이 없는 것입니다.
  if (!live && line.length < 2) return;
  sentAt = Date.now();
  const part = line.slice(0, LINE.most);
  const battery = live && navigator.getBattery ? await navigator.getBattery().then(one => Math.round(one.level * 100), () => null) : null;
  try {
    const { ring } = await saveHere({ ...(live ? { ...at, battery } : {}), line: part });
    const last = part.at(-1)?.[0] ?? 0;
    write('stay-line', { who, line: lineOf().filter(([t]) => t >= last) });
    if (ring) dispatchEvent(new CustomEvent('ring', { detail: ring }));
  } catch { /* 다음 위치를 받을 때 다시 보냅니다. */ }
}

function got({ coords, timestamp }) {
  const at = { lat: coords.latitude, lng: coords.longitude, acc: coords.accuracy };
  if (isOn()) addPoint(at, timestamp);
  sendHere(at);
  if (!isOn()) return;
  const saved = read('stay-now', null);
  const { state, visit } = step(saved?.who === who ? saved.state : null, { t: timestamp, lat: coords.latitude, lng: coords.longitude, acc: coords.accuracy });
  write('stay-now', { who, state });
  if (!visit) return;
  write('stay-visits', { ...read('stay-visits', {}), [visit.id]: { ...visit, who } });
  flush();
}

function sync() {
  const run = ready() && !native() && (isOn() || live) && !document.hidden;
  if (run && watch === null) watch = navigator.geolocation?.watchPosition(got, () => {}, { enableHighAccuracy: true, maximumAge: 30_000 }) ?? null;
  if (!run && watch !== null) {
    navigator.geolocation.clearWatch(watch);
    watch = null;
  }
  if (run) flush();
}

// 가족에게 위치를 보여 주는 동안 위치를 보냅니다. 설치 앱에서는 앱이 직접 보냅니다.
export function setLive(on) {
  live = on;
  native()?.live?.(on);
  sync();
}
export async function allow() {
  if (native()) return native().askLive && new Promise((resolve, reject) => {
    window.stayAnswer = ok => (ok ? resolve() : reject(new Error('위치 권한이 필요해요. 휴대폰 설정에서 허용해 주세요')));
    native().askLive();
  });
  if (ready()) await locate();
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
