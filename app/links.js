/* 다른 앱에서 공유한 글과 구글 지도 저장 목록을 읽는 계산. 화면은 add.js가 그립니다. */
const near35 = (lat, lng) => lat > 20 && lat < 46 && lng > 122 && lng < 154;

// 구글 지도 긴 주소에서 이름과 위치를 꺼냅니다.
export function readMaps(text) {
  let url = URL.canParse(text) ? new URL(text) : null;
  if (!url) return null;
  if (url.hostname.startsWith('consent.') && URL.canParse(url.searchParams.get('continue') ?? '')) url = new URL(url.searchParams.get('continue'));
  if (!/(^|\.)google\.[a-z.]+$/.test(url.hostname)) return null;
  const path = decodeURIComponent(url.pathname.replace(/%(?![0-9a-f]{2})/gi, '%25'));
  const whole = path + url.search;
  const exact = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(whole);
  const view = /@(-?[\d.]+),(-?[\d.]+)/.exec(path);
  const ask = url.searchParams.get('q') ?? url.searchParams.get('query') ?? '';
  const plain = /^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/.exec(ask) ?? /\/maps\/(?:search|place)\/(-?\d+\.\d+),\+?(-?\d+\.\d+)/.exec(path);
  const at = (exact ?? plain ?? view)?.slice(1, 3).map(Number);
  let name = (/\/maps\/(?:place|search)\/([^/@]+)/.exec(path)?.[1] ?? (plain ? '' : ask)).replace(/\+/g, ' ').trim();
  if (/^[-\d., °'"NSEW]+$/.test(name)) name = '';
  return { name, at: at && near35(...at) ? at : null, sure: Boolean(exact ?? plain) };
}

// 유튜브와 인스타그램 주소는 모양이 여러 가지라 게시물 번호로 견줍니다.
export function postId(text) {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url) return null;
  const host = url.hostname.replace(/^(www|m)\./, '');
  const id = host === 'youtu.be' ? url.pathname.slice(1).split('/')[0]
    : host === 'youtube.com' ? url.searchParams.get('v') ?? /^\/(?:shorts|live|embed)\/([\w-]+)/.exec(url.pathname)?.[1]
      : null;
  if (id) return { kind: 'video', id, url: `https://youtu.be/${id}` };
  const post = host === 'instagram.com' && /^\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/.exec(url.pathname)?.[1];
  return post ? { kind: 'insta', id: post, url: `https://www.instagram.com/p/${post}/` } : null;
}

// 공유한 글: 주소 하나와 나머지 글의 첫 줄
export function readShare(text) {
  const link = /https?:\/\/[^\s<>"']+/.exec(text)?.[0].replace(/[).,]+$/, '') ?? '';
  const title = text.replace(/https?:\/\/[^\s<>"']+/g, '\n').split('\n').map(line => line.trim()).find(Boolean) ?? '';
  return { link, title: title.slice(0, 80) };
}

const squeeze = text => text.normalize('NFKC').toLowerCase().replace(/[\s　・･\-‐－()（）【】[\]「」'’&.,、。!！/／|~〜]/g, '');
// 이름이 얼마나 비슷한지. 1이면 같은 이름입니다.
export function alike(a, b) {
  const [x, y] = [squeeze(a), squeeze(b)];
  if (x.length < 2 || y.length < 2) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.6 + 0.4 * Math.min(x.length, y.length) / Math.max(x.length, y.length);
  const pairs = word => new Set([...word].slice(1).map((char, i) => word[i] + char));
  const [p, q] = [pairs(x), pairs(y)];
  return (2 * [...p].filter(pair => q.has(pair)).length) / (p.size + q.size);
}
const meters = (a, b) => { const rad = Math.PI / 180; return Math.hypot((b[1] - a[1]) * rad * Math.cos(a[0] * rad), (b[0] - a[0]) * rad) * 6371000; };
// places: [{k, j, g}]. 위치를 알면 가까운 곳 중에서, 모르면 이름이 거의 같은 곳에서 찾습니다.
export function findPlace(places, { name, at, sure }) {
  let best = null;
  for (const place of places) {
    const like = name ? Math.max(alike(name, place.k), alike(name, place.j ?? '')) : 0;
    const far = at ? meters(at, place.g) : null;
    if (far !== null && far > (sure ? 150 : 800)) continue;
    const point = far === null ? (like >= 0.85 ? like : 0) : like >= 0.5 ? 1 + like - far / 1000 : !name && far < 25 ? 0.5 - far / 100 : 0;
    if (point > (best?.point ?? 0)) best = { place, point };
  }
  return best?.place ?? null;
}

/* 구글 테이크아웃의 저장 목록: CSV, GeoJSON, KML, 그리고 그것들을 묶은 ZIP */
function rowsOf(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) { if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (char === '"') quoted = false; else cell += char; }
    else if (char === '"') quoted = true;
    else if (char === ',' || char === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; if (char === '\n') rows.push([]); }
    else cell += char;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter(row => row.some(Boolean));
}
export function readList(name, text) {
  if (/\.csv$/i.test(name)) {
    const rows = rowsOf(text.replace(/^\uFEFF/, ''));
    const head = rows.findIndex(row => row.some(cell => /^url$/i.test(cell.trim())));
    if (head < 0) return [];
    const url = rows[head].findIndex(cell => /^url$/i.test(cell.trim()));
    return rows.slice(head + 1).map(row => ({ ...(readMaps(row[url] ?? '') ?? { at: null }), name: (row[0] || readMaps(row[url] ?? '')?.name || '').trim() })).filter(item => item.name);
  }
  if (/\.(geo)?json$/i.test(name)) {
    let data;
    try { data = JSON.parse(text); } catch { return []; }
    return (Array.isArray(data?.features) ? data.features : []).map(({ geometry, properties = {} }) => {
      const [lng, lat] = geometry?.coordinates ?? [];
      const link = readMaps(properties.google_maps_url ?? properties['Google Maps URL'] ?? '');
      const title = properties.location?.name ?? properties.Location?.['Business Name'] ?? properties.Title ?? properties.name ?? link?.name ?? '';
      return { name: String(title).trim(), at: near35(lat, lng) ? [lat, lng] : link?.at ?? null, sure: true };
    }).filter(item => item.name);
  }
  if (/\.kml$/i.test(name)) {
    const clean = value => value.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
    return [...text.matchAll(/<Placemark[\s\S]*?<\/Placemark>/g)].map(([part]) => {
      const spot = /<coordinates>\s*(-?[\d.]+),(-?[\d.]+)/.exec(part);
      return { name: clean(/<name>([\s\S]*?)<\/name>/.exec(part)?.[1] ?? ''), at: spot ? [Number(spot[2]), Number(spot[1])] : null, sure: true };
    }).filter(item => item.name);
  }
  return [];
}
export async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = view.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return [];
  const files = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && view.getUint32(at, true) === 0x02014b50; left--) {
    const [way, size, length, extra, note, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, length));
    at += 46 + length + extra + note;
    if (!/\.(csv|json|geojson|kml)$/i.test(name) || size > 2e7 || files.length > 60) continue;
    const body = new Uint8Array(buffer, start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true), size);
    const text = way === 0 ? new TextDecoder().decode(body) : await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    files.push({ name, text });
  }
  return files;
}
