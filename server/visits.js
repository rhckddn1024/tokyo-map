import { requireMember } from './groups.js';
import { Fail, empty, invalid, json, readBody } from './http.js';
import { uuid } from './notes.js';

const DAY = /^\d{4}-\d\d-\d\d$/;

// 갔던 곳의 날짜는 도쿄 시간으로 정합니다.
const tokyoDate = time => new Date(time + 9 * 36e5).toISOString().slice(0, 10);

const time = value => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isNaN(at) || at > Date.now() + 10 * 6e4 || at < Date.UTC(2026, 0)) throw invalid('시각을 확인해 주세요');
  return at;
};
const coordinate = (value, max) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !(Math.abs(value) <= max)) throw invalid('위치를 확인해 주세요');
  return Math.round(value * 1e5) / 1e5;
};
const flag = value => {
  if (typeof value !== 'boolean') throw invalid('공개 여부를 다시 골라 주세요');
  return value ? 1 : 0;
};
const visitName = value => {
  if (typeof value !== 'string' || value.trim().length > 40) throw invalid('장소 이름은 40자까지 적을 수 있어요');
  return value.trim();
};
const placeId = value => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^p\d{3,6}$/.test(value)) throw invalid('장소를 다시 골라 주세요');
  return value;
};

const day = request => {
  const date = new URL(request.url).searchParams.get('date') ?? '';
  if (!DAY.test(date)) throw invalid('날짜를 골라 주세요');
  return date;
};
const toVisit = row => ({ ...row, hide: row.hide === 1 });

export async function listVisits(request, env, user) {
  const { results } = await env.DB.prepare('SELECT * FROM visits WHERE user = ? AND date = ? ORDER BY start').bind(user.id, day(request)).all();
  return json({ visits: results.map(toVisit) });
}

// 다른 사람 것은 그 사람이 이 그룹에 공개했고, 숨기지 않은 기록만 줍니다.
export async function groupVisits(request, env, user, id) {
  await requireMember(env, user, id);
  const { results } = await env.DB.prepare(`
    SELECT visits.* FROM visits JOIN members ON members.user = visits.user
    WHERE members.grp = ?1 AND visits.date = ?2 AND (visits.user = ?3 OR (members.share = 1 AND visits.hide = 0))
    ORDER BY visits.start
  `).bind(id, day(request), user.id).all();
  return json({ visits: results.map(toVisit) });
}

// 머무는 동안 같은 id로 여러 번 보내면 끝난 시각만 늘어납니다.
export async function saveVisit(request, env, user, id) {
  const body = await readBody(request);
  const start = time(body.start);
  const end = time(body.end);
  if (end < start || end - start > 864e5) throw invalid('머문 시간을 확인해 주세요');
  const lat = coordinate(body.lat, 90);
  const lng = coordinate(body.lng, 180);
  const place = placeId(body.place);
  const name = visitName(body.name ?? '');
  if ((lat === null || lng === null) && !place && !name) throw invalid('장소를 골라 주세요');
  const { meta } = await env.DB.prepare(`
    INSERT INTO visits (id, user, date, start, end, lat, lng, place, name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET end = MAX(end, excluded.end) WHERE visits.user = excluded.user
  `).bind(uuid(id), user.id, tokyoDate(start), new Date(start).toISOString(), new Date(end).toISOString(), lat, lng, place, name).run();
  if (!meta.changes) throw new Fail(404, 'missing', '기록을 찾지 못했어요');
  return empty();
}

export async function editVisit(request, env, user, id) {
  const body = await readBody(request);
  const sets = [];
  const values = [];
  if (body.hide !== undefined) { sets.push('hide = ?'); values.push(flag(body.hide)); }
  if (body.place !== undefined) { sets.push('place = ?'); values.push(placeId(body.place)); }
  if (body.name !== undefined) { sets.push('name = ?'); values.push(visitName(body.name)); }
  if (!sets.length) throw invalid('바꿀 내용이 없어요');
  const { meta } = await env.DB.prepare(`UPDATE visits SET ${sets.join(', ')} WHERE id = ? AND user = ?`).bind(...values, id, user.id).run();
  if (!meta.changes) throw new Fail(404, 'missing', '기록을 찾지 못했어요');
  return empty();
}

export async function deleteVisit(request, env, user, id) {
  await env.DB.prepare('DELETE FROM visits WHERE id = ? AND user = ?').bind(id, user.id).run();
  return empty();
}

export async function deleteVisits(request, env, user) {
  await env.DB.prepare('DELETE FROM visits WHERE user = ?').bind(user.id).run();
  return empty();
}
