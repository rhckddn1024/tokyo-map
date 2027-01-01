// 웹 알림(Web Push). 열쇠는 SESSION_KEY에서 만들어 쓰므로 비밀 값을 새로 넣지 않습니다.
// 내용 없이 신호만 보내고, 알림에 쓸 말은 서비스 워커가 /api/ring에서 읽습니다.
import { empty, invalid, json, readBody } from './http.js';

const text = value => new TextEncoder().encode(value);
const url64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// 브라우저 회사의 알림 서버로만 보냅니다.
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;

let made = null;
async function keys(env) {
  if (made) return made;
  const base = await crypto.subtle.importKey('raw', text(env.SESSION_KEY), 'HKDF', false, ['deriveBits']);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: text('tokyo-map'), info: text('web-push-v1') }, base, 256));
  // 32바이트 비밀 수를 P-256 개인 열쇠(PKCS#8) 틀에 넣습니다. 공개 열쇠는 가져올 때 계산됩니다.
  const head = [0x30, 0x41, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x27, 0x30, 0x25, 0x02, 0x01, 0x01, 0x04, 0x20];
  const sign = await crypto.subtle.importKey('pkcs8', new Uint8Array([...head, ...secret]), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const { x, y } = await crypto.subtle.exportKey('jwk', sign);
  const raw = part => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  made = { sign, open: url64(new Uint8Array([4, ...raw(x), ...raw(y)])) };
  return made;
}

export const pushKey = async (request, env) => json({ key: (await keys(env)).open });

const rowId = user => `push:${user}`;
const read = async (env, user) => JSON.parse((await env.DB.prepare('SELECT body FROM notes WHERE id = ?').bind(rowId(user)).first())?.body ?? '[]');
const write = (env, user, list) => env.DB.prepare(`
  INSERT INTO notes (id, user, body, photos, places, at) VALUES (?1, ?2, ?3, '[]', '[]', ?4) ON CONFLICT (id) DO UPDATE SET body = excluded.body, at = excluded.at
`).bind(rowId(user), user, JSON.stringify(list), new Date().toISOString()).run();

export function checkEndpoint(value) {
  const url = typeof value === 'string' && value.length < 1000 && URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:' || url.port || !HOSTS.test(url.hostname)) throw invalid('이 브라우저에서는 알림을 켤 수 없어요');
  return url.href;
}

export async function savePush(request, env, user) {
  const endpoint = checkEndpoint((await readBody(request)).endpoint);
  const list = (await read(env, user.id)).filter(one => one !== endpoint);
  await write(env, user.id, [...list, endpoint].slice(-5));
  return empty();
}

// 로그아웃하거나 알림을 끈 기기를 뺍니다.
export async function dropPush(request, env, user) {
  const { endpoint } = await readBody(request);
  await write(env, user.id, (await read(env, user.id)).filter(one => one !== endpoint));
  return empty();
}

export async function sendPush(env, user) {
  const list = await read(env, user);
  if (!list.length) return 0;
  const { sign, open } = await keys(env);
  const results = await Promise.all(list.map(async endpoint => {
    const body = `${url64(text('{"typ":"JWT","alg":"ES256"}'))}.${url64(text(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'https://tokyo-map.rhckddn1024.workers.dev' })))}`;
    const mark = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sign, text(body));
    try {
      const { status } = await fetch(endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { ttl: '300', urgency: 'high', 'content-length': '0', authorization: `vapid t=${body}.${url64(mark)}, k=${open}` } });
      return { endpoint, ok: status < 300, gone: status === 404 || status === 410 };
    } catch { return { endpoint, ok: false, gone: false }; }
  }));
  if (results.some(one => one.gone)) await write(env, user, results.filter(one => !one.gone).map(one => one.endpoint));
  return results.filter(one => one.ok).length;
}
