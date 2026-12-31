import { empty, Fail, invalid, json, placeId, readBody, uuid } from './http.js';
import { checkPhotos, sweep } from './photos.js';

const MAX_PHOTOS = 6;

// 내 후기와 같은 그룹 사람의 후기만 줍니다.
export async function listReviews(request, env, user) {
  const { results } = await env.DB.prepare(`
    SELECT reviews.*, users.name, users.color, users.photo FROM reviews JOIN users ON users.id = reviews.user
    WHERE reviews.user = ?1 OR reviews.user IN (SELECT b.user FROM members a JOIN members b ON b.grp = a.grp WHERE a.user = ?1)
    ORDER BY reviews.made DESC LIMIT 1000
  `).bind(user.id).all();
  return json({ reviews: results.map(({ name, color, photo, ...row }) => ({ ...row, photos: JSON.parse(row.photos), by: { id: row.user, name, color, photo } })) });
}

// 한 사람이 한 장소에 하나만 씁니다. visit에 내 방문 기록을 보내면 다녀온 날짜를 같이 남기고, 보내지 않으면 예전 날짜를 둡니다.
export async function saveReview(request, env, user, id) {
  uuid(id);
  const body = await readBody(request);
  const place = placeId(body.place);
  if (!place) throw invalid('장소를 골라 주세요');
  if (!Number.isInteger(body.stars) || body.stars < 1 || body.stars > 5) throw invalid('별점을 골라 주세요');
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (text.length > 1000) throw invalid('후기는 1,000자까지 적을 수 있어요');
  const photos = await checkPhotos(env, user, body.photos, MAX_PHOTOS);
  let been = null;
  if (body.visit !== undefined && body.visit !== null) {
    const visit = await env.DB.prepare('SELECT date FROM visits WHERE id = ? AND user = ?').bind(uuid(body.visit), user.id).first();
    if (!visit) throw new Fail(404, 'missing', '방문 기록을 찾지 못했어요');
    been = visit.date;
  }
  const at = new Date().toISOString();
  const [saved] = await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO reviews (id, user, place, stars, body, photos, been, made, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
      ON CONFLICT (user, place) DO UPDATE SET stars = excluded.stars, body = excluded.body, photos = excluded.photos, been = CASE WHEN ?9 THEN excluded.been ELSE reviews.been END, at = excluded.at
    `).bind(id, user.id, place, body.stars, text, photos, been, at, body.visit === undefined ? 0 : 1),
    sweep(env, user.id),
  ]);
  if (!saved.meta.changes) throw new Fail(409, 'taken', '화면을 새로고침한 뒤 다시 해 주세요');
  return empty();
}

export async function deleteReview(request, env, user, id) {
  await env.DB.prepare('DELETE FROM reviews WHERE id = ? AND user = ?').bind(id, user.id).run();
  await sweep(env, user.id).run();
  return empty();
}
