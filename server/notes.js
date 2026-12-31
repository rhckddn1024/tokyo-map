import { requireMember } from './groups.js';
import { Fail, empty, invalid, json, readBody } from './http.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const now = () => new Date().toISOString();

export const uuid = value => {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid('화면을 새로고침한 뒤 다시 해 주세요');
  return value;
};
const text = (value, max) => {
  const body = typeof value === 'string' ? value.trim() : '';
  if (!body) throw invalid('내용을 적어 주세요');
  if (body.length > max) throw invalid(`${max.toLocaleString('ko-KR')}자까지 적을 수 있어요`);
  return body;
};
const changed = (result, message) => {
  if (!result.meta.changes) throw new Fail(404, 'missing', message);
  return empty();
};

export async function listNotes(request, env, user) {
  const { results } = await env.DB.prepare('SELECT id, body, at FROM notes WHERE user = ? ORDER BY at DESC').bind(user.id).all();
  return json({ notes: results });
}

export async function saveNote(request, env, user, id) {
  const body = text((await readBody(request)).body, 5000);
  const result = await env.DB.prepare(`
    INSERT INTO notes (id, user, body, at) VALUES (?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, at = excluded.at WHERE notes.user = excluded.user
  `).bind(uuid(id), user.id, body, now()).run();
  return changed(result, '메모를 찾지 못했어요');
}

export const deleteNote = async (request, env, user, id) =>
  changed(await env.DB.prepare('DELETE FROM notes WHERE id = ? AND user = ?').bind(id, user.id).run(), '이미 지운 메모예요');

export async function listPosts(request, env, user, grp) {
  await requireMember(env, user, grp);
  const [posts, comments] = await env.DB.batch([
    env.DB.prepare(`
      SELECT posts.id, posts.user, posts.body, posts.made, posts.at, users.name, users.color,
        (SELECT COUNT(*) FROM likes WHERE post = posts.id) AS likes,
        EXISTS (SELECT 1 FROM likes WHERE post = posts.id AND user = ?1) AS liked
      FROM posts JOIN users ON users.id = posts.user WHERE posts.grp = ?2 ORDER BY posts.made DESC LIMIT 200
    `).bind(user.id, grp),
    env.DB.prepare(`
      SELECT comments.id, comments.post, comments.user, comments.body, comments.made, users.name, users.color
      FROM comments JOIN users ON users.id = comments.user JOIN posts ON posts.id = comments.post
      WHERE posts.grp = ? ORDER BY comments.made
    `).bind(grp),
  ]);
  return json({
    posts: posts.results.map(post => ({
      ...post, liked: post.liked === 1, comments: comments.results.filter(comment => comment.post === post.id),
    })),
  });
}

export async function savePost(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  const body = text((await readBody(request)).body, 2000);
  const at = now();
  const result = await env.DB.prepare(`
    INSERT INTO posts (id, grp, user, body, made, at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET body = excluded.body, at = excluded.at WHERE posts.user = excluded.user AND posts.grp = excluded.grp
  `).bind(uuid(id), grp, user.id, body, at, at).run();
  return changed(result, '내가 쓴 글만 고칠 수 있어요');
}

export async function deletePost(request, env, user, grp, id) {
  await requireMember(env, user, grp);
  return changed(await env.DB.prepare('DELETE FROM posts WHERE id = ? AND grp = ? AND user = ?').bind(id, grp, user.id).run(), '내가 쓴 글만 지울 수 있어요');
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
