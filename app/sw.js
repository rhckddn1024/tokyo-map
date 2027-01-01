// 앱 파일과 장소 데이터는 처음 열 때, 사진은 한 번 본 것부터 저장한다.
// 저장 방식을 바꾸면 버전 숫자를 올린다.
const CACHE='tokyo-map-v22';
const SHELL=['./','app.css','plan.css','main.js','ui.js','attach.js','api.js','me.js','plan.js','memo.js','group.js','review.js','track.js','stay.js','hours.js','weather.js','places.json','daily.json','foods.json','brands.json','insta.json','caution.json','base.json','manifest.webmanifest','icon-180.png','icon-192.png','vendor/leaflet/leaflet.js','vendor/leaflet/leaflet.css',...Array.from({length:36},(_,i)=>`bld/${i%6}-${Math.floor(i/6)}.json`)];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('tokyo-map-')&&x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  // 로그인과 그룹 자료는 네트워크로만 요청한다. 탐색 요청도 캐시하지 않는다.
  if(u.origin===location.origin&&(u.pathname==='/api'||u.pathname.startsWith('/api/')))return;
  const font=u.hostname==='cdn.jsdelivr.net';
  if(r.method!=='GET'||(u.origin!==location.origin&&!font))return;
  const key=r.mode==='navigate'&&['./','index.html'].some(path=>new URL(path,self.registration.scope).pathname===u.pathname)?'./':r;
  const save=res=>{if(res.ok||res.type==='opaque'){const x=res.clone();return caches.open(CACHE).then(c=>c.put(key,x)).then(()=>res)}return res};
  // 사진과 글꼴은 저장된 것부터, 나머지는 새 버전부터 쓴다.
  if(font||u.pathname.includes('/img/'))e.respondWith(caches.match(key).then(m=>m||fetch(r).then(save)));
  else e.respondWith(fetch(r).then(save).catch(()=>caches.match(key).then(m=>m||Response.error())));
});
