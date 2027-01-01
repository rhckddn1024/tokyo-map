// 구글 지도 짧은 주소(maps.app.goo.gl)가 가리키는 긴 주소를 찾아 줍니다. 구글 주소만 따라가고, 페이지 내용은 읽지 않습니다.
import { limit } from './auth.js';
import { invalid, json } from './http.js';

const SHORT = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/;
const GOOGLE = /^((www|maps|consent)\.)?google\.(com|co\.kr|co\.jp)$/;

export async function openLink(request, env, user) {
  const text = new URL(request.url).searchParams.get('url') ?? '';
  let url = text.length < 500 && URL.canParse(text) ? new URL(text) : null;
  if (url?.protocol !== 'https:' || url.port || !SHORT.test(url.hostname)) throw invalid('구글 지도 주소만 열 수 있어요');
  await limit(env, `link ${user.id}`);
  for (let i = 0; i < 4 && SHORT.test(url.hostname); i++) {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    const next = response.headers.get('location');
    if (!next || !URL.canParse(next, url)) break;
    const to = new URL(next, url);
    if (to.protocol !== 'https:' || !(SHORT.test(to.hostname) || GOOGLE.test(to.hostname))) break;
    url = to;
  }
  if (!GOOGLE.test(url.hostname)) throw invalid('주소를 열지 못했어요. 가게 이름으로 찾아 주세요');
  return json({ url: url.href });
}
