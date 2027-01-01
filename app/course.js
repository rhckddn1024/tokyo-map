/* 하루 코스 짜기: 고른 동네에서 그 시각에 여는 곳을 별점과 거리로 골라 순서대로 잇습니다. 화면은 plan.js가 그립니다. */
const RAD = Math.PI / 180;
export const walkMinutes = (a, b) => {
  const x = (b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD);
  const y = (b[0] - a[0]) * RAD;
  return (Math.hypot(x, y) * 6371000 * 1.3) / 75;
};
// 하루의 뼈대: [시작할 수 있는 가장 이른 시각, 종류, 머무는 시간]
export const SLOTS = [
  { at: 10 * 60, kinds: ['see', 'play'], min: 90, name: '오전' },
  { at: 12 * 60, kinds: ['food'], min: 60, name: '점심' },
  { at: 13 * 60 + 15, kinds: ['see', 'play', 'shop'], min: 90, name: '오후' },
  { at: 15 * 60, kinds: ['cafe'], min: 60, name: '간식' },
  { at: 16 * 60 + 15, kinds: ['shop', 'play', 'see'], min: 75, name: '늦은 오후' },
  { at: 18 * 60, kinds: ['food'], min: 75, name: '저녁' },
];
const ten = value => Math.ceil(value / 10) * 10;

// 후기가 적은 곳의 별점은 평균 쪽으로 당겨서 봅니다.
const score = place => (place.gs ? (place.gs * place.gn + 4 * 200) / (place.gn + 200) : 3.7);

// open(place, 시작, 머무는 시간): true 열려 있음, false 닫혀 있음, null 모름
// taken: 이미 쓴 장소 id, skip: 칸마다 사용자가 넘긴 장소 id, tags: 점심과 저녁이 같은 메뉴가 되지 않게 봅니다.
export function makeCourse({ places, from, slots, open, taken = new Set(), skip = new Map(), liked = new Set() }) {
  const used = new Set(taken);
  const plan = [];
  let here = from;
  let time = 0;
  for (const slot of slots) {
    const eaten = plan.filter(one => one.slot.kinds[0] === 'food').map(one => one.place.tg?.[0]);
    let best = null;
    for (const place of places) {
      if (!slot.kinds.includes(place.c) || used.has(place.id) || place.kid < 0 || skip.get(slot.name)?.has(place.id)) continue;
      const walk = plan.length ? walkMinutes(here, place.g) : 0;
      if (walk > 25) continue;
      const start = ten(Math.max(slot.at, time + walk));
      const state = open(place, start, slot.min);
      if (state === false) continue;
      const value = score(place) * 20 - walk * 0.9 + (state ? 0 : -14) + (liked.has(place.id) ? 15 : 0) - slot.kinds.indexOf(place.c) * 2
        - (slot.kinds[0] === 'food' && eaten.includes(place.tg?.[0]) ? 12 : 0);
      if (!best || value > best.value) best = { slot, place, start, walk: Math.round(walk), sure: state === true, value };
    }
    if (!best) continue;
    used.add(best.place.id);
    plan.push(best);
    here = best.place.g;
    time = best.start + slot.min;
  }
  return plan;
}
