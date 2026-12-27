import { Fail, empty, json, readBody } from './http.js';

const PEOPLE = ['dad', 'mom', 'first', 'second', 'third'];
const MAX_AGE = 90 * 24 * 60 * 60;
const ATTRS = 'Path=/; HttpOnly; Secure; SameSite=Lax';

const bytes = text => new TextEncoder().encode(text);

function need(env, name) {
  if (!env[name]) throw new Error(`${name} 값이 없습니다`);
  return env[name];
}

const hmacKey = secret =>
  crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

const toHex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = hex => Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));

export async function makeSession(who, secret, now = Date.now()) {
  const payload = `${who}.${Math.floor(now / 1000) + MAX_AGE}`;
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), bytes(payload));
  return `${payload}.${toHex(signature)}`;
}

export async function readSession(value, secret, now = Date.now()) {
  const match = /^([a-z]+)\.(\d+)\.([0-9a-f]{64})$/.exec(value ?? '');
  if (!match) return null;
  const [, who, expires, signature] = match;
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromHex(signature), bytes(`${who}.${expires}`));
  return valid && PEOPLE.includes(who) && Number(expires) * 1000 > now ? who : null;
}

// 걸린 시간으로 코드를 추측하지 못하도록 해시끼리 비교합니다.
async function sameCode(input, code) {
  const key = await hmacKey(code);
  const signature = await crypto.subtle.sign('HMAC', key, bytes(input));
  return crypto.subtle.verify('HMAC', key, signature, bytes(code));
}

export async function requireUser(request, env) {
  const secret = need(env, 'SESSION_KEY');
  const cookie = /(?:^|;\s*)sid=([^;]*)/.exec(request.headers.get('cookie') ?? '');
  const who = await readSession(cookie?.[1], secret);
  if (!who) throw new Fail(401, 'login', '로그인해 주세요');
  return who;
}

export async function login(request, env) {
  const code = need(env, 'FAMILY_CODE');
  const secret = need(env, 'SESSION_KEY');
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  const { success } = await env.LOGIN_LIMIT.limit({ key: ip });
  if (!success) throw new Fail(429, 'slow', '잠시 뒤에 다시 해 주세요');

  const body = await readBody(request);
  if (!PEOPLE.includes(body.who)) throw new Fail(400, 'invalid', '이름을 골라 주세요');
  if (typeof body.code !== 'string' || !(await sameCode(body.code, code))) {
    throw new Fail(401, 'login', '가족 코드가 달라요');
  }
  const session = await makeSession(body.who, secret);
  return json({ who: body.who }, 200, { 'set-cookie': `sid=${session}; Max-Age=${MAX_AGE}; ${ATTRS}` });
}

export const logout = () => empty({ 'set-cookie': `sid=; Max-Age=0; ${ATTRS}` });
