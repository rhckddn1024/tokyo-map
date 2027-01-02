# 앱 구조

사람과 AI 모두 이 문서에 맞춰 작업합니다. 이름, 표, API, 파일 위치를 바꾸면 같은 PR에서 이 문서도 고칩니다.

## 요약

| 항목 | 결정 |
| --- | --- |
| 서버 | Cloudflare Workers 하나. 화면 파일과 `/api/*`를 같은 주소에서 제공합니다 |
| DB | Cloudflare D1 (SQLite) |
| 화면 | 빌드 도구와 프레임워크 없이 HTML, CSS, JS |
| 계정 | 아이디와 비밀번호로 가입. 그룹은 초대 코드로 들어갑니다 |
| 공개 범위 | 찜, 일정, 그룹 글은 같은 그룹 사람만, 내 메모는 나만, 갔던 곳은 본인이 공개한 그룹만 봅니다 |
| 캘린더 | 그룹마다 하나이고 구성원이 같이 고칩니다. 2027-01-07 ~ 2027-02-06 |

## 폴더

```
app/
  index.html          지도, 장소 목록과 상세, 탭, 색과 아이콘
  main.js             아래 화면들을 시작합니다
  ui.js               단추, 입력칸, 아래에서 올라오는 판, 날짜 표기처럼 같이 쓰는 부품
  api.js              서버 요청. fetch('/api/…')는 이 파일에만 씁니다
  me.js               로그인, 내 그룹, 찜 맞추기
  booking.js          예약 페이지, 전화번호, 피클에 보낼 글(data/booking.py, data/phones.json)
  voice/              일본어 소리. w는 여성, m은 남성이고 번호는 voice.json에 있음(data/voice.py)
  yen.js              홈과 엔화 계산 창의 엔화 추이
  home.js  scene.js   홈. 오늘 일정, 날씨와 날씨 그림, 자주 쓰는 도구
  hot.js              행사 기간을 읽고 그날 갈 만한 곳을 고릅니다
  wanted.js           지도에 없는 곳 조사 요청. 결과는 asked.json에 적습니다
  plan.js             캘린더와 하루 일정, 홈에 보이는 일정
  saved.js            지도와 사진을 미리 받아 두기
  add.js  links.js    다른 앱에서 공유받기, 구글 지도 저장 목록 가져오기
  trip.js             여행 코스 만들기와 보기. courses.json은 유튜버 영상에 나온 코스
  tubes.json          유튜버 영상에 나온 가게와 건물(data/tubes.py). places는 places.json과 합쳐 쓰고, 번호는 p900001부터
  watch.js            어메이즈핏 시계 연결, 시계로 보내기. 시계와 주고받는 형식은 docs/watch.md
  course.js           동네를 고르면 하루 코스를 짜는 계산
  memo.js             내 메모, 그룹 글과 댓글
  attach.js           사진 줄이기, 메모와 글에 붙이는 사진, 장소, 후기, 게시물
  weather.js          도쿄 날씨 예보. Open-Meteo에서 받고 보내는 정보는 없습니다
  walk.js  walk/      걸어가는 길찾기와 길 자료 (data/walk.py로 만듭니다)
  rail.js  rail.json  전철 길찾기와 노선 자료 (data/rail.py로 만듭니다)
  live.js             가족 위치와 알람
  hours.js            영업시간 문구를 읽어 여는지 계산. 읽지 못하면 null을 줍니다
  group.js            구성원, 갔던 곳, 서로의 찜, 그룹 설정, 내 설정
  track.js  stay.js   위치 기록, 머문 곳을 가려내는 계산
  app.css  plan.css   공통 모양, 캘린더 모양
  sw.js               오프라인 저장
server/               index(주소), auth(계정), groups, events, notes, photos, visits, live(가족 위치, 알람, 지나온 길), watch(시계), spots.txt(시계에 보낼 장소 이름과 좌표. data/spots.py로 만듭니다), push(웹 알림), http(응답 형식)
migrations/           DB 표를 바꾸는 SQL. 번호 순서로 실행됩니다
test/                 서버, 머문 곳 계산, 영업시간 테스트 (npm test)
```

`app/`에 있는 파일은 모두 인터넷에 공개됩니다. 비밀 값, 서버 코드, 원본 자료를 넣지 않습니다.

## DB

표는 `migrations/`에 있는 SQL이 기준입니다. `users`, `sessions`, `groups`, `members`, `events`, `favs`, `notes`, `posts`, `comments`, `likes`, `visits`, `photos`를 씁니다. `events_v1`은 가족 5명을 고정했을 때의 표이고 더 쓰지 않습니다.

- 일정을 바꿀 때는 `DB.batch()`로 묶고 첫 문장에서 `groups.rev`를 올립니다. 수정은 `WHERE id = ? AND rev = ?`로 하고, 바뀐 행이 없으면 409를 돌려줍니다.
- 그룹 자료를 읽거나 쓰기 전에 항상 `requireMember`로 구성원인지 확인합니다.
- 다른 사람의 갔던 곳은 `members.share = 1`이고 `visits.hide = 0`인 것만 내보냅니다. 화면에서 거르지 않고 SQL에서 거릅니다.
- 일정의 `owner`는 처음 추가한 사람이고 바뀌지 않습니다. `by`는 마지막으로 고친 사람입니다. 장소는 지도에 있으면 `place`, 지도에서 고른 위치면 `lat`, `lng`에 넣습니다.
- 사진은 앱에서 긴 쪽 1400px JPEG(프로필은 320px 정사각형)로 줄여 `photos`에 넣습니다. 쓰는 곳이 없는 사진은 한 시간 뒤부터 다음 저장 때 지웁니다. 한 사람이 300장까지 올릴 수 있습니다.
- 값은 항상 `bind()`로 넣습니다. main에 들어간 migration은 고치지 않고 새 번호로 추가합니다.
- 장소 `id`는 `data/places-source.json`의 `pid`에서 나옵니다. 지운 번호는 다시 쓰지 않습니다.

## API

요청과 응답은 JSON이고 모든 응답에 `cache-control: no-store`를 붙입니다. 가입, 로그인, 비밀번호 찾기를 뺀 요청은 로그인하지 않으면 401입니다. 주소 목록은 `server/index.js`의 `ROUTES`에 있습니다.

| 요청 | 하는 일 |
| --- | --- |
| `POST signup`, `login`, `recover`, `logout` | 계정 |
| `GET·PATCH·DELETE me` | 내 정보와 그룹, 이름과 색 바꾸기, 탈퇴 |
| `PATCH favs` `{add, remove}` | 찜 |
| `POST groups`, `POST join`, `PATCH groups/:id` | 그룹 만들기, 초대 코드로 들어가기, 이름과 코드 바꾸기 |
| `PATCH groups/:id/share` | 내가 갔던 곳을 이 그룹에 공개할지 정하기 |
| `DELETE groups/:id/members/:user` | 나가기, 내보내기 |
| `GET groups/:id/favs`, `GET groups/:id/visits?date=` | 구성원의 찜, 그날 갔던 곳 |
| `GET groups/:id/plan?rev=`, `POST·PATCH groups/:id/events` | 일정. 삭제와 되돌리기는 `gone`을 보냅니다 |
| `GET·PUT·DELETE groups/:id/posts`, `PUT …/like`, `POST·DELETE …/comments` | 그룹 글. 글은 쓴 사람만 고치고 지웁니다. `news`에는 일정을 추가하고(`add`) 바꾸고(`edit`) 지운(`gone`) 소식이 들어 있습니다. 일정을 만들 때 같은 `id`로 빈 글을 남겨 추가한 시각을 기록하고, 이 글은 `posts`에서 뺍니다 |
| `PUT groups/:id/posts/:post/check` | 그룹 글의 체크리스트 한 줄을 체크합니다. 줄 앞의 `☐`, `☑`로 저장하고 그룹 사람 누구나 누를 수 있습니다 |
| `PUT groups/:id/posts/:post/vote` | 투표 항목을 고르거나 뺍니다. 투표는 글의 `places`에 `{kind: 'vote', id, title, options: [{text, users}]}`로 들어가고, `users`는 이 요청으로만 바뀝니다 |
| `GET groups/:id/wanted`, `GET wanted` | 조사 요청 목록. 요청 한 건은 글 하나이고 `places`에 `{kind: 'wanted', name, hint}`만 들어갑니다. `GET wanted`는 로그인 없이 읽고, 누가 요청했는지는 내보내지 않습니다 |
| `PUT groups/:id/events/:id/photos` | 일정에 붙인 내 사진을 `{photos: [id]}`(6장까지)로 바꿉니다. 그룹 사람 누구나 붙입니다. `posts`에 `{kind: 'shot', event}`로 두고 글 목록에는 섞지 않으며, `GET plan`이 `shots: {일정 id: [{id, user}]}`로 돌려줍니다. 앱은 이 사진을 기기의 `stay-shots` 캐시에 받아 두어 인터넷 없이도 엽니다 |
| `GET groups/:id/courses` | 여행 코스 목록. 코스 하나는 글 하나이고 `places`에 `{kind: 'course', title, about, start, stops}`만 들어갑니다. `stops`는 `{id}` 또는 `{name, lat, lng}`에 머무는 시간 `min`, 메모 `note`, 정해진 시각 `at`을 더한 것입니다. 만들기, 고치기, 삭제는 글과 같은 요청을 씁니다 |
| `GET·PUT·DELETE notes` | 내 메모. 글과 메모에는 `photos`(6장까지)와 `places`(10개까지)를 붙입니다. `places`에는 장소뿐 아니라 후기, 게시물, 영상, 메뉴도 들어갑니다(`{kind, title, text, from, url?, place?}`, `kind`는 `review`, `insta`, `video`, `menu`) |
| `PUT·GET photos/:id` | 사진 올리기와 보기. 내 사진, 같은 그룹 사람의 프로필, 내 그룹 글의 사진만 보입니다 |
| `GET·PUT·PATCH·DELETE visits` | 내가 갔던 곳 |
| `GET·PUT live` `{groups}`, `GET groups/:id/live` | 내 위치를 보여 줄 그룹, 그 그룹 사람들의 지금 위치 |
| `PUT live/ring` `{mode}` | 내가 알람을 받는 방법. `sound` 소리, `shake` 진동만, `off` 받지 않기. `GET live`와 `ring`에 `mode`로 들어 있고, 꺼 두면 `GET groups/:id/live`에 `mute`가 `true`로 나옵니다 |
| `PUT here` `{lat, lng, acc, battery, line}` | 휴대폰이 보내는 지금 위치와 지나온 길. 답에 나에게 온 알람(`ring`)이 들어 있습니다 |
| `GET groups/:id/trail/:user?date=` | 그날 지나온 길 `[초, 위도, 경도]` |
| `POST groups/:id/ring/:user`, `GET ring`, `POST ring/heard` | 알람 보내기, 나에게 온 알람, 확인 |
| `GET link?url=` | 구글 지도 짧은 주소가 가리키는 긴 주소. 구글 주소만 따라갑니다 |
| `POST watch/code` `{home}`, `GET·DELETE watch/link`, `PUT watch/goal`, `PUT watch/home` | 시계 연결 코드 받기, 연결 확인과 끊기, 시계로 목적지 보내기, 숙소 위치 |
| `POST watch/link` `{code}`, `GET watch` | 시계가 쓰는 주소. 로그인 쿠키를 보지 않습니다 |
| `GET·PUT·DELETE push` | 웹 알림 열쇠, 이 기기에서 알림 받기와 끄기 |

실패하면 `{error, message}`로 답하고, `message`는 화면에 그대로 보여 주는 해요체 문장입니다.

## 계정과 비밀 값

- 비밀번호는 기기에서 PBKDF2로 60만 번 돌린 값만 서버로 보내고, 서버는 `SESSION_KEY`로 한 번 더 계산해 저장합니다.
- 가입하면 복구 코드를 한 번 보여 줍니다. 이메일을 받지 않으므로 비밀번호를 잊었을 때는 이 코드로만 바꿀 수 있습니다.
- 비밀 값은 `SESSION_KEY` 하나입니다. `wrangler secret`으로만 넣고, 로컬에서는 `.dev.vars`에 시험용 값을 씁니다.
- 지도는 로그인 없이 열립니다.

## 갔던 곳

- 반경 120m 안에 20분 넘게 있으면 한 번 간 것으로 기록합니다. 기준은 `app/stay.js`에만 적습니다.
- 자동 기록과 그룹 공개는 둘 다 꺼진 채로 시작하고, 본인만 켤 수 있습니다.
- 웹에서는 앱을 켜 둔 동안만 위치를 받습니다. 아이폰은 이 방식만 됩니다.
- 안드로이드 설치 앱(`android/`)은 웹 주소를 그대로 띄우고, 화면이 꺼져도 기록합니다. `window.StayNative`(`isOn()`, `start(origin)`, `stop()`, `places(json)`, `share(text)`, `save(name, text)`)로 화면과 연결하고 결과는 `window.stayAnswer(ok)`로 받습니다. 가게에서 나오면 별점 알림을 보내고, 누르면 `#group/review/:visit`이 열립니다.
- 앱 1.2부터는 `version()`, `askLive()`, `live(on)`, `testRing()`, `speak(text)`, 1.5부터는 `hushRing()`도 있습니다. 앱은 알람이 울리면 `ring`, 꺼지면 `ring-stop`을 화면에 보냅니다. 다른 앱에서 공유한 글은 `#add=글` 주소로 화면에 넘깁니다.
- 앱은 `bash android/build.sh`로 만들고 `android/tokyo-map.apk`에 넣어 올립니다. 크기가 커서 Workers에는 올리지 않고, `/tokyo-map.apk` 주소는 `app/_redirects`가 GitHub의 이 파일로 보냅니다. 앱에는 지도 칸, 가게 목록, 사진, 소리가 들어 있고 `Pack.java`가 인터넷 대신 내줍니다. `app/sw.js`의 `TILES`나 `PHOTOS` 버전이 앱을 만들 때와 달라지면 앱은 그 종류를 인터넷에서 받습니다. 머문 곳 계산을 고치면 `app/stay.js`와 `android/src/tokyomap/Stay.java`를 같이 고칩니다.

- 기록을 켜 두면 25m 넘게 움직일 때마다 점을 하나씩 남겨 지나온 길로 저장합니다. 공개 범위는 갔던 곳과 같고, 나만 보기로 숨긴 곳에 있던 시간과 그 둘레 150m 안의 길은 서버에서 뺍니다.

## 가족 위치와 알람

- 지금 위치는 본인이 켠 그룹에만 보입니다. 꺼진 채로 시작하고, 켜져 있는 동안 본인 화면과 안드로이드 알림에 표시됩니다. 끄면 서버에서 마지막 위치를 바로 지웁니다.
- 표를 새로 만들지 않고 `notes`에 `live:사용자`, `ring:사용자`, `trail:사용자:날짜`, `push:사용자`라는 id로 둡니다. id에 `:`가 들어 있는 줄은 메모 목록과 메모 삭제에서 뺍니다.
- 알람은 위치를 켠 같은 그룹 사람에게만 보낼 수 있고 10분이 지나면 사라집니다. 안드로이드 앱은 30초마다 확인해서 알람 소리로 울리므로 무음이어도 들립니다. 벨소리로 작게 시작해 점점 커지고, 받는 사람이 알림, 앱 화면, 음량 버튼으로 끕니다. 소리, 진동만, 받지 않기도 받는 사람이 정합니다. 방해 금지에서 알람까지 막아 두면 들리지 않습니다.
- 아이폰과 브라우저는 웹 알림으로 받습니다. 알림에는 내용을 담지 않고 서비스 워커가 `GET ring`으로 읽습니다. 알림 열쇠는 `SESSION_KEY`에서 만들어 쓰므로 `SESSION_KEY`를 바꾸면 알림도 다시 켜야 합니다. 아이폰의 무음을 뚫고 소리를 내는 방법은 웹에 없습니다.

## 시계

- 시계 열쇠로는 `GET watch`만 읽습니다. 다른 주소는 로그인 쿠키만 확인하므로 시계 열쇠로 열리지 않습니다. 형식은 `docs/watch.md`에 있습니다.
- 표를 새로 만들지 않고 `notes`에 `watch:사용자`, `watchcode:값`, `watchkey:값`으로 둡니다. 코드와 열쇠는 계산한 값만 저장합니다.
- 숙소 위치는 기기에만 있습니다. 시계를 연결한 사람 것만 서버에 저장하고 연결을 끊으면 지웁니다.
- 시계 앱이 `app/walk/`와 `app/places.json`을 그대로 읽습니다. 두 자료의 형식을 바꾸려면 시계 앱도 같이 고쳐야 합니다.

## 주의 구역

`data/caution.py`가 `app/caution.json`을 만듭니다. 경시청, 구청, 언론 자료에 이름이 나온 곳만 넣고 출처를 붙입니다. 소문이나 특정 국적 사람이 많다는 이유로 넣지 않습니다.

## 그룹 가입과 후기

- 그룹 목록은 로그인한 사람 누구나 봅니다. 이름, 만든 사람, 인원만 줍니다. `groups.door`가 `ask`면 그룹 사람이 수락해야 들어오고 `open`이면 바로 들어옵니다.
- 후기는 한 사람이 한 장소에 하나이고, 본인과 같은 그룹 사람만 봅니다. 방문 기록과 연결하면 다녀온 날짜(`been`)가 남습니다.
- API: `GET /api/groups`, `POST /api/groups/:id/asks`, `DELETE /api/groups/:id/asks/:user`, `POST /api/groups/:id/members/:user`, `GET /api/reviews`, `PUT`·`DELETE /api/reviews/:id`, `GET /api/visits?near=위도,경도,장소`

## 화면

| 주소 | 화면 |
| --- | --- |
| `#` 없음 | 지도 |
| `#plan`, `#plan/2027-01-10` | 캘린더, 하루 일정 |
| `#memo`, `#memo/note/:id`, `#memo/fix/:id`, `#memo/group`, `#memo/post/:id`, `#memo/write`, `#memo/edit/:id` | 내 메모, 그룹 글 |
| `#group`, `#group/me`, `#group/review/:visit` | 그룹, 내 설정, 방문 기록의 별점 남기기 |

탭과 화면을 보이고 숨기는 일은 `index.html`만 하고, 안쪽은 각 파일이 그립니다. 지도는 다른 파일이 실패해도 동작해야 합니다. 둘은 아래로만 연결합니다.

- `window.app`: `place(id)`, `openPlace(id)`, `all()`, `home()`, `favs()`, `setFavs(list)`, `openSpot({lat, lng, name})`, `spotName(lat, lng)`, `showDay({title, stops, back})`, `showPhoto(src)`, `pick()`. `pick()`은 지도에서 장소를 고르게 하고 `{id}`나 `{name, lat, lng}`, 취소하면 `null`을 돌려줍니다. 준비되면 `app-ready`를 보냅니다.
- `place-open` `{id, spot, slot, ours}`: `ours`에는 우리 후기를 그립니다. 장소 상세를 그린 뒤 보냅니다. 지도를 길게 눌러 고른 위치면 `id` 대신 `spot`이 옵니다. `slot`에 "일정에 추가" 단추를 넣습니다.
- `findClips(word)`는 후기, 게시물, 영상, 메뉴를 찾아 붙일 수 있는 모양으로 줍니다. 공유 단추를 누르면 `share-clip`을 보내고 `memo.js`가 창을 엽니다.
- 환율과 엔화 추이(`app/yen.js`)는 기기에서 `api.frankfurter.dev`의 1년 치 값을 받아 씁니다. 그날 값을 받을 때까지 한 시간에 한 번, 받은 뒤에는 여섯 시간에 한 번까지만 물어봅니다. 하루 넘게 받지 못하면 `open.er-api.com`에서 오늘 값만 받습니다. 보내는 정보는 없고, 값이 하나도 없으면 원화를 숨깁니다.
- `setOurs([[장소, [이름]]])`: 그룹 사람들의 찜을 지도 목록에 표시합니다. `group.js`가 보냅니다.
- `favs-change` `{add}` 또는 `{remove}`: 찜을 누르면 보냅니다.

사용자가 쓴 글은 `textContent`로만 넣습니다. 기기에 저장하는 값의 이름은 `stay-`로 시작합니다. `sw.js`는 `/api/`를 저장하지 않습니다. 인터넷이 없을 때 보여 줄 내 정보, 일정, 메모, 그룹 글은 `api.js`가 `stay-offline:`으로 이 기기에만 저장하고 로그아웃하면 지웁니다. 파일을 추가하면 `SHELL`에 넣고 `CACHE` 버전을 올립니다.

## 디자인

도쿄 역 안내판에서 가져왔습니다. 검정 글씨와 출구 표지판의 노란색이 기본이고, 사람마다 노선 색이 있습니다. 하루 일정과 갔던 곳은 노선도처럼 그립니다.

- 색은 `index.html`의 `:root` 변수만 씁니다. 노란색 `--key`는 배경으로만 쓰고 글자는 `--onkey`를 짝으로 씁니다. 선택한 것은 `--ink` 배경입니다.
- 글꼴은 Pretendard, 굵기는 400, 600, 700, 800입니다. 입력칸은 16px 이상으로 합니다.
- 누르는 곳은 44×44px 이상, 화면 좌우 여백은 20px입니다.
- 넓은 화면(860px 이상)에서는 왼쪽 400px 판에 보여 줍니다.
- 밝은 화면과 어두운 화면을 모두 확인합니다.


## 사진 번역

- `POST /api/translate`에 JPEG를 보내면 `server/translate.js`가 Cloudflare Workers AI(`env.AI`)로 읽고 `{ kind, summary, items, unclear }`를 줍니다. 로그인한 사람만 쓰고, 사진은 저장하지 않습니다.
- 무료 사용량은 계정마다 하루 10,000뉴런입니다. 넘으면 429 `quota`를 줍니다.
- 로컬에서는 `--local`로 켜서 AI에 연결하지 않습니다. 시험은 `test/translate.test.js`가 가짜 AI로 합니다.
- 번역하는 말투와 규칙은 `GUIDE`에 있습니다.

## 배포

| | 로컬 | 시험 | 실제 |
| --- | --- | --- | --- |
| Worker, D1 | `wrangler dev` | `tokyo-map-test` | `tokyo-map` |

- 실제 배포, 실제 DB 조회와 수정, 비밀 값 입력은 계정 주인이 합니다. 순서는 `wrangler d1 migrations apply tokyo-map --remote`, `wrangler deploy`입니다.
- `wrangler.jsonc`의 `database_id`는 처음 DB를 만든 계정의 것입니다. 다른 계정으로 배포하면 DB를 새로 만들고 번호를 바꿉니다.
- 일정이 망가지면 `wrangler d1 time-travel`로 최근 7일 안의 시점으로 되돌립니다.
