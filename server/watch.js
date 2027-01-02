// 어메이즈핏 시계 연결. 시계는 휴대폰의 Zepp 앱을 거쳐 요청하므로 쿠키 대신 시계 열쇠를 Authorization 머리말로 보냅니다.
// 표를 새로 만들지 않고 notes에 줄로 둡니다. 메모 목록에는 나오지 않습니다. 코드와 열쇠는 원래 값 대신 계산한 값만 저장합니다.
//   watchcode:값  발급한 숫자 코드. at은 만료 시각
//   watchkey:값   시계 열쇠. at은 만료 시각
//   watch:사용자   숙소 위치와 시계로 보낸 목적지. 연결돼 있는 동안만 있습니다
import { ipOf, limit, seal } from './auth.js';
import { Fail, coordinate, empty, invalid, json, readBody } from './http.js';
import spots from './spots.txt';

const CODE = 10 * 6e4;
const KEY = 180 * 864e5;
const iso = time => new Date(time).toISOString();
const tokyoDate = () => iso(Date.now() + 9 * 36e5).slice(0, 10);

const point = ({ lat, lng } = {}) => {
  const at = [coordinate(lat, 90), coordinate(lng, 180)];
  if (at.includes(null)) throw invalid('위치를 확인해 주세요');
  return at;
};
const save = (env, id, user, body, at) => env.DB.prepare(`
  INSERT INTO notes (id, user, body, photos, places, at) VALUES (?1, ?2, ?3, '[]', '[]', ?4) ON CONFLICT (id) DO UPDATE SET body = excluded.body, at = excluded.at
`).bind(id, user, JSON.stringify(body), at);
const gone = () => new Fail(409, 'unlinked', '연결된 시계가 없어요. 내 설정에서 시계를 먼저 연결해 주세요');

export const watchOf = (env, user) => env.DB.prepare("SELECT 1 FROM notes WHERE user = ? AND id LIKE 'watchkey:%' AND at > ? LIMIT 1").bind(user, iso(Date.now()));

/* 여기부터는 앱이 씁니다. 로그인한 사람만 부를 수 있습니다. */
export async function watchCode(request, env, user) {
  await limit(env, `watchcode ${user.id}`);
  const home = point((await readBody(request)).home);
  const [now, number] = [Date.now(), crypto.getRandomValues(new Uint32Array(1))[0]];
  const code = String(number % 1e8).padStart(8, '0');
  await env.DB.batch([
    env.DB.prepare("DELETE FROM notes WHERE id LIKE 'watchcode:%' AND (user = ? OR at < ?)").bind(user.id, iso(now - 36e5)),
    save(env, `watchcode:${await seal(env, 'watchcode', code)}`, user.id, { home }, iso(now + CODE)),
  ]);
  return json({ code, until: now + CODE }, 201);
}

export const myWatch = async (request, env, user) => json({ linked: Boolean(await watchOf(env, user.id).first()) });

export async function dropWatch(request, env, user) {
  await env.DB.prepare("DELETE FROM notes WHERE user = ? AND id LIKE 'watch%:%'").bind(user.id).run();
  return empty();
}

async function change(env, user, field, value) {
  const { meta } = await env.DB.prepare("UPDATE notes SET body = json_set(body, '$.' || ?1, json(?2)), at = ?3 WHERE id = ?4")
    .bind(field, JSON.stringify(value), iso(Date.now()), `watch:${user.id}`).run();
  if (!meta.changes) throw gone();
  return empty();
}

export async function saveGoal(request, env, user) {
  const body = await readBody(request);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 80) throw invalid('목적지 이름을 확인해 주세요');
  return change(env, user, 'goal', { name, at: point(body), sent: Date.now() });
}

export const saveHome = async (request, env, user) => change(env, user, 'home', point(await readBody(request)));

/* 여기부터는 시계가 씁니다. */
// 코드는 지우면서 확인하므로 두 번 쓸 수 없습니다.
export async function linkWatch(request, env) {
  await limit(env, `watch ${ipOf(request)}`);
  const { code } = await readBody(request);
  const digits = typeof code === 'string' ? code.replace(/[\s-]/g, '') : '';
  if (!/^\d{8}$/.test(digits)) throw invalid('숫자 8자리를 입력해 주세요');
  const now = Date.now();
  const id = `watchcode:${await seal(env, 'watchcode', digits)}`;
  const found = await env.DB.prepare('DELETE FROM notes WHERE id = ? AND at > ? RETURNING user, body').bind(id, iso(now)).first();
  if (!found) {
    if (await env.DB.prepare('SELECT 1 FROM notes WHERE id = ?').bind(id).first()) throw new Fail(410, 'expired', '코드가 만료됐어요. 앱에서 새 코드를 받아 주세요');
    throw new Fail(404, 'code', '코드가 틀렸거나 이미 사용한 코드예요');
  }
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  await env.DB.batch([
    env.DB.prepare("DELETE FROM notes WHERE user = ? AND id LIKE 'watchkey:%'").bind(found.user),
    save(env, `watch:${found.user}`, found.user, { home: JSON.parse(found.body).home, goal: null }, iso(now)),
    save(env, `watchkey:${await seal(env, 'watchkey', token)}`, found.user, {}, iso(now + KEY)),
  ]);
  return json({ token, until: now + KEY }, 201);
}

// 필요한 장소의 줄만 골라 읽습니다.
function findSpots(ids) {
  const found = new Map();
  for (let from = 0, end; ids.size > found.size && (end = spots.indexOf('\n', from)) > 0; from = end + 1) {
    const id = spots.slice(from, spots.indexOf('\t', from));
    if (!ids.has(id)) continue;
    const [, kind, lat, lng, name] = spots.slice(from, end).split('\t');
    found.set(id, { kind, name, at: [Number(lat), Number(lng)] });
  }
  return found;
}

export async function readWatch(request, env) {
  const token = /^Bearer ([0-9a-f]{64})$/i.exec(request.headers.get('authorization') ?? '')?.[1].toLowerCase();
  const key = token && await env.DB.prepare(`
    SELECT watchkey.user, watch.body FROM notes watchkey JOIN notes watch ON watch.id = 'watch:' || watchkey.user WHERE watchkey.id = ? AND watchkey.at > ?
  `).bind(`watchkey:${await seal(env, 'watchkey', token)}`, iso(Date.now())).first();
  if (!key) throw new Fail(401, 'unlinked', '시계 연결이 끊겼어요. 앱에서 다시 연결해 주세요');
  const date = new URL(request.url).searchParams.get('date') ?? tokyoDate();
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw invalid('날짜를 확인해 주세요');
  const [events, favs] = await env.DB.batch([
    env.DB.prepare(`
      SELECT title, place, lat, lng, start FROM events WHERE date = ? AND gone = 0 AND grp IN (SELECT grp FROM members WHERE user = ?)
      ORDER BY start IS NULL, start, id
    `).bind(date, key.user),
    env.DB.prepare('SELECT place FROM favs WHERE user = ? ORDER BY at DESC').bind(key.user),
  ]);
  const found = findSpots(new Set([...events.results, ...favs.results].map(row => row.place).filter(Boolean)));
  const { goal, home } = JSON.parse(key.body);
  return json({
    date, home, goal,
    plan: events.results.map(row => ({ name: row.title, at: found.get(row.place)?.at ?? (row.lat === null || row.lng === null ? null : [row.lat, row.lng]), start: row.start })),
    favs: favs.results.filter(row => found.has(row.place)).map(({ place }) => { const { name, at, kind } = found.get(place); return [place, name, at, kind]; }),
  });
}
