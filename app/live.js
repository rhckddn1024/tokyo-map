// 가족 위치와 알람. 위치는 본인이 켠 그룹에만 보이고, 켜져 있는 동안 내 화면에도 표시됩니다.
import * as api from './api.js';
import { group, me, onMe, person } from './me.js';
import * as track from './track.js';
import { ago, alertLine, ask, button, clock, el, face, fill, icon, iconButton, link, openSheet, segment, showToast, toggle } from './ui.js';

const POLL = 20_000;
let groups = null;
let mode = 'sound';
let people = null;
let showing = false;
let problem = '';
const old = {};
const isOpen = () => location.hash === '#group/live';
const changed = () => document.dispatchEvent(new CustomEvent('live-change'));
export const sharing = () => Boolean(group() && groups?.includes(group().id));
export const liveOf = id => people?.find(row => row.user === id) ?? null;
// 설치 앱의 새 버전이 나오면 숫자를 android/…/MainActivity.java의 version()과 같이 올립니다. 앱 안에서는 내려받을 수 없어서 브라우저로 엽니다.
const APP = 5;
export const APK = 'https://github.com/rhckddn1024/tokyo-map/raw/main/android/tokyo-map.apk';
const oldApp = () => Boolean(window.StayNative) && !window.StayNative.live;
export const updateRow = () => Boolean(window.StayNative) && (window.StayNative.version?.() ?? 2) < APP && link('home-row live-row', APK, icon('down'), el('span', '', el('b', '', '새 버전 앱 받기'), el('small', '', '받은 파일을 열면 지금 앱 위에 설치돼요')), icon('next'));
// 앱 1.4까지는 앱 화면에서 알람을 끌 수 없고 진동만 울릴 수도 없습니다.
const oldRing = () => Boolean(window.StayNative) && (window.StayNative.version?.() ?? 2) < 5;
const isPhone = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => navigator.standalone || matchMedia('(display-mode:standalone)').matches;

/* 웹 알림. 안드로이드 설치 앱은 직접 알람을 받으므로 쓰지 않습니다. */
async function subscribe() {
  if (window.StayNative || !('PushManager' in window) || !('Notification' in window)) return false;
  if (await Notification.requestPermission() !== 'granted') return false;
  const worker = await navigator.serviceWorker.ready;
  const { key } = await api.pushKey();
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  const made = await worker.pushManager.getSubscription() ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  await api.savePush(made.endpoint);
  return true;
}
async function unsubscribe() {
  const made = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
  if (!made) return;
  await api.dropPush(made.endpoint).catch(() => {});
  await made.unsubscribe();
}

async function setSharing(on) {
  if (on && oldApp()) throw new Error('앱을 새로 받아야 쓸 수 있어요. 그룹 화면에서 받을 수 있어요');
  if (on) await track.allow();
  const next = (groups ?? []).filter(id => id !== group().id);
  if (on) next.push(group().id);
  await api.setLive(next);
  groups = next;
  track.setLive(groups.length > 0);
  if (on) {
    const heard = window.StayNative || await subscribe().catch(() => false);
    showToast(heard ? '가족에게 내 위치를 보여 줘요' : '위치를 보여 줘요. 알림을 허용하지 않아서 앱을 켜 둔 동안만 알람이 울려요');
  } else if (!groups.length) await unsubscribe().catch(() => {});
  await load();
  changed();
}

// 로그아웃하기 전에 이 휴대폰의 위치 공유와 알림을 끕니다.
export async function stopLive() {
  if (!groups?.length) return;
  await api.setLive([]).catch(() => {});
  await unsubscribe().catch(() => {});
  groups = [];
  track.setLive(false);
}

/* 알람 소리. 파일 없이 네 음짜리 벨소리를 만들어 오디오 태그로 냅니다. android/…/Alarm.java와 같은 소리입니다. */
let sound = null;
const NOTES = [659.25, 830.61, 987.77, 1318.51];
function chime() {
  const rate = 16_000;
  const size = rate * 2.4;
  const data = new DataView(new ArrayBuffer(44 + size * 2));
  const word = (at, text) => [...text].forEach((char, i) => data.setUint8(at + i, char.charCodeAt(0)));
  word(0, 'RIFF'); data.setUint32(4, 36 + size * 2, true); word(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true); word(36, 'data'); data.setUint32(40, size * 2, true);
  for (let i = 0; i < size; i++) {
    let mix = 0;
    NOTES.forEach((note, k) => {
      const t = i / rate - k * 0.2;
      if (t > 0) mix += Math.min(1, t / 0.008) * Math.exp(-4 * t) * (Math.sin(2 * Math.PI * note * t) + 0.3 * Math.sin(4 * Math.PI * note * t));
    });
    data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mix * 0.5)) * 30_000, true);
  }
  return URL.createObjectURL(new Blob([data], { type: 'audio/wav' }));
}
function play() {
  sound ??= Object.assign(new Audio(chime()), { loop: true });
  navigator.vibrate?.([400, 600, 400, 600, 400]);
  return sound.play();
}
const hush = () => { sound?.pause(); navigator.vibrate?.(0); };

function test() {
  if (window.StayNative?.testRing) return window.StayNative.testRing();
  const dialog = openSheet();
  dialog.addEventListener('close', hush);
  fill(dialog, '알람 소리', () => dialog.close(), el('p', 'sub', '이 소리로 울려요. 소리가 안 나면 휴대폰의 미디어 소리를 키워 주세요.'), button('btn key wide', '소리 끄기', () => dialog.close()));
  play().catch(() => {});
}

let rung = 0;
let ringing = null;
async function check() {
  if (me.state !== 'in' || document.hidden || oldRing() || !groups?.length) return;
  const { ring } = await api.myRing().catch(() => ({}));
  if (ring) alarm(ring);
}
function alarm(ring) {
  if (ring.at === rung) return;
  rung = ring.at;
  const dialog = openSheet();
  dialog.dataset.keep = '1';
  dialog.classList.add('ringing');
  ringing = dialog;
  const native = window.StayNative?.hushRing;
  const stop = setTimeout(hush, 120_000);
  dialog.addEventListener('close', () => {
    clearTimeout(stop);
    hush();
    ringing = null;
    if (native) window.StayNative.hushRing();
    else api.heardRing().catch(() => {});
  });
  fill(dialog, `${ring.name}님이 찾고 있어요`, () => dialog.close(), el('p', 'sub', '소리를 끄면 보낸 사람에게 확인했다고 표시돼요.'), button('btn key wide', '소리 끄기', () => dialog.close()));
  // 설치 앱은 소리를 직접 냅니다.
  if (native) return;
  if (ring.mode === 'shake') navigator.vibrate?.([400, 600, 400, 600, 400]);
  else play().catch(() => {});
}

/* 지도에 보이기 */
const near = row => {
  const home = window.app.home();
  return home && track.meters({ lat: home[0], lng: home[1] }, row) < 120 ? '숙소 부근' : window.app.spotName(row.lat, row.lng);
};
function showMap(only) {
  const stops = (people ?? []).filter(row => row.lat !== undefined && (!only || row.user === only)).map(row => {
    const who = person(row.user);
    return { lat: row.lat, lng: row.lng, title: `${who.name}, ${ago(row.at)}`, mark: face(who), open: () => { location.hash = '#group/live'; } };
  });
  if (!stops.length) return;
  showing = only ?? true;
  window.app.showDay({ title: only ? `${person(only).name} 위치` : '가족 위치', stops, line: [], still: false, back: () => { showing = false; location.hash = '#group/live'; } });
}

async function ring(row) {
  const who = person(row.user);
  ask(`${who.name}님 휴대폰을 울릴까요?`, '안드로이드 앱은 무음이어도 벨소리가 울려요. 아이폰은 알림으로 가요. 받는 사람이 바로 끌 수 있어요.', '울리기', async () => {
    await api.ringMember(group().id, row.user);
    await load();
    showToast(`${who.name}님에게 알람을 보냈어요`);
  }, 'btn key');
}

function card(member) {
  const row = liveOf(member.id);
  const mine = member.id === me.user.id;
  const here = row?.lat !== undefined;
  const text = !row ? '위치 공유를 켜지 않았어요' : !here ? (track.ready() ? '아직 위치를 받지 못했어요' : '위치는 1월 7일부터 보여요') : `${near(row)}, ${ago(row.at)}`;
  const late = here && Date.now() - row.at > 15 * 6e4;
  const rang = row?.ring && (row.ring.heard ? `${clock(row.ring.heard)}에 알람을 확인했어요` : `${clock(row.ring.at)}에 알람을 보냈어요. 아직 확인하지 않았어요`);
  return el('li', 'live-card', el('div', 'live-who', face(member, 'big'), el('div', '', el('b', '', mine ? `${member.name} (나)` : member.name), el('p', late ? 'late' : '', text),
    row?.battery !== undefined && row.battery !== null && el('small', row.battery <= 15 ? 'late' : '', `배터리 ${row.battery}%`), rang && el('small', '', rang))),
  row && !mine && el('div', 'actions', here && button('btn', '지도에서 보기', () => showMap(member.id)), row.mute ? el('p', 'sub live-mute', '알람을 받지 않아요') : button('btn key', '휴대폰 울리기', () => ring(row))));
}

const help = () => el('div', 'live-help',
  el('h2', 'part', '휴대폰마다 이렇게 작동해요'),
  el('p', 'sub', '안드로이드 앱은 화면을 꺼도 위치가 바뀌고, 무음이어도 30초 안에 벨소리가 울려요. 소리는 작게 시작해서 점점 커지고, 알림의 소리 끄기나 음량 버튼을 누르면 멈춰요.'),
  el('p', 'sub', '아이폰은 앱을 열어 둔 동안에만 위치가 바뀌어요. 알람은 알림으로 가고, 무음이면 소리가 나지 않아요. 사파리에서 홈 화면에 추가한 앱으로 열어야 알림을 받을 수 있어요.'),
  el('p', 'sub', '아이폰을 무음에서도 울리려면 애플의 나의 찾기에서 가족 공유를 켜고 사운드 재생을 누르세요.'),
  Object.assign(link('btn', 'https://www.icloud.com/find', '나의 찾기 열기'), { target: '_blank', rel: 'noopener' }));

// 내가 알람을 받는 방법. 보내는 사람이 아니라 받는 사람이 정합니다.
const MODES = [['sound', '소리'], ['shake', '진동만'], ['off', '받지 않기']];
const MODE_HINT = { sound: '가족이 찾으면 벨소리와 진동이 울려요.', shake: '소리 없이 진동만 울려요.', off: '가족이 내 휴대폰을 울릴 수 없어요. 위치는 그대로 보여요.' };
const modePart = () => el('div', 'live-mode', el('b', '', '알람 받기'),
  segment('알람 받는 방법', MODES.filter(([key]) => key !== 'shake' || !(oldRing() || isPhone())), mode, async next => {
    const before = mode;
    mode = next;
    changed();
    try { await api.setRingMode(next); } catch (error) { mode = before; changed(); showToast(error.message); }
  }), el('p', 'sub', MODE_HINT[mode]));

export function drawLive() {
  const members = [...group().members].sort((a, b) => Boolean(liveOf(b.id)) - Boolean(liveOf(a.id)) || (a.id === me.user.id) - (b.id === me.user.id));
  const seen = people?.filter(row => row.lat !== undefined).length ?? 0;
  const hint = isPhone() && !installed() ? '아이폰은 홈 화면에 추가한 앱에서 켜 주세요. 그래야 알람을 받을 수 있어요.' : track.ready() ? `${group().name} 그룹에서 지금 위치와 배터리를 볼 수 있어요.` : '지금 켜 두면 1월 7일부터 위치가 보여요. 알람은 지금도 울려요.';
  return [
    el('header', 'head sub-head', iconButton('back', '그룹으로', () => { location.hash = '#group'; }), el('h1', '', '가족 위치')),
    el('div', 'live-page', groups ? toggle('내 위치 보여 주기', hint, sharing(), setSharing) : '', sharing() && modePart(), problem && el('p', 'alert', problem),
      seen > 1 && button('btn wide', '모두 지도에서 보기', () => showMap()),
      people ? el('ul', 'live-list', ...members.map(card)) : el('div', 'loading', el('i'), el('i'), el('i')),
      button('btn wide', '내 휴대폰에서 알람 소리 들어 보기', test), help()),
  ].filter(Boolean);
}

// 그룹 화면 맨 위 한 줄
export function liveRow() {
  const count = people?.filter(row => row.user !== me.user.id).length ?? 0;
  const row = link('home-row live-row', '#group/live', icon('here'), el('span', '', el('b', '', '가족 위치와 알람'), el('small', '', sharing() ? '내 위치를 보여 주고 있어요' : count ? `${count}명이 위치를 보여 주고 있어요` : '지금 어디 있는지 보고, 휴대폰을 울릴 수 있어요')), icon('next'));
  return row;
}

async function load() {
  if (me.state !== 'in' || !group() || document.hidden) return;
  const id = group().id;
  try {
    if (!groups) {
      ({ groups, mode = 'sound' } = await api.myLive());
      track.setLive(groups.length > 0);
      if (groups.length && !window.StayNative && globalThis.Notification?.permission === 'granted') subscribe().catch(() => {});
    }
    const next = (await api.groupLive(id)).people;
    if (id !== group()?.id) return;
    people = next;
    problem = '';
  } catch (error) { problem = error.message; }
  const now = JSON.stringify([id, groups, people, problem, Math.floor(Date.now() / 6e4)]);
  if (now !== old.text) { old.text = now; changed(); }
  // 지도에 띄워 둔 동안에는 표시만 옮깁니다.
  if (showing && document.body.classList.contains('routing') && !location.hash) window.app.moveDay((people ?? []).filter(row => row.lat !== undefined && (showing === true || row.user === showing)).map(row => ({ lat: row.lat, lng: row.lng, title: `${person(row.user).name}, ${ago(row.at)}` })));
  else if (!document.body.classList.contains('routing')) showing = false;
}

export function start() {
  let who = null;
  onMe(() => {
    if (me.state === 'out') track.setLive(false);
    if (who !== `${me.user?.id} ${group()?.id}`) {
      if (!who?.startsWith(`${me.user?.id} `)) groups = null;
      who = `${me.user?.id} ${group()?.id}`;
      people = null;
      load().then(check);
    }
  });
  addEventListener('hashchange', () => { if (isOpen() || location.hash === '#group') load(); });
  // 설치 앱이 울리기 시작할 때와 알림에서 껐을 때 보냅니다.
  addEventListener('ring', event => alarm(event.detail));
  addEventListener('ring-stop', () => ringing?.close());
  document.addEventListener('visibilitychange', () => { load(); check(); });
  navigator.serviceWorker?.addEventListener('message', event => { if (event.data === 'ring') check(); });
  setInterval(() => { if (isOpen() || showing) load(); }, POLL);
  setInterval(check, 30_000);
}
