import { Fail, empty, invalid, json, readBody } from './http.js';

const DAYS = 180;
const ATTRS = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const bytes = text => new TextEncoder().encode(text);
const toHex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
export const newId = () => toHex(crypto.getRandomValues(new Uint8Array(10)));

// 헷갈리는 글자(I, O, 0, 1)를 뺀 코드입니다. 32글자라 나머지 연산을 해도 치우치지 않습니다.
export const newCode = length =>
  [...crypto.getRandomValues(new Uint8Array(length))].map(b => LETTERS[b % 32]).join('');
export const cleanCode = value => (typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');

// 비밀번호는 기기에서 PBKDF2로 60만 번 돌린 값만 받습니다. 여기서 서버 열쇠로 한 번 더 바꿔 저장합니다.
export async function seal(env, ...parts) {
  if (!env.SESSION_KEY) throw new Error('SESSION_KEY 값이 없습니다');
  const key = await crypto.subtle.importKey('raw', bytes(env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, bytes(parts.join('\n'))));
}

function same(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return diff === 0;
}

const checkLogin = value => {
  const login = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{3,20}$/.test(login)) throw invalid('아이디는 영어 소문자, 숫자, 밑줄로 3~20자예요');
  return login;
};
const checkKey = value => {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw invalid('비밀번호를 다시 입력해 주세요');
  return value;
};
export const checkName = value => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 12) throw invalid('이름은 12자까지 적을 수 있어요');
  return name;
};
export const checkColor = value => {
  if (!Number.isInteger(value) || value < 0 || value > 7) throw invalid('색을 다시 골라 주세요');
  return value;
};

export async function limit(env, key) {
  const { success } = await env.LOGIN_LIMIT.limit({ key });
  if (!success) throw new Fail(429, 'slow', '여러 번 시도했어요. 1분 뒤에 다시 해 주세요');
}

export const ipOf = request => request.headers.get('cf-connecting-ip') ?? 'local';

async function startSession(env, user) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE until < ?').bind(new Date(now).toISOString()),
    env.DB.prepare('INSERT INTO sessions (id, user, until) VALUES (?, ?, ?)')
      .bind(await seal(env, 'session', token), user, new Date(now + DAYS * 864e5).toISOString()),
  ]);
  return { 'set-cookie': `sid=${token}; Max-Age=${DAYS * 86400}; ${ATTRS}` };
}

const tokenOf = request => /(?:^|;\s*)sid=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];

export async function requireUser(request, env) {
  const token = tokenOf(request);
  const user = token && await env.DB.prepare(`
    SELECT users.id, users.login, users.name, users.color, users.photo FROM sessions JOIN users ON users.id = sessions.user
    WHERE sessions.id = ? AND sessions.until > ?
  `).bind(await seal(env, 'session', token), new Date().toISOString()).first();
  if (!user) throw new Fail(401, 'login', '로그인해 주세요');
  return user;
}

export async function signup(request, env) {
  await limit(env, `signup ${ipOf(request)}`);
  const body = await readBody(request);
  const login = checkLogin(body.login);
  const key = checkKey(body.key);
  const name = checkName(body.name);
  const color = checkColor(body.color);
  const id = newId();
  const recovery = newCode(12);
  const { meta } = await env.DB.prepare(`
    INSERT INTO users (id, login, pass, recover, name, color, made) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (login) DO NOTHING
  `).bind(id, login, await seal(env, 'pass', id, key), await seal(env, 'recover', id, recovery), name, color, new Date().toISOString()).run();
  if (!meta.changes) throw new Fail(409, 'taken', '이미 있는 아이디예요');
  return json({ recovery }, 201, await startSession(env, id));
}

export async function login(request, env) {
  const body = await readBody(request);
  const name = checkLogin(body.login);
  await limit(env, `login ${ipOf(request)} ${name}`);
  await limit(env, `login ${name}`);
  const user = await env.DB.prepare('SELECT id, pass FROM users WHERE login = ?').bind(name).first();
  const pass = await seal(env, 'pass', user?.id ?? '', checkKey(body.key));
  if (!user || !same(pass, user.pass)) throw new Fail(401, 'login', '아이디나 비밀번호가 달라요');
  return json({ ok: true }, 200, await startSession(env, user.id));
}

// 복구 코드로 비밀번호를 바꾸면 다른 기기는 모두 로그아웃되고 시계 연결도 끊깁니다.
export async function recover(request, env) {
  const body = await readBody(request);
  const name = checkLogin(body.login);
  await limit(env, `recover ${name}`);
  const user = await env.DB.prepare('SELECT id, recover FROM users WHERE login = ?').bind(name).first();
  const given = await seal(env, 'recover', user?.id ?? '', cleanCode(body.code));
  if (!user || !same(given, user.recover)) throw new Fail(401, 'login', '아이디나 복구 코드가 달라요');
  const recovery = newCode(12);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass = ?, recover = ? WHERE id = ?')
      .bind(await seal(env, 'pass', user.id, checkKey(body.key)), await seal(env, 'recover', user.id, recovery), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(user.id),
    env.DB.prepare("DELETE FROM notes WHERE user = ? AND id LIKE 'watch%:%'").bind(user.id),
  ]);
  return json({ recovery }, 200, await startSession(env, user.id));
}

export async function logout(request, env) {
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await seal(env, 'session', tokenOf(request))).run();
  return empty({ 'set-cookie': `sid=; Max-Age=0; ${ATTRS}` });
}
