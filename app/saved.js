/* 지도와 사진 미리 받기: 지도 칸과 사진을 한 번씩 불러서 sw.js가 저장하게 합니다. */
const COLS = 14;
const ROWS = 10;
async function paths() {
  const list = [];
  for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) list.push(`way/${i}-${j}.json`, `bld/${i}-${j}.json`, `walk/${i}-${j}.json`);
  const photos = new Set();
  for (const name of ['places', 'brands', 'foods', 'insta', 'menu-photos']) {
    const text = await (await fetch(`${name}.json`)).text();
    for (const [path] of text.matchAll(/img\/[\w/.-]+\.\w+/g)) photos.add(path);
  }
  return [...list, ...photos];
}
// 설치 앱에 지금 쓰는 지도와 사진 버전을 알려 줍니다. 앱이 품은 파일이 옛것이면 앱은 인터넷에서 받습니다.
if (window.StayNative?.pack) {
  navigator.serviceWorker?.ready.then(({ active }) => {
    const line = new MessageChannel();
    line.port1.onmessage = ({ data }) => window.StayNative.pack(...data);
    active.postMessage('versions', [line.port2]);
  });
}

export const canSave = () => Boolean(globalThis.caches && navigator.serviceWorker?.controller);

export async function missing() {
  const list = await paths();
  const have = new Set();
  for (const name of await caches.keys()) if (/^tokyo-(tiles|img)-/.test(name)) for (const request of await (await caches.open(name)).keys()) have.add(request.url);
  return list.filter(path => !have.has(new URL(path, document.baseURI).href) && !window.StayNative?.has?.(path));
}

// 여섯 개씩 받습니다. 중간에 끊겨도 받은 것은 남아서 다음에 이어집니다.
export async function saveAll(onStep) {
  const list = await missing();
  let done = 0;
  let failed = 0;
  const work = async () => {
    while (list.length) {
      try { const response = await fetch(list.shift()); if (!response.ok) failed++; await response.arrayBuffer(); } catch { failed++; }
      onStep(++done);
      if (failed > 20) return;
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  return failed + list.length;
}
