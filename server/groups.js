import { checkColor, checkName, cleanCode, limit, newCode, newId } from './auth.js';
import { Fail, empty, invalid, json, readBody } from './http.js';
import { checkPhotos, sweep } from './photos.js';
import { watchOf } from './watch.js';

const MAX_GROUPS = 10;
const MAX_MEMBERS = 30;
const now = () => new Date().toISOString();

const groupName = value => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 20) throw invalid('그룹 이름은 20자까지 적을 수 있어요');
  return name;
};

// 그룹에 없는 사람에게는 그룹이 있는지도 알려 주지 않습니다.
export async function requireMember(env, user, id) {
  const group = await env.DB.prepare(`
    SELECT groups.* FROM groups JOIN members ON members.grp = groups.id WHERE groups.id = ? AND members.user = ?
  `).bind(id ?? '', user.id).first();
  if (!group) throw new Fail(404, 'group', '그룹을 찾지 못했어요');
  return group;
}

const requireOwner = async (env, user, id) => {
  const group = await requireMember(env, user, id);
  if (group.owner !== user.id) throw new Fail(403, 'owner', '그룹을 만든 사람만 할 수 있어요');
  return group;
};

export async function me(request, env, user) {
  const [groups, members, favs, asks, watch] = await env.DB.batch([
    env.DB.prepare(`
      SELECT groups.id, groups.name, groups.code, groups.owner, groups.door FROM groups JOIN members ON members.grp = groups.id
      WHERE members.user = ? ORDER BY members.joined
    `).bind(user.id),
    env.DB.prepare(`
      SELECT members.grp, users.id, users.name, users.color, users.photo, members.share FROM members JOIN users ON users.id = members.user
      WHERE members.grp IN (SELECT grp FROM members WHERE user = ?) ORDER BY members.joined
    `).bind(user.id),
    env.DB.prepare('SELECT place FROM favs WHERE user = ? ORDER BY at').bind(user.id),
    env.DB.prepare(`
      SELECT asks.grp, users.id, users.login, users.name, users.color FROM asks JOIN users ON users.id = asks.user
      WHERE asks.grp IN (SELECT grp FROM members WHERE user = ?) ORDER BY asks.at
    `).bind(user.id),
    watchOf(env, user.id),
  ]);
  return json({
    user,
    watch: watch.results.length > 0,
    favs: favs.results.map(row => row.place),
    groups: groups.results.map(group => ({
      ...group,
      members: members.results.filter(row => row.grp === group.id)
        .map(({ id, name, color, photo, share }) => ({ id, name, color, photo, share: share === 1 })),
      asks: asks.results.filter(row => row.grp === group.id).map(({ grp, ...person }) => person),
    })),
  });
}

export async function editMe(request, env, user) {
  const body = await readBody(request);
  const photo = body.photo === undefined ? user.photo : body.photo && JSON.parse(await checkPhotos(env, user, [body.photo], 1))[0];
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET name = ?, color = ?, photo = ? WHERE id = ?')
      .bind(checkName(body.name ?? user.name), checkColor(body.color ?? user.color), photo || null, user.id),
    sweep(env, user.id),
  ]);
  return empty();
}

// 만든 그룹은 가장 오래된 다른 사람에게 넘기고, 아무도 없으면 지웁니다.
const passOn = (env, user, id) => [
  env.DB.prepare('DELETE FROM members WHERE grp = ? AND user = ?').bind(id, user),
  env.DB.prepare(`
    UPDATE groups SET owner = (SELECT user FROM members WHERE grp = groups.id ORDER BY joined LIMIT 1)
    WHERE id = ? AND owner = ? AND EXISTS (SELECT 1 FROM members WHERE grp = groups.id)
  `).bind(id, user),
  env.DB.prepare('DELETE FROM groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM members WHERE grp = groups.id)').bind(id),
];

export async function deleteMe(request, env, user) {
  const { results } = await env.DB.prepare('SELECT grp FROM members WHERE user = ?').bind(user.id).all();
  await env.DB.batch([
    ...results.flatMap(row => passOn(env, user.id, row.grp)),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  return empty({ 'set-cookie': 'sid=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax' });
}

async function join(env, user, id) {
  const { meta } = await env.DB.prepare(`
    INSERT INTO members (grp, user, joined)
    SELECT ?1, ?2, ?3
    WHERE (SELECT COUNT(*) FROM members WHERE user = ?2) < ${MAX_GROUPS} AND (SELECT COUNT(*) FROM members WHERE grp = ?1) < ${MAX_MEMBERS}
    ON CONFLICT DO NOTHING
  `).bind(id, user.id, now()).run();
  return meta.changes > 0;
}

const full = () => invalid('그룹 인원이 다 찼거나 들어갈 수 있는 그룹 수를 넘었어요');

// 가입할 그룹을 고를 때 보여 줍니다. 구성원 이름과 초대 코드는 주지 않습니다.
export async function listGroups(request, env, user) {
  const { results } = await env.DB.prepare(`
    SELECT groups.id, groups.name, groups.door, users.name AS owner,
      (SELECT COUNT(*) FROM members WHERE grp = groups.id) AS count,
      EXISTS (SELECT 1 FROM asks WHERE grp = groups.id AND user = ?1) AS asked
    FROM groups JOIN users ON users.id = groups.owner
    WHERE NOT EXISTS (SELECT 1 FROM members WHERE grp = groups.id AND user = ?1) ORDER BY groups.made DESC LIMIT 100
  `).bind(user.id).all();
  return json({ groups: results.map(row => ({ ...row, asked: row.asked === 1 })) });
}

export async function askGroup(request, env, user, id) {
  await limit(env, `join ${user.id}`);
  const group = await env.DB.prepare('SELECT id, door FROM groups WHERE id = ?').bind(id).first();
  if (!group) throw new Fail(404, 'group', '그룹을 찾지 못했어요');
  if (group.door === 'open') {
    if (!await join(env, user, id) && !await env.DB.prepare('SELECT 1 FROM members WHERE grp = ? AND user = ?').bind(id, user.id).first()) throw full();
    await env.DB.prepare('DELETE FROM asks WHERE grp = ? AND user = ?').bind(id, user.id).run();
    return json({ joined: true });
  }
  await env.DB.prepare(`
    INSERT INTO asks (grp, user, at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM members WHERE grp = ?1 AND user = ?2) ON CONFLICT DO NOTHING
  `).bind(id, user.id, now()).run();
  return json({ joined: false });
}

export async function acceptAsk(request, env, user, id, target) {
  await requireMember(env, user, id);
  if (!await env.DB.prepare('SELECT 1 FROM asks WHERE grp = ? AND user = ?').bind(id, target).first()) throw new Fail(404, 'missing', '이미 처리했거나 취소한 신청이에요');
  if (!await join(env, { id: target }, id) && !await env.DB.prepare('SELECT 1 FROM members WHERE grp = ? AND user = ?').bind(id, target).first()) throw full();
  await env.DB.prepare('DELETE FROM asks WHERE grp = ? AND user = ?').bind(id, target).run();
  return empty();
}

// 신청한 본인이 취소하거나 그룹 사람이 거절합니다.
export async function dropAsk(request, env, user, id, target) {
  if (target !== user.id) await requireMember(env, user, id);
  await env.DB.prepare('DELETE FROM asks WHERE grp = ? AND user = ?').bind(id, target).run();
  return empty();
}

export async function addGroup(request, env, user) {
  const name = groupName((await readBody(request)).name);
  const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM members WHERE user = ?').bind(user.id).first();
  if (count >= MAX_GROUPS) throw invalid(`그룹은 ${MAX_GROUPS}개까지 들어갈 수 있어요`);
  const id = newId();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO groups (id, name, code, owner, made) VALUES (?, ?, ?, ?, ?)').bind(id, name, newCode(8), user.id, now()),
    env.DB.prepare('INSERT INTO members (grp, user, joined) VALUES (?, ?, ?)').bind(id, user.id, now()),
  ]);
  return json({ id }, 201);
}

export async function joinGroup(request, env, user) {
  await limit(env, `join ${user.id}`);
  const code = cleanCode((await readBody(request)).code);
  const group = await env.DB.prepare('SELECT id FROM groups WHERE code = ?').bind(code).first();
  if (!group) throw new Fail(404, 'code', '초대 코드를 확인해 주세요');
  const joined = await join(env, user, group.id);
  if (!joined && !(await env.DB.prepare('SELECT 1 FROM members WHERE grp = ? AND user = ?').bind(group.id, user.id).first())) {
    throw full();
  }
  await env.DB.prepare('DELETE FROM asks WHERE grp = ? AND user = ?').bind(group.id, user.id).run();
  return json({ id: group.id });
}

export async function editGroup(request, env, user, id) {
  const group = await requireOwner(env, user, id);
  const body = await readBody(request);
  if (body.door !== undefined && body.door !== 'ask' && body.door !== 'open') throw invalid('가입 방법을 다시 골라 주세요');
  await env.DB.prepare('UPDATE groups SET door = ?, name = ?, code = ? WHERE id = ?')
    .bind(body.door ?? group.door, body.name === undefined ? group.name : groupName(body.name), body.newCode === true ? newCode(8) : group.code, id).run();
  return empty();
}

export async function editShare(request, env, user, id) {
  await requireMember(env, user, id);
  const { share } = await readBody(request);
  if (typeof share !== 'boolean') throw invalid('공개 여부를 다시 골라 주세요');
  await env.DB.prepare('UPDATE members SET share = ? WHERE grp = ? AND user = ?').bind(share ? 1 : 0, id, user.id).run();
  return empty();
}

export async function removeMember(request, env, user, id, target) {
  if (target === user.id) await requireMember(env, user, id);
  else await requireOwner(env, user, id);
  await env.DB.batch(passOn(env, target, id));
  return empty();
}

const placeId = value => {
  if (typeof value !== 'string' || !/^p\d{3,6}$/.test(value)) throw invalid('장소를 다시 골라 주세요');
  return value;
};

export async function editFavs(request, env, user) {
  const body = await readBody(request);
  const list = value => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 1000) throw invalid('찜 목록을 확인해 주세요');
    return value.map(placeId);
  };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO favs (user, place, at) SELECT ?, value, ? FROM json_each(?) WHERE true ON CONFLICT DO NOTHING')
      .bind(user.id, now(), JSON.stringify(list(body.add))),
    env.DB.prepare('DELETE FROM favs WHERE user = ? AND place IN (SELECT value FROM json_each(?))')
      .bind(user.id, JSON.stringify(list(body.remove))),
  ]);
  return empty();
}

export async function groupFavs(request, env, user, id) {
  await requireMember(env, user, id);
  const { results } = await env.DB.prepare(`
    SELECT favs.user, favs.place FROM favs JOIN members ON members.user = favs.user WHERE members.grp = ? ORDER BY favs.at DESC
  `).bind(id).all();
  return json({ favs: results });
}
