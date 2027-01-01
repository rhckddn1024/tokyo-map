import { requireMember } from './groups.js';
import { Fail, UUID, coordinate, empty, invalid, json, placeId, readBody } from './http.js';
import { checkPhotos, sweep } from './photos.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-06';

const realDate = text => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
};

const checks = {
  date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || !realDate(value)
      || value < FIRST_DAY || value > LAST_DAY) throw invalid('여행 기간 안의 날짜를 골라 주세요');
    return value;
  },
  start(value) {
    if (value === null) return null;
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalid('시작 시각을 확인해 주세요');
    return value;
  },
  min(value) {
    if (!Number.isInteger(value) || value < 5 || value > 1440) throw invalid('소요 시간은 5분부터 24시간까지예요');
    return value;
  },
  title(value) {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 80) throw invalid('제목은 1~80자로 적어 주세요');
    return title;
  },
  place: placeId,
  lat: value => coordinate(value, 90),
  lng: value => coordinate(value, 180),
  memo(value) {
    if (typeof value !== 'string' || value.length > 500) throw invalid('메모는 500자까지 적을 수 있어요');
    return value;
  },
  gone(value) {
    if (typeof value !== 'boolean') throw invalid('삭제 여부를 확인해 주세요');
    return value ? 1 : 0;
  },
};

const toEvent = ({ grp, ...row }) => ({ ...row, gone: row.gone === 1 });
const bump = (db, grp) => db.prepare('UPDATE groups SET rev = rev + 1 WHERE id = ?').bind(grp);
const find = (db, grp, id) => db.prepare('SELECT * FROM events WHERE id = ? AND grp = ?').bind(id, grp).first();

export async function listPlan(request, env, user, grp) {
  const { rev } = await requireMember(env, user, grp);
  if (new URL(request.url).searchParams.get('rev') === String(rev)) return empty();
  const { results } = await env.DB.prepare('SELECT * FROM events WHERE grp = ? ORDER BY date, start IS NULL, start, id').bind(grp).all();
  const { results: rows } = await env.DB.prepare(`SELECT user, photos, places FROM posts WHERE grp = ? AND ${SHOT} ORDER BY made`).bind(grp).all();
  const shots = {};
  for (const { user: owner, photos, places } of rows) (shots[JSON.parse(places)[0].event] ??= []).push(...JSON.parse(photos).map(id => ({ id, user: owner })));
  return json({ rev, events: results.map(toEvent), shots });
}

/* 일정 사진. 예약 확인 화면 같은 것을 그룹 사람 누구나 붙입니다. 한 사람이 한 일정에 붙인 사진을 글 하나로 두고, 글 목록에는 섞지 않습니다. */
const SHOT = `places LIKE '[{"kind":"shot"%'`;
export async function saveShots(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  if (!(await find(env.DB, grp, id))) throw new Fail(404, 'missing', '일정을 찾지 못했어요');
  const photos = await checkPhotos(env, user, (await readBody(request)).photos, 6);
  const [key, at] = [`shot:${id}:${user.id}`, new Date().toISOString()];
  await env.DB.batch([
    photos === '[]'
      ? env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(key)
      : env.DB.prepare(`
        INSERT INTO posts (id, grp, user, body, photos, places, made, at) VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, ?6)
        ON CONFLICT (id) DO UPDATE SET photos = excluded.photos, at = excluded.at
      `).bind(key, grp, user.id, photos, JSON.stringify([{ kind: 'shot', event: id }]), at),
    bump(env.DB, grp),
    sweep(env, user.id),
  ]);
  return empty();
}

export async function addEvent(request, env, user, grp) {
  await requireMember(env, user, grp);
  const body = await readBody(request);
  if (typeof body.id !== 'string' || !UUID.test(body.id)) throw invalid('일정을 다시 추가해 주세요');
  const event = {
    date: checks.date(body.date),
    start: checks.start(body.start ?? null),
    min: checks.min(body.min),
    title: checks.title(body.title),
    place: checks.place(body.place),
    lat: checks.lat(body.lat),
    lng: checks.lng(body.lng),
    memo: checks.memo(body.memo ?? ''),
  };
  const at = new Date().toISOString();
  await env.DB.batch([
    bump(env.DB, grp),
    env.DB.prepare(`
      INSERT INTO events (id, grp, date, start, min, title, place, lat, lng, memo, gone, rev, owner, by, at)
      SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ?, 0, rev, ?, ?, ? FROM groups WHERE id = ?
      ON CONFLICT (id) DO NOTHING
    `).bind(body.id, event.date, event.start, event.min, event.title, event.place, event.lat, event.lng, event.memo, user.id, user.id, at, grp),
    // 그룹 글 목록에 일정을 추가한 소식을 띄우려고 같은 id로 빈 글을 남깁니다.
    env.DB.prepare(`
      INSERT INTO posts (id, grp, user, body, made, at) SELECT id, grp, owner, '', ?1, ?1 FROM events WHERE id = ?2 AND grp = ?3 AND owner = ?4
      ON CONFLICT (id) DO NOTHING
    `).bind(at, body.id, grp, user.id),
  ]);
  const saved = await find(env.DB, grp, body.id);
  if (!saved) throw invalid('일정을 다시 추가해 주세요');
  return json({ event: toEvent(saved) }, 201);
}

export async function editEvent(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  const body = await readBody(request);
  if (!Number.isInteger(body.rev)) throw invalid('일정을 새로 불러와 주세요');
  const fields = Object.keys(checks).filter(name => body[name] !== undefined);
  if (!fields.length) throw invalid('바꿀 내용이 없어요');
  const values = fields.map(name => checks[name](body[name]));

  const [, updated] = await env.DB.batch([
    bump(env.DB, grp),
    env.DB.prepare(`
      UPDATE events
      SET ${fields.map(name => `${name} = ?`).join(', ')}, by = ?, at = ?, rev = (SELECT rev FROM groups WHERE id = events.grp)
      WHERE id = ? AND grp = ? AND rev = ?
      RETURNING *
    `).bind(...values, user.id, new Date().toISOString(), id, grp, body.rev),
  ]);
  if (updated.results.length) return json({ event: toEvent(updated.results[0]) });

  const latest = await find(env.DB, grp, id);
  if (!latest) throw new Fail(404, 'missing', '일정을 찾지 못했어요');
  throw new Fail(409, 'conflict', '다른 사람이 먼저 고쳤어요', { event: toEvent(latest) });
}
