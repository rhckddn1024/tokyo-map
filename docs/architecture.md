# 앱 구조 (확정)

2026년 12월 27일에 확정했습니다. 사람과 AI 모두 이 문서에 맞춰 작업합니다. 여기 적힌 이름, 표, API, 파일 위치를 바꾸려면 **이 문서를 고치는 PR을 먼저** 올리고 사람이 승인한 뒤에 코드를 고칩니다.

지도와 서버는 만들었고, 캘린더 화면은 아직 없습니다. 누가 무엇을 맡는지는 맨 아래 "작업 나누기"에 있습니다.

## 한눈에 보기

| 항목 | 결정 |
| --- | --- |
| 서버 | Cloudflare Workers 하나. 화면 파일과 `/api/*`를 같은 주소에서 제공합니다 |
| DB | Cloudflare D1 (SQLite) |
| 배포 | wrangler 4. 실제용 `tokyo-map`, 시험용 `tokyo-map-test` |
| 화면 | 빌드 도구와 프레임워크 없이 HTML, CSS, JS |
| 계정 | 가족 5명 고정. 가족 코드 하나와 이름 고르기 |
| 캘린더 | 하나를 모두가 보고 고칩니다. 2027-01-07 ~ 2027-02-06 |

```mermaid
flowchart LR
  UI["app/ 화면 (PWA)"] -->|"/api/*, 로그인 쿠키"| W["server/ Worker"]
  W --> D[("D1")]
  UI <--> L["기기: 일정 사본, 찜"]
```

### 다른 후보를 쓰지 않는 이유

- **Netlify Blobs**: 동시 수정을 막는 장치가 없습니다. 두 명이 같이 저장하면 한쪽이 사라질 수 있습니다.
- **Netlify Database**: DB가 켜져 있는 1시간에 10크레딧이 들고, 무료 300크레딧을 다 쓰면 지도까지 사이트 전체가 멈춥니다.
- **Supabase**: 무료 요금제에 자동 백업이 없고, 1주일 동안 사용이 적으면 멈춥니다.
- **D1**: 무료로 최근 7일 중 원하는 시점으로 되돌릴 수 있습니다. 아래 표와 SQL로 로컬에서 시험했을 때 50건을 동시에 추가해도 모두 남았고, 5명이 같은 일정을 동시에 고치면 1명만 저장됐습니다.

## 폴더

```
app/                  화면. 빌드 없이 그대로 배포합니다
  index.html          지도, 장소 목록과 상세, 탭
  api.js              서버 요청. fetch('/api/…')는 이 파일에만 씁니다
  plan.js  plan.css   캘린더, 하루 일정, 편집, 로그인
  sw.js               오프라인 저장
server/
  index.js            주소 나누기, 오류 응답
  auth.js             로그인, 쿠키
  events.js           일정 읽기, 추가, 수정
  http.js             응답과 오류 형식
migrations/           DB 표를 바꾸는 SQL. 번호 순서로 실행됩니다
test/                 서버 테스트
wrangler.jsonc        서버, DB, 배포 설정
package.json          개발 도구는 wrangler 하나만 씁니다
```

`app/`에 있는 파일은 모두 인터넷에 공개됩니다. 비밀 값, 서버 코드, 원본 자료를 넣지 않습니다.

## DB

첫 파일은 `migrations/0001_plan.sql`이고 내용은 아래와 같습니다.

```sql
CREATE TABLE meta (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);
INSERT INTO meta (id, rev) VALUES (1, 0);

CREATE TABLE events (
  id    TEXT PRIMARY KEY,
  date  TEXT NOT NULL CHECK (date BETWEEN '2027-01-07' AND '2027-02-06'),
  start TEXT,
  min   INTEGER NOT NULL CHECK (min BETWEEN 5 AND 1440),
  title TEXT NOT NULL,
  place TEXT,
  memo  TEXT NOT NULL DEFAULT '',
  gone  INTEGER NOT NULL DEFAULT 0,
  rev   INTEGER NOT NULL,
  by    TEXT NOT NULL CHECK (by IN ('dad','mom','first','second','third')),
  at    TEXT NOT NULL
);
CREATE INDEX events_date ON events (date, start);
```

| 칸 | 뜻 |
| --- | --- |
| `id` | 앱이 `crypto.randomUUID()`로 만듭니다. 같은 요청을 두 번 보내도 일정이 두 개 생기지 않습니다 |
| `date`, `start` | 도쿄 현지 날짜 `YYYY-MM-DD`와 시각 `HH:MM`입니다. `start`가 `null`이면 시간 미정입니다 |
| `min` | 소요 시간(분)입니다. 끝나는 시각은 저장하지 않고 계산합니다 |
| `place` | `app/places.json`의 장소 `id`입니다. 지도에 없는 일정은 `null`입니다 |
| `gone` | 1이면 삭제된 일정입니다. 행을 지우지 않아 되돌릴 수 있습니다 |
| `rev` | 마지막으로 바뀐 순번입니다. `meta.rev`는 전체에서 가장 최근 순번입니다 |
| `by`, `at` | 마지막으로 고친 사람과 UTC 시각(ISO 8601)입니다 |

### DB 규칙

- 쓰기는 항상 `DB.batch()`로 묶고, 첫 문장에서 `UPDATE meta SET rev = rev + 1 WHERE id = 1`을 실행합니다.
- 수정은 `WHERE id = ? AND rev = ?`로 합니다. 바뀐 행이 0개면 다른 사람이 먼저 고친 것이므로 409를 돌려줍니다. **먼저 읽어서 비교한 뒤 따로 저장하지 않습니다.** 그 사이에 바뀐 내용이 사라집니다.
- 값은 항상 `bind()`로 넣습니다. SQL 문자열에 이어 붙이지 않습니다.
- main에 들어간 migration 파일은 고치지 않고 다음 번호로 새 파일을 만듭니다.
- 장소 `id`는 `data/places-source.json`의 `pid`에서 나옵니다. 새 장소에는 새 `pid`를 적고, 지운 번호는 다시 쓰지 않습니다.

## API

요청과 응답은 JSON이고 모든 응답에 `cache-control: no-store`를 붙입니다. 로그인을 뺀 모든 요청은 쿠키가 없으면 401입니다.

| 요청 | 보내는 것 | 성공하면 |
| --- | --- | --- |
| `POST /api/login` | `{code, who}` | 200 `{who}`와 쿠키 |
| `POST /api/logout` | 없음 | 204 |
| `GET /api/plan?rev=42` | 앱이 가진 `rev`(없으면 생략) | 바뀌었으면 200 `{who, rev, events}`, 그대로면 204 |
| `POST /api/events` | `{id, date, start, min, title, place, memo}` | 201 `{event}` |
| `PATCH /api/events/:id` | `{rev}`와 바꿀 칸만 | 200 `{event}` |

- 삭제는 `PATCH`에 `gone: true`, 되돌리기는 `gone: false`를 보냅니다. `DELETE`는 만들지 않습니다.
- `gone`은 JSON에서 `true`/`false`로 주고받고, `events`에는 삭제된 일정도 들어 있습니다. 화면에서 걸러 냅니다.
- `by`, `at`, 새 `rev`는 서버가 정합니다. 앱이 보내면 무시합니다.
- `title`은 앞뒤 공백을 뺀 1~80자, `memo`는 500자까지입니다. DB 오류가 나기 전에 서버가 먼저 검사합니다.

실패하면 `{error, message}`로 답합니다. `message`는 화면에 그대로 보여 줄 수 있는 짧은 해요체로 씁니다.

| 상태 | `error` | 뜻 |
| --- | --- | --- |
| 400 | `invalid` | 값이 잘못됐습니다 |
| 401 | `login` | 로그인이 필요하거나 코드가 틀렸습니다 |
| 404 | `missing` | 그런 일정이나 주소가 없습니다 |
| 409 | `conflict` | 다른 사람이 먼저 고쳤습니다. 최신 `event`를 함께 줍니다 |
| 429 | `slow` | 너무 자주 시도했습니다 |
| 500 | `server` | 서버 오류입니다. 자세한 내용은 로그에만 남깁니다 |

## 계정

| `who` | 화면 이름 |
| --- | --- |
| `dad` | 아빠 |
| `mom` | 엄마 |
| `first` | 첫째 |
| `second` | 둘째 |
| `third` | 셋째 |

- 기기마다 처음 한 번 가족 코드를 넣고 이름을 고릅니다. 5명의 권한은 같습니다.
- 가족 코드를 두는 이유는 주소만 아는 사람이 숙소를 비우는 시간을 보거나 일정을 지우지 못하게 하려는 것입니다. 가족끼리는 다른 이름을 고를 수 있으므로 `by`는 참고용 표시입니다.
- 쿠키 `sid`에는 `who`와 만료 시각을 넣고 HMAC-SHA256으로 서명합니다. `HttpOnly; Secure; SameSite=Lax; Path=/`, 90일입니다.
- 비밀 값은 `FAMILY_CODE`와 `SESSION_KEY` 두 개입니다. `wrangler secret`으로만 넣고, 로컬에서는 `.dev.vars`에 시험용 값을 씁니다. 이 파일은 `.gitignore`에 넣습니다.
- 로그인 시도는 Workers의 Rate Limiting으로 IP마다 60초에 5번으로 제한합니다. 이 제한은 정확한 값이 아니므로 가족 코드는 12자 이상으로 합니다.
- 지도는 로그인 없이 열리고, 캘린더와 "일정에 추가"에서만 로그인을 요구합니다.

## 배포

| | 로컬 | 시험 | 실제 |
| --- | --- | --- | --- |
| Worker | `wrangler dev` | `tokyo-map-test` | `tokyo-map` |
| D1 | 내 컴퓨터 안의 사본 | `tokyo-map-test` | `tokyo-map` |
| 누가 | 누구나 | 계정 주인 | 계정 주인 |

- `wrangler.jsonc`의 기본값이 실제용이고 `env.test`가 시험용입니다. D1 바인딩 이름은 둘 다 `DB`입니다.
- 정적 파일은 `assets.directory: "./app"`으로 제공하고, `run_worker_first: ["/api/*"]`로 API만 서버 코드를 거칩니다.
- 실제 배포는 PR을 main에 합친 뒤 계정 주인이 합니다. 순서는 `wrangler d1 migrations apply tokyo-map --remote`, `wrangler deploy`입니다.
- **AI는 실제 배포, 실제 DB 조회와 수정, 비밀 값 입력을 하지 않습니다.** 로컬에서 시험하고 main에 합치는 것까지만 합니다.
- 일정이 망가지면 계정 주인이 `wrangler d1 time-travel`로 최근 7일 안의 시점으로 되돌립니다.
- 지금의 Netlify 배포는 실제 Worker가 확인될 때까지 그대로 둡니다. 옮긴 뒤 `netlify.toml`을 지웁니다. 주소가 바뀌므로 가족은 홈 화면에 앱을 다시 추가해야 하고, 기기에 저장된 찜은 옮겨지지 않습니다.

무료 한도는 하루에 API 요청 10만 번, D1 읽기 500만 행, 쓰기 10만 행입니다(2026년 12월 27일 확인). 정적 파일 요청은 무료이고 제한이 없습니다. 5명이 하루 30분씩 캘린더를 켜 두면 확인 요청은 약 450번입니다.

## 프론트엔드 공통

### 코드

- 프레임워크, 번들러, 외부 라이브러리를 추가하지 않습니다. 지도에 쓰는 Leaflet만 예외입니다.
- 새 파일은 ES 모듈로 쓰고 `<script type="module">`로 불러옵니다.
- 사용자가 쓴 글(`title`, `memo`)은 `textContent`로만 넣습니다. `innerHTML`에 넣지 않습니다.
- 여러 화면이 같이 쓰는 새 값은 `localStorage`에 `stay-`로 시작하는 이름으로 저장합니다. 이미 `stay-home`, `stay-favs`가 있고, 일정 사본은 `stay-plan`입니다.

### 화면 주소

| 주소 | 화면 |
| --- | --- |
| `#` 없음 | 지도 |
| `#plan` | 캘린더 |
| `#plan/2027-01-10` | 그날 일정 |

뒤로 가기가 동작하도록 화면은 주소를 바꿔서 이동합니다. 편집은 주소 없이 `<dialog>`로 띄우고, 로그인은 `#plan` 안에 캘린더 대신 보여 줍니다.

### 지도와 캘린더의 연결

`index.html`의 지도 코드는 블록 안에 있어 밖에서 쓸 수 없습니다. 아래 약속으로만 연결합니다. 상대 코드가 아직 없어도 각자 이 약속대로 만듭니다.

```html
<!-- index.html이 제공합니다. 주소가 #plan으로 시작할 때만 hidden을 뗍니다. -->
<link rel="stylesheet" href="plan.css">
<section id="plan" aria-label="캘린더" hidden></section>
<script type="module" src="plan.js"></script>
```

`#plan` 안쪽은 `plan.js`만 그리고, 탭과 `#plan`을 보이고 숨기는 일은 `index.html`만 합니다. `plan.js`도 `hashchange`를 듣고 캘린더와 하루 일정 중 무엇을 그릴지 정합니다.

```js
// index.html이 제공합니다. places.json을 다 읽은 뒤에 만들고 'app-ready'를 보냅니다.
window.app = {
  place: id => 장소 또는 undefined,
  openPlace: id => 지도로 옮겨 그 장소의 상세를 엽니다,
};
document.dispatchEvent(new CustomEvent('app-ready'));

// 장소 상세를 그린 뒤 보냅니다. plan.js가 slot에 "일정에 추가" 단추를 넣습니다.
document.dispatchEvent(new CustomEvent('place-open', { detail: { id, slot } }));
```

`plan.js`는 불러온 시점에 `window.app`이 이미 있으면 바로 시작하고, 없으면 `app-ready`를 기다립니다. 지도는 `plan.js`가 실패해도 그대로 동작해야 합니다.

### 서버와 맞추기

- 캘린더를 열 때와 앱으로 돌아올 때 새로 받고, 캘린더가 보이는 동안 20초마다 `rev`로 확인합니다. 화면이 가려지면 멈춥니다.
- 저장은 서버가 성공이라고 답한 뒤에 화면에 반영합니다.
- 409를 받으면 쓰던 내용을 지우지 않고 "방금 엄마가 고쳤어요"처럼 알린 뒤 최신 내용과 함께 보여 줍니다.
- 인터넷이 끊기면 `stay-plan` 사본을 마지막으로 받은 시각과 함께 보여 주고 편집은 막습니다.
- 로그아웃하거나 401을 받으면 `stay-plan`을 지웁니다.
- `sw.js`는 `/api/`를 저장하지 않습니다. 새 파일은 `SHELL`에 넣고 `CACHE` 버전을 올립니다.

### 디자인

- 색은 `index.html`의 `:root` 변수만 씁니다. 색 코드를 새로 적지 않습니다. 강조 단추는 배경 `--key`와 글자 `--onkey`를 짝으로 씁니다. 밝은 화면과 어두운 화면을 모두 확인합니다.
- 글꼴은 IBM Plex Sans KR, 굵기는 400, 500, 700입니다.
- 글자 크기는 12, 13, 14, 15, 16, 17, 18, 20, 22px 중에서 고릅니다. 화면 제목 18, 장소명 22, 목록 이름 17, 본문 16, 단추 15, 보조 글 14입니다. 입력칸은 아이폰이 화면을 확대하지 않도록 16px 이상으로 합니다.
- 누르는 곳은 44×44px 이상, 모서리는 단추와 칸 10px, 아래에서 올라오는 판 16px, 화면 좌우 여백은 16px입니다.
- 이미 있는 `.btn`, `.btn.key`, `.sq`, `.opts`, `.ic`를 먼저 쓰고, 아이콘은 `index.html`의 `<symbol>`에 추가합니다.
- `plan.css`의 새 클래스는 `plan-`으로 시작해 지도 화면에 영향을 주지 않게 합니다.
- 아래 탭은 `--tab: 56px`에 `env(safe-area-inset-bottom)`을 더한 높이입니다. 지도의 목록 판, 단추, 저작권 표시는 탭 위로 올립니다. 860px 이상에서는 탭과 캘린더를 왼쪽 400px 판 안에 둡니다.
- 문구는 짧은 해요체로 씁니다. 날짜는 `1월 10일 (일)`, 시각은 `11:30`, 소요 시간은 `1시간 30분`으로 씁니다.
- 새 화면은 **피그마 시안을 사람이 확정한 뒤에** 코드로 만듭니다. 시안이 없는 화면의 코드를 먼저 쓰지 않습니다. 시안도 위의 색, 글자 크기, 간격으로 그립니다.

### 정해진 동작

- 캘린더는 일요일부터 시작하는 5주이고, 여행 기간 밖의 날짜는 누를 수 없습니다. 날짜마다 일정 개수를 표시합니다.
- 하루 일정은 시작 시각 순서이고 시간 미정은 맨 아래입니다. 시간이 겹치면 표시만 하고 막지 않습니다.
- 장소 상세의 "일정에 추가"에서 날짜, 시작 시각, 소요 시간을 고릅니다. 소요 시간은 `food` 60, `cafe` 45, `shop` 60, `see` 90, `bath` 120, `play` 120분으로 미리 채웁니다. 조사한 값이 아니라 입력을 줄이려는 기본값입니다.

## 작업 나누기

단계 순서가 아니라 **파일로 나눕니다.** 두 담당은 고치는 파일이 겹치지 않아 서로 기다리지 않고 동시에 작업합니다.

| 담당 | 지도 | 캘린더 |
| --- | --- | --- |
| 고치는 파일 | `app/index.html`, `app/sw.js`, `app/tours.json`, `data/` | `app/plan.js`, `app/plan.css`, `app/api.js`, `server/`, `migrations/`, `test/`, `wrangler.jsonc` |
| 첫 번째 | 아래 탭, `#plan` 자리, `window.app`, `app-ready` | 로그인, 캘린더, 하루 일정 보기 |
| 두 번째 | 장소 상세에 `place-open`과 `slot` | 일정 추가, 수정, 삭제, 되돌리기, 충돌 안내 |
| 세 번째 | `sw.js`에서 `/api/` 제외, 오프라인에서 앱 열기 | 장소에서 일정 추가, 오프라인에서 마지막 일정 보기 |
| 네 번째 | 무료 투어 자료 조사와 `app/tours.json` | 하루 일정에 그날 투어 보여 주기 |

투어는 읽기 전용 자료라 DB에 넣지 않습니다. `app/tours.json`은 `[{id, date, start, min, title, venue, url, note}]` 모양이고, 일정에 넣을 때는 같은 `POST /api/events`를 씁니다.

### 서로 기다리지 않는 방법

- 브랜치는 항상 최신 main에서 만듭니다. 상대의 합치지 않은 브랜치 위에서 작업하지 않습니다.
- 표의 한 칸을 PR 하나로 올립니다. PR이 확인을 기다리는 동안 다음 칸을 시작합니다. 앞 PR과 이어지는 코드면 자기 브랜치에서 이어서 만듭니다.
- 화면은 피그마 시안 확정, 코드, PR 순서로 만듭니다. 한 화면의 시안을 확인받는 동안 화면이 없는 작업이나 다음 화면의 시안을 진행합니다.
- 상대 부분이 main에 없으면 이 문서의 약속대로 있다고 보고 만듭니다. 캘린더 담당은 `index.html`에 위의 세 줄을 자기 컴퓨터에서만 붙여 확인하고 커밋하지 않습니다. 지도 담당은 `#plan`을 빈 화면으로 둡니다.
- 상대 파일을 고쳐야 하면 직접 고치지 않고 부탁합니다. 이 문서와 `AGENTS.md`, `package.json`처럼 같이 쓰는 파일은 작은 PR로 따로 올립니다.
- `sw.js`의 `SHELL`에는 main에 이미 있는 파일만 넣습니다. 없는 파일이 하나라도 있으면 오프라인 저장이 전부 실패합니다.
- 진행 상황은 이 문서에 적지 않고 PR 목록으로 봅니다.

### 만나는 지점

두 담당의 첫 번째 칸이 모두 합쳐지면 시험용 주소에 배포해 같이 확인합니다. 세 번째 칸까지 합쳐지면 실제용을 배포합니다.

## 사람이 할 일

1. Cloudflare 계정 주인이 배포하고 비밀 값을 넣습니다. D1 두 개와 시험용 서버는 만들었습니다.
2. 가족 코드를 정합니다. 채팅이나 저장소에 적지 않습니다.
3. 새 화면의 피그마 시안을 확정합니다. 로그인, 캘린더, 하루 일정, 편집, 충돌 안내는 2026년 12월 27일에 [피그마](https://www.figma.com/design/xRH4NoRugmJlcn9BEtzzSq?node-id=2005-2)에서 확정했습니다. 앞으로 시안은 이 파일에서만 고칩니다.
