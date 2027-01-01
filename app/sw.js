// 앱 파일과 장소 데이터는 처음 열 때, 사진은 한 번 본 것부터 저장한다.
// 저장 방식을 바꾸면 버전 숫자를 올린다.
const CACHE='tokyo-map-v62';
// 지도 칸(골목, 건물)과 전체 가게 목록은 크기가 커서 따로 둔다. tools/basemap.py나 shops.json을 바꿨을 때만 숫자를 올린다.
const TILES='tokyo-tiles-1';
// 사진은 앱을 업데이트해도 그대로 둔다. 같은 이름의 사진을 바꿨을 때만 숫자를 올린다.
const PHOTOS='tokyo-img-1';
const PATIENCE=3000;
let slowUntil=0;
// 숙소에서 가까운 칸은 처음에 받아 두고, 나머지는 지도에서 본 곳만 저장한다.
const NEAR=Array.from({length:8},(_,i)=>Array.from({length:7},(_,j)=>['way','bld'].map(k=>`${k}/${i}-${j+1}.json`))).flat(2);
const SHELL=['./','app.css','plan.css','main.js','ui.js','attach.js','api.js','me.js','plan.js','route.js','course.js','trip.js','add.js','links.js','courses.json','tubes.json','saved.js','memo.js','group.js','live.js','home.js','yen.js','scene.js','wanted.js','asked.json','menu-photos.json','photo.js','swipe.js','voice.json','voice/1.mp3','voice/2.mp3','voice/3.mp3','voice/4.mp3','voice/5.mp3','voice/6.mp3','voice/7.mp3','voice/8.mp3','voice/9.mp3','voice/10.mp3','voice/11.mp3','voice/12.mp3','voice/13.mp3','voice/14.mp3','voice/15.mp3','voice/16.mp3','voice/17.mp3','voice/18.mp3','voice/19.mp3','voice/20.mp3','voice/21.mp3','voice/22.mp3','voice/23.mp3','voice/24.mp3','voice/25.mp3','voice/26.mp3','voice/27.mp3','voice/28.mp3','voice/29.mp3','voice/30.mp3','walk.js','review.js','track.js','stay.js','pins.js','shops.js','hours.js','hot.js','rail.js','rail.json','far.json','weather.js','places.json','daily.json','foods.json','brands.json','marts.json','insta.json','caution.json','base.json','stations.json','manifest.webmanifest','icon-180.png','icon-192.png','vendor/leaflet/leaflet.js','vendor/leaflet/leaflet.css'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()).then(()=>caches.open(TILES)).then(c=>Promise.allSettled(NEAR.map(u=>c.match(u).then(m=>m||c.add(u)))))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('tokyo-')&&![CACHE,TILES,PHOTOS].includes(x)).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  // 로그인과 그룹 자료는 네트워크로만 요청한다. 탐색 요청도 캐시하지 않는다.
  if(u.origin===location.origin&&(u.pathname==='/api'||u.pathname.startsWith('/api/')))return;
  const font=u.hostname==='cdn.jsdelivr.net';
  if(r.method!=='GET'||(u.origin!==location.origin&&!font))return;
  const key=r.mode==='navigate'&&['./','index.html'].some(path=>new URL(path,self.registration.scope).pathname===u.pathname)?'./':r;
  const tile=/\/((way|bld|walk)\/\d+-\d+|shops)\.json$/.test(u.pathname);
  const photo=u.origin===location.origin&&u.pathname.includes('/img/');
  // 안드로이드 앱이 품고 있다가 내준 파일은 또 저장하지 않는다.
  const save=res=>{if(!res.headers.has('x-from-app')&&(res.ok||res.type==='opaque')){const x=res.clone();return caches.open(tile?TILES:photo?PHOTOS:CACHE).then(c=>c.put(key,x)).then(()=>res)}return res};
  // 사진, 글꼴, 지도 칸은 저장된 것부터, 나머지는 새 버전부터 쓴다. 인터넷이 느려 3초 안에 못 받으면 저장된 것을 먼저 보여 준다.
  if(tile||font||photo)e.respondWith(caches.match(key).then(m=>m||fetch(r).then(save)));
  else{
    // 한 번 느리면 30초 동안은 기다리지 않고 저장된 것부터 쓴다.
    let got=false;
    const fresh=fetch(r).then(x=>{got=true;return save(x)});
    const late=new Promise(ok=>setTimeout(ok,Date.now()<slowUntil?0:PATIENCE)).then(()=>{if(!got)slowUntil=Date.now()+30000;return caches.match(key)}).then(m=>m||fresh);
    const any=Promise.race([fresh,late]).catch(()=>caches.match(key).then(m=>m||Response.error()));
    e.respondWith(any);
    e.waitUntil(fresh.catch(()=>{}));
  }
});

// 가족이 보낸 알람. 내용은 알림에 담지 않고 여기서 서버에 물어본다.
self.addEventListener('push',e=>e.waitUntil((async()=>{
  const ring=await fetch('/api/ring').then(r=>r.ok?r.json():null).then(x=>x?.ring).catch(()=>null);
  const pages=await self.clients.matchAll({type:'window'});
  for(const page of pages)page.postMessage('ring');
  await self.registration.showNotification(ring?`${ring.name}님이 찾고 있어요`:'가족이 찾고 있어요',{body:'눌러서 확인해 주세요.',tag:'ring',renotify:true,requireInteraction:true,vibrate:[600,200,600,200,600,200,600],icon:'icon-192.png',data:'#group/live'});
})()));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(async list=>{if(!list[0])return self.clients.openWindow('./'+e.notification.data);const page=await list[0].focus();page.postMessage('ring')}))});
self.addEventListener('message',e=>{if(e.data==='versions')e.ports[0].postMessage([TILES,PHOTOS])});
