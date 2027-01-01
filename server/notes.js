import { requireMember } from './groups.js';
import { Fail, empty, invalid, json, readBody, uuid } from './http.js';
import { checkPhotos, checkPlaces, sweep } from './photos.js';

const now = () => new Date().toISOString();

const text = (value, max, blank = false) => {
  const body = typeof value === 'string' ? value.trim() : '';
  if (!body && !blank) throw invalid('내용을 적어 주세요');
  if (body.length > max) throw invalid(`${max.toLocaleString('ko-KR')}자까지 적을 수 있어요`);
  return body;
};
const changed = (result, message) => {
  if (!result.meta.changes) throw new Fail(404, 'missing', message);
  return empty();
};
// 사진이나 장소를 붙이면 글은 비워 둘 수 있습니다.
async function content(request, env, user, max, old) {
  const body = await readBody(request);
  const [photos, places] = [await checkPhotos(env, user, body.photos, 6), checkPlaces(body.places, old)];
  return [text(body.body, max, photos !== '[]' || places !== '[]'), photos, places];
}
const open = row => ({ ...row, photos: JSON.parse(row.photos), places: JSON.parse(row.places) });

export async function listNotes(request, env, user) {
  const { results } = await env.DB.prepare(`SELECT id, body, photos, places, at FROM notes WHERE user = ? AND id NOT LIKE '%:%' ORDER BY at DESC`).bind(user.id).all();
  return json({ notes: results.map(open) });
}

export async function saveNote(request, env, user, id) {
  const values = await content(request, env, user, 5000);
  const [result] = await env.DB.batch([env.DB.prepare(`
    INSERT INTO notes (id, user, body, photos, places, at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, photos = excluded.photos, places = excluded.places, at = excluded.at WHERE notes.user = excluded.user
  `).bind(uuid(id), user.id, ...values, now()), sweep(env, user.id)]);
  return changed(result, '메모를 찾지 못했어요');
}

export async function deleteNote(request, env, user, id) {
  const [result] = await env.DB.batch([env.DB.prepare(`DELETE FROM notes WHERE id = ? AND user = ? AND id NOT LIKE '%:%'`).bind(id, user.id), sweep(env, user.id)]);
  return changed(result, '이미 지운 메모예요');
}

// 추가하고 10분 안에 본인이 다시 손본 것은 알리지 않습니다.
const worthTelling = ({ user, owner, made, added }) => user !== owner || !added || new Date(made) - new Date(added) > 6e5;

export async function listPosts(request, env, user, grp) {
  await requireMember(env, user, grp);
  const [posts, comments, news, changes] = await env.DB.batch([
    env.DB.prepare(`
      SELECT posts.id, posts.user, posts.body, posts.photos, posts.places, posts.made, posts.at, users.name, users.color, users.photo,
        (SELECT COUNT(*) FROM likes WHERE post = posts.id) AS likes,
        EXISTS (SELECT 1 FROM likes WHERE post = posts.id AND user = ?1) AS liked
      FROM posts JOIN users ON users.id = posts.user WHERE posts.grp = ?2 AND posts.places NOT LIKE '[{"kind":"cost"%' AND posts.places NOT LIKE '[{"kind":"wanted"%' AND posts.places NOT LIKE '[{"kind":"course"%' AND posts.places NOT LIKE '[{"kind":"shot"%' AND NOT EXISTS (SELECT 1 FROM events WHERE events.id = posts.id) ORDER BY posts.made DESC LIMIT 200
    `).bind(user.id, grp),
    env.DB.prepare(`
      SELECT comments.id, comments.post, comments.user, comments.body, comments.made, users.name, users.color, users.photo
      FROM comments JOIN users ON users.id = comments.user JOIN posts ON posts.id = comments.post
      WHERE posts.grp = ? ORDER BY comments.made
    `).bind(grp),
    // 일정을 추가한 시각은 같은 id로 만든 빈 글의 made에 있습니다. 지운 일정은 빼고, 내용은 지금 일정에서 읽습니다.
    env.DB.prepare(`
      SELECT events.id, events.date, events.start, events.title, events.place, posts.user, posts.made, users.name, users.color, users.photo
      FROM posts JOIN events ON events.id = posts.id AND events.grp = posts.grp JOIN users ON users.id = posts.user
      WHERE posts.grp = ? AND events.gone = 0 ORDER BY posts.made DESC LIMIT 200
    `).bind(grp),
    // 일정마다 마지막으로 바꾸거나 지운 기록 하나. 추가한 시각을 모르는 예전 일정은 다른 사람이 고쳤거나 지웠을 때만 압니다.
    env.DB.prepare(`
      SELECT events.id, events.date, events.start, events.title, events.place, events.gone, events.owner, events.by AS user, events.at AS made, posts.made AS added, users.name, users.color, users.photo
      FROM events LEFT JOIN posts ON posts.id = events.id JOIN users ON users.id = events.by
      WHERE events.grp = ? AND (events.at > posts.made OR (posts.made IS NULL AND (events.gone = 1 OR events.by <> events.owner)))
      ORDER BY events.at DESC LIMIT 100
    `).bind(grp),
  ]);
  return json({
    posts: posts.results.map(post => ({
      ...open(post), liked: post.liked === 1, comments: comments.results.filter(comment => comment.post === post.id),
    })),
    news: [...news.results.map(row => ({ ...row, type: 'add' })), ...changes.results.filter(worthTelling).map(({ owner, added, gone, ...row }) => ({ ...row, type: gone ? 'gone' : 'edit' }))],
  });
}

/* 조사 요청. 글과 같은 표에 두고 글 목록에는 섞지 않습니다. */
const WANTED = `places LIKE '[{"kind":"wanted"%'`;
const wantedRow = ({ places, ...row }) => { const [{ name, hint }] = JSON.parse(places); return { ...row, name, hint }; };
export async function groupWanted(request, env, user, grp) {
  await requireMember(env, user, grp);
  const { results } = await env.DB.prepare(`SELECT id, user, places, made FROM posts WHERE grp = ? AND ${WANTED} ORDER BY made DESC LIMIT 50`).bind(grp).all();
  return json({ wanted: results.map(wantedRow) });
}
// 조사하는 쪽에서 로그인 없이 읽습니다. 누가, 어느 그룹에서 요청했는지는 내보내지 않습니다.
export async function openWanted(request, env) {
  const { results } = await env.DB.prepare(`SELECT id, places, made FROM posts WHERE ${WANTED} ORDER BY made DESC LIMIT 50`).all();
  return json({ wanted: results.map(wantedRow) });
}

/* 여행 코스. 그룹 사람 모두가 보고, 만든 사람만 고치고 지웁니다. */
export async function groupCourses(request, env, user, grp) {
  await requireMember(env, user, grp);
  const { results } = await env.DB.prepare(`SELECT id, user, places, made, at FROM posts WHERE grp = ? AND places LIKE '[{"kind":"course"%' ORDER BY at DESC LIMIT 100`).bind(grp).all();
  return json({ courses: results.map(({ places, ...row }) => { const [{ kind, ...course }] = JSON.parse(places); return { ...row, ...course }; }) });
}

export async function savePost(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  const row = await env.DB.prepare('SELECT places FROM posts WHERE id = ? AND grp = ?').bind(id, grp).first();
  const values = await content(request, env, user, 2000, JSON.parse(row?.places ?? '[]'));
  const at = now();
  const [result] = await env.DB.batch([env.DB.prepare(`
    INSERT INTO posts (id, grp, user, body, photos, places, made, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, photos = excluded.photos, places = excluded.places, at = excluded.at WHERE posts.user = excluded.user AND posts.grp = excluded.grp
  `).bind(uuid(id), grp, user.id, ...values, at, at), sweep(env, user.id)]);
  return changed(result, '내가 쓴 글만 고칠 수 있어요');
}

export async function deletePost(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  const [result] = await env.DB.batch([env.DB.prepare('DELETE FROM posts WHERE id = ? AND grp = ? AND user = ?').bind(id, grp, user.id), sweep(env, user.id)]);
  return changed(result, '내가 쓴 글만 지울 수 있어요');
}

const requirePost = async (env, user, grp, id) => {
  await requireMember(env, user, grp);
  if (!(await env.DB.prepare('SELECT 1 FROM posts WHERE id = ? AND grp = ?').bind(id, grp).first())) throw new Fail(404, 'missing', '지워진 글이에요');
};

export async function likePost(request, env, user, grp, id) {
  await requirePost(env, user, grp, id);
  const { on } = await readBody(request);
  await env.DB.prepare(on === true
    ? 'INSERT INTO likes (post, user) VALUES (?, ?) ON CONFLICT DO NOTHING'
    : 'DELETE FROM likes WHERE post = ? AND user = ?').bind(id, user.id).run();
  return empty();
}

// 체크리스트 한 줄을 체크하거나 풉니다. 글은 쓴 사람만 고치지만 체크는 그룹 사람 누구나 합니다.
export async function checkPost(request, env, user, grp, id) {
  await requirePost(env, user, grp, id);
  const { line, text: wanted, on } = await readBody(request);
  for (let i = 0; i < 5; i++) {
    const { body } = await env.DB.prepare('SELECT body FROM posts WHERE id = ?').bind(id).first();
    const lines = body.split('\n');
    const fits = row => row !== undefined && /^[☐☑] /.test(row) && row.slice(2) === wanted;
    const at = fits(lines[line]) ? line : lines.findIndex(fits);
    if (at < 0) throw new Fail(409, 'changed', '그사이 글이 바뀌었어요. 다시 확인해 주세요');
    lines[at] = `${on === true ? '☑' : '☐'} ${wanted}`;
    const next = lines.join('\n');
    if (next === body) return empty();
    const { meta } = await env.DB.prepare('UPDATE posts SET body = ? WHERE id = ? AND body = ?').bind(next, id, body).run();
    if (meta.changes) return empty();
  }
  throw new Fail(409, 'busy', '다른 사람도 체크하고 있어요. 다시 눌러 주세요');
}

// 투표 항목 하나를 고르거나 뺍니다. 여러 개를 골라도 됩니다.
export async function votePost(request, env, user, grp, id) {
  await requirePost(env, user, grp, id);
  const { vote, text: wanted, on } = await readBody(request);
  for (let i = 0; i < 5; i++) {
    const { places } = await env.DB.prepare('SELECT places FROM posts WHERE id = ?').bind(id).first();
    const list = JSON.parse(places);
    const option = list.find(item => item.kind === 'vote' && item.id === vote)?.options.find(one => one.text === wanted);
    if (!option) throw new Fail(409, 'changed', '그사이 투표가 바뀌었어요. 다시 확인해 주세요');
    option.users = option.users.filter(one => one !== user.id);
    if (on === true) option.users.push(user.id);
    const { meta } = await env.DB.prepare('UPDATE posts SET places = ? WHERE id = ? AND places = ?').bind(JSON.stringify(list), id, places).run();
    if (meta.changes) return empty();
  }
  throw new Fail(409, 'busy', '다른 사람도 투표하고 있어요. 다시 눌러 주세요');
}

export async function addComment(request, env, user, grp, post) {
  await requirePost(env, user, grp, post);
  const body = await readBody(request);
  await env.DB.prepare('INSERT INTO comments (id, post, user, body, made) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(uuid(body.id), post, user.id, text(body.body, 500), now()).run();
  return empty();
}

export async function deleteComment(request, env, user, grp, post, id) {
  await requirePost(env, user, grp, post);
  return changed(await env.DB.prepare('DELETE FROM comments WHERE id = ? AND post = ? AND user = ?').bind(id, post, user.id).run(), '내가 쓴 댓글만 지울 수 있어요');
}
