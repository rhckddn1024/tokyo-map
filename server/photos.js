import { Fail, UUID, coordinate, empty, invalid, placeId, uuid } from './http.js';

const MAX_BYTES = 900_000;
const MAX_PHOTOS = 300;
const KEEP = 36e5;

const typeOf = bytes => {
  const starts = (...head) => head.every((byte, i) => bytes[i] === byte);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  throw invalid('사진 파일이 아니에요');
};

// 프로필, 메모, 글, 후기 어디에도 쓰지 않는 사진을 지웁니다. 지금 쓰는 중인 글의 사진일 수 있어서 한 시간은 남겨 둡니다.
export const sweep = (env, user) => env.DB.prepare(`
  DELETE FROM photos WHERE user = ?1 AND at < ?2
    AND id NOT IN (SELECT photo FROM users WHERE id = ?1 AND photo IS NOT NULL)
    AND id NOT IN (SELECT value FROM notes, json_each(notes.photos) WHERE notes.user = ?1)
    AND id NOT IN (SELECT value FROM posts, json_each(posts.photos) WHERE posts.user = ?1)
    AND id NOT IN (SELECT value FROM reviews, json_each(reviews.photos) WHERE reviews.user = ?1)
`).bind(user, new Date(Date.now() - KEEP).toISOString());

export async function savePhoto(request, env, user, id) {
  uuid(id);
  if (Number(request.headers.get('content-length')) > MAX_BYTES) throw invalid('사진이 너무 커요');
  const data = await request.arrayBuffer();
  if (data.byteLength > MAX_BYTES) throw invalid('사진이 너무 커요');
  const type = typeOf(new Uint8Array(data));
  await sweep(env, user.id).run();
  const { meta } = await env.DB.prepare(`
    INSERT INTO photos (id, user, type, data, at) SELECT ?1, ?2, ?3, ?4, ?5
    WHERE (SELECT COUNT(*) FROM photos WHERE user = ?2) < ${MAX_PHOTOS} ON CONFLICT (id) DO NOTHING
  `).bind(id, user.id, type, data, new Date().toISOString()).run();
  if (!meta.changes && !(await env.DB.prepare('SELECT 1 FROM photos WHERE id = ? AND user = ?').bind(id, user.id).first())) {
    throw invalid(`사진은 ${MAX_PHOTOS}장까지 올릴 수 있어요. 필요 없는 사진을 지워 주세요`);
  }
  return empty();
}

// 내 사진, 같은 그룹 사람의 프로필과 후기 사진, 내가 있는 그룹 글의 사진만 볼 수 있습니다.
export async function getPhoto(request, env, user, id) {
  const photo = await env.DB.prepare(`
    SELECT type, data FROM photos WHERE id = ?1 AND (user = ?2
      OR EXISTS (SELECT 1 FROM users JOIN members a ON a.user = users.id JOIN members b ON b.grp = a.grp WHERE users.photo = ?1 AND users.id = photos.user AND b.user = ?2)
      OR EXISTS (SELECT 1 FROM members JOIN posts ON posts.grp = members.grp, json_each(posts.photos) WHERE members.user = ?2 AND json_each.value = ?1)
      OR EXISTS (SELECT 1 FROM members a JOIN members b ON b.grp = a.grp JOIN reviews ON reviews.user = b.user, json_each(reviews.photos) WHERE a.user = ?2 AND b.user = photos.user AND json_each.value = ?1))
  `).bind(id, user.id).first();
  if (!photo) throw new Fail(404, 'missing', '사진을 찾지 못했어요');
  return new Response(new Uint8Array(photo.data), {
    headers: { 'content-type': photo.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}

export async function checkPhotos(env, user, value, max) {
  const ids = value ?? [];
  if (!Array.isArray(ids) || ids.length > max || !ids.every(id => typeof id === 'string' && UUID.test(id))) throw invalid(`사진은 ${max}장까지 붙일 수 있어요`);
  if (!ids.length) return '[]';
  const list = JSON.stringify([...new Set(ids)]);
  const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM photos WHERE user = ? AND id IN (SELECT value FROM json_each(?))').bind(user.id, list).first();
  if (count !== new Set(ids).size) throw invalid('사진을 다시 골라 주세요');
  return list;
}

// 후기, 게시물, 영상, 메뉴처럼 글로 된 것. 주소는 https만 받습니다.
const KINDS = ['review', 'insta', 'video', 'menu'];
function checkClip(item) {
  if (!KINDS.includes(item.kind)) throw invalid('붙일 내용을 다시 골라 주세요');
  const line = (name, max) => (typeof item[name] === 'string' ? item[name].trim().slice(0, max) : '');
  const clip = { kind: item.kind, title: line('title', 120), text: line('text', 600), from: line('from', 80) };
  if (!clip.title && !clip.text) throw invalid('붙일 내용을 다시 골라 주세요');
  if (item.url) {
    const url = URL.canParse(item.url) ? new URL(item.url) : null;
    if (url?.protocol !== 'https:' || url.href.length > 500) throw invalid('주소를 확인해 주세요');
    clip.url = url.href;
  }
  if (item.place) clip.place = placeId(item.place);
  return clip;
}

// 투표. 누가 골랐는지는 서버에 있던 값만 이어받습니다. 글을 고칠 때 표를 바꿔 보낼 수 없게 하려는 것입니다.
function checkVote(item, old) {
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '';
  const texts = Array.isArray(item.options) ? item.options.map(one => (typeof one?.text === 'string' ? one.text.trim().slice(0, 60) : '')) : [];
  if (!title) throw invalid('투표 제목을 적어 주세요');
  if (texts.length < 2 || texts.length > 8 || texts.some(text => !text) || new Set(texts).size !== texts.length) throw invalid('서로 다른 항목을 2개에서 8개까지 적어 주세요');
  const id = uuid(item.id);
  const before = old.find(one => one.kind === 'vote' && one.id === id)?.options ?? [];
  return { kind: 'vote', id, title, options: texts.map(text => ({ text, users: before.find(one => one.text === text)?.users ?? [] })) };
}

// 그룹 경비 한 건. by가 냈고 for에 있는 사람들이 똑같이 나눕니다.
const userId = value => {
  if (typeof value !== 'string' || !/^[\w-]{8,64}$/.test(value)) throw invalid('사람을 다시 골라 주세요');
  return value;
};
function checkCost(item) {
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, 40) : '';
  if (!title) throw invalid('무엇에 썼는지 적어 주세요');
  if (!Number.isInteger(item.yen) || item.yen < 1 || item.yen > 10_000_000) throw invalid('금액을 확인해 주세요');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.day)) throw invalid('날짜를 확인해 주세요');
  if (!Array.isArray(item.for) || !item.for.length || item.for.length > 30) throw invalid('나눌 사람을 골라 주세요');
  return { kind: 'cost', title, yen: item.yen, day: item.day, by: userId(item.by), for: [...new Set(item.for.map(userId))], ...(item.paid === true && { paid: true }) };
}

export function checkPlaces(value, old = []) {
  const places = value ?? [];
  if (!Array.isArray(places) || places.length > 10) throw invalid('장소와 후기는 10개까지 붙일 수 있어요');
  return JSON.stringify(places.map(place => {
    if (place?.kind === 'vote') return checkVote(place, old);
    if (place?.kind === 'cost') return checkCost(place);
    if (place?.kind !== undefined) return checkClip(place);
    if (place?.id !== undefined) return { id: placeId(place.id) };
    const name = typeof place?.name === 'string' ? place.name.trim().slice(0, 40) : '';
    const [lat, lng] = [coordinate(place?.lat, 90), coordinate(place?.lng, 180)];
    if (!name || lat === null || lng === null) throw invalid('장소를 다시 골라 주세요');
    return { name, lat, lng };
  }));
}
