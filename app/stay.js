// 한곳에 20분 넘게 있으면 갔던 곳으로 봅니다. 안드로이드 앱의 android/src/tokyomap/Stay.java도 같은 기준을 씁니다.
export const STAY = { near: 120, minutes: 20, gap: 180, every: 10, rough: 150 };
export const meters = (a, b) => {
  const rad = Math.PI / 180;
  return Math.hypot((b.lng - a.lng) * rad * Math.cos(a.lat * rad), (b.lat - a.lat) * rad) * 6371000;
};

// 위치 하나를 받아 다음 상태와 보낼 기록을 돌려줍니다. 화면이나 저장소를 건드리지 않아 따로 시험할 수 있습니다.
export function step(state, point, newId = () => crypto.randomUUID()) {
  if (point.acc > STAY.rough) return { state, visit: null };
  const fresh = { id: newId(), lat: point.lat, lng: point.lng, n: 1, start: point.t, last: point.t, sent: 0, away: 0 };
  if (!state) return { state: fresh, visit: null };
  const visit = when => ({ id: state.id, start: state.start, end: when, lat: state.lat, lng: state.lng });
  const long = state.last - state.start >= STAY.minutes * 6e4;
  if (point.t - state.last > STAY.gap * 6e4) return { state: fresh, visit: long && state.sent < state.last ? visit(state.last) : null };
  if (meters(state, point) > STAY.near) {
    // 위치가 한 번 튄 것인지 확인하려고 두 번째부터 떠난 것으로 봅니다.
    if (!state.away && point.t - state.last < 10 * 6e4) return { state: { ...state, away: 1 }, visit: null };
    return { state: fresh, visit: long && state.sent < state.last ? visit(state.last) : null };
  }
  const n = Math.min(state.n + 1, 20);
  const next = { ...state, n, lat: state.lat + (point.lat - state.lat) / n, lng: state.lng + (point.lng - state.lng) / n, last: point.t, away: 0 };
  if (next.last - next.start >= STAY.minutes * 6e4 && next.last - next.sent >= STAY.every * 6e4) {
    return { state: { ...next, sent: next.last }, visit: { id: next.id, start: next.start, end: next.last, lat: next.lat, lng: next.lng } };
  }
  return { state: next, visit: null };
}
