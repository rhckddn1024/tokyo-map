// 가족에게 보여 주는 지금 위치, 크게 울리는 알람, 하루 동안 다닌 길.
// 표를 새로 만들지 않고 notes에 'live:사용자', 'ring:사용자', 'ringmode:사용자', 'trail:사용자:날짜' 줄로 둡니다. 메모 목록에는 나오지 않습니다.
import { limit } from './auth.js';
import { requireMember } from './groups.js';
import { Fail, coordinate, empty, invalid, json, readBody } from './http.js';
import { sendPush } from './push.js';

const DAY = /^\d{4}-\d\d-\d\d$/;
const RING = 10 * 6e4;
const MOST = 2500;
const HIDE = 150;
const tokyoDate = time => new Date(time + 9 * 36e5).toISOString().slice(0, 10);

const read = async (env, id) => JSON.parse((await env.DB.prepare('SELECT body FROM notes WHERE id = ?').bind(id).first())?.body ?? 'null');
const save = (env, id, user, body) => env.DB.prepare(`
  INSERT INTO notes (id, user, body, photos, places, at) VALUES (?1, ?2, ?3, '[]', '[]', ?4) ON CONFLICT (id) DO UPDATE SET body = excluded.body, at = excluded.at
`).bind(id, user, JSON.stringify(body), new Date().toISOString());
const drop = (env, id) => env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(id);

const meters = (a, b) => {
  const rad = Math.PI / 180;
  return Math.hypot((b[1] - a[1]) * rad * Math.cos(a[0] * rad), (b[0] - a[0]) * rad) * 6371000;
};

/* 지금 위치. 본인이 켠 그룹에만 보입니다. */
export async function myLive(request, env, user) {
  const [live, mode] = [await read(env, `live:${user.id}`), await modeOf(env, user.id)];
  return json({ groups: live?.groups ?? [], mode });
}

export async function setLive(request, env, user) {
  const { groups } = await readBody(request);
  if (!Array.isArray(groups) || groups.length > 10) throw invalid('그룹을 다시 골라 주세요');
  for (const id of groups) await requireMember(env, user, id);
  // 끄면 마지막 위치도 바로 지웁니다.
  if (!groups.length) await env.DB.batch([drop(env, `live:${user.id}`), drop(env, `ring:${user.id}`)]);
  else await save(env, `live:${user.id}`, user.id, { ...await read(env, `live:${user.id}`), groups: [...new Set(groups)] }).run();
  return empty();
}

// 알람을 받는 방법. 받는 사람이 정합니다. sound 소리, shake 진동만, off 받지 않기
const modeOf = async (env, user) => (await read(env, `ringmode:${user}`))?.mode ?? 'sound';
export async function setRingMode(request, env, user) {
  const { mode } = await readBody(request);
  if (!['sound', 'shake', 'off'].includes(mode)) throw invalid('알람 받는 방법을 다시 골라 주세요');
  await env.DB.batch([save(env, `ringmode:${user.id}`, user.id, { mode }), ...(mode === 'off' ? [drop(env, `ring:${user.id}`)] : [])]);
  return empty();
}

const number = (value, min, max) => (typeof value === 'number' && value >= min && value <= max ? Math.round(value) : null);
const fresh = ring => (ring && !ring.heard && Date.now() - ring.at < RING ? { by: ring.by, name: ring.name, at: ring.at } : null);
const ringOf = async (env, user) => {
  const ring = fresh(await read(env, `ring:${user}`));
  return ring && { ...ring, mode: await modeOf(env, user) };
};

// 휴대폰이 위치를 보냅니다. line은 지난번에 보낸 뒤로 지나온 점 [초, 위도, 경도]들입니다.
export async function saveHere(request, env, user) {
  const body = await readBody(request);
  const [lat, lng] = [coordinate(body.lat, 90), coordinate(body.lng, 180)];
  const live = await read(env, `live:${user.id}`);
  const work = [];
  if (live && lat !== null && lng !== null) work.push(save(env, `live:${user.id}`, user.id, { groups: live.groups, lat, lng, acc: number(body.acc, 0, 1e5), battery: number(body.battery, 0, 100), at: Date.now() }));
  for (const [date, points] of byDay(body.line)) {
    const id = `trail:${user.id}:${date}`;
    const all = new Map([...(await read(env, id) ?? []), ...points].map(point => [point[0], point]));
    work.push(save(env, id, user.id, [...all.values()].sort((a, b) => a[0] - b[0]).slice(-MOST)));
  }
  if (work.length) await env.DB.batch(work);
  return json({ ring: await ringOf(env, user.id) });
}

function byDay(line) {
  const days = new Map();
  if (line === undefined) return days;
  if (!Array.isArray(line) || line.length > 800) throw invalid('이동 기록을 다시 보내 주세요');
  const now = Date.now() / 1000;
  for (const point of line) {
    const [t, a, b] = Array.isArray(point) ? point : [];
    if (!Number.isInteger(t) || t > now + 600 || t < now - 4 * 86400) continue;
    const [lat, lng] = [coordinate(a, 90), coordinate(b, 180)];
    if (lat === null || lng === null) continue;
    const date = tokyoDate(t * 1000);
    days.set(date, [...(days.get(date) ?? []), [t, lat, lng]]);
  }
  return days;
}

export async function groupLive(request, env, user, grp) {
  await requireMember(env, user, grp);
  const { results } = await env.DB.prepare(`
    SELECT members.user, live.body AS live, ring.body AS ring, ringmode.body AS mode FROM members
    JOIN notes live ON live.id = 'live:' || members.user LEFT JOIN notes ring ON ring.id = 'ring:' || members.user
    LEFT JOIN notes ringmode ON ringmode.id = 'ringmode:' || members.user
    WHERE members.grp = ?
  `).bind(grp).all();
  const people = [];
  for (const row of results) {
    const { groups, ...at } = JSON.parse(row.live);
    if (!groups.includes(grp)) continue;
    const ring = JSON.parse(row.ring ?? 'null');
    people.push({ user: row.user, ...at, mute: JSON.parse(row.mode ?? 'null')?.mode === 'off', ring: ring && Date.now() - ring.at < 36e5 ? { by: ring.by, at: ring.at, heard: ring.heard ?? null } : null });
  }
  return json({ people });
}

/* 알람 */
export async function ringMember(request, env, user, grp, target) {
  await requireMember(env, user, grp);
  await limit(env, `ring ${user.id}`);
  const live = await read(env, `live:${target}`);
  const inside = await env.DB.prepare('SELECT 1 FROM members WHERE grp = ? AND user = ?').bind(grp, target).first();
  if (!inside || !live?.groups.includes(grp)) throw new Fail(409, 'off', '위치 공유를 켠 사람에게만 알람을 보낼 수 있어요');
  if (await modeOf(env, target) === 'off') throw new Fail(409, 'mute', '알람을 받지 않게 해 둔 사람이에요');
  await save(env, `ring:${target}`, target, { by: user.id, name: user.name, at: Date.now() }).run();
  return json({ pushed: await sendPush(env, target) });
}

export const myRing = async (request, env, user) => json({ ring: await ringOf(env, user.id) });

export async function heardRing(request, env, user) {
  const ring = await read(env, `ring:${user.id}`);
  if (ring && !ring.heard) await save(env, `ring:${user.id}`, user.id, { ...ring, heard: Date.now() }).run();
  return empty();
}

/* 다닌 길 */
// 다른 사람 것은 갔던 곳을 공개했을 때만 주고, "나만 보기"로 숨긴 곳 근처의 길은 뺍니다.
export async function groupTrail(request, env, user, grp, target) {
  await requireMember(env, user, grp);
  const date = new URL(request.url).searchParams.get('date') ?? '';
  if (!DAY.test(date)) throw invalid('날짜를 골라 주세요');
  const member = await env.DB.prepare('SELECT share FROM members WHERE grp = ? AND user = ?').bind(grp, target).first();
  if (!member) throw new Fail(404, 'missing', '그룹에 없는 사람이에요');
  let line = [];
  if (target === user.id || member.share === 1) line = await read(env, `trail:${target}:${date}`) ?? [];
  if (target !== user.id && line.length) {
    const { results } = await env.DB.prepare('SELECT start, end, lat, lng FROM visits WHERE user = ? AND hide = 1 AND start < ? AND end >= ?')
      .bind(target, new Date(Date.parse(`${date}T24:00:00+09:00`)).toISOString(), new Date(Date.parse(`${date}T00:00:00+09:00`)).toISOString()).all();
    line = line.filter(([t, lat, lng]) => !results.some(visit => (t * 1000 >= Date.parse(visit.start) && t * 1000 <= Date.parse(visit.end)) || (visit.lat !== null && meters([visit.lat, visit.lng], [lat, lng]) < HIDE)));
  }
  return json({ line });
}

// 갔던 곳을 지우면 그 시간의 길도 지웁니다.
export async function cutTrail(env, user, visit) {
  const id = `trail:${user}:${visit.date}`;
  const line = await read(env, id);
  if (!line) return;
  const [from, to] = [Date.parse(visit.start) / 1000, Date.parse(visit.end) / 1000];
  await save(env, id, user, line.filter(([t]) => t < from || t > to)).run();
}
export const dropTrails = (env, user) => env.DB.prepare('DELETE FROM notes WHERE user = ?1 AND id LIKE ?2').bind(user, `trail:${user}:%`);
