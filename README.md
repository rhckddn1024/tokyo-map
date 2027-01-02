# 도쿄 여행

도쿄 숙소 주변의 맛집과 놀거리를 모은 지도 앱입니다. 그룹을 만들어 찜, 일정, 메모, 갔던 곳을 같이 볼 수 있습니다. 빌드 도구 없이 돌아가고, 아이폰 홈 화면에 추가할 수 있습니다.

인스타그램 사진과 후기 요약이 들어 있으니 저장소와 배포 주소를 외부에 공개하지 마세요.

## 실행

```
python3 -m http.server 8000 -d app
```

브라우저에서 http://localhost:8000 을 엽니다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| app/index.html | 지도 화면 |
| app/*.js, app/*.css | 캘린더, 메모, 그룹 화면 |
| server, migrations | 서버와 DB |
| app/sw.js, app/manifest.webmanifest | PWA 설정 |
| app/places.json | 앱이 읽는 장소 데이터. 직접 고치지 않습니다 |
| app/base.json, app/way, app/bld | 지도 바탕(큰길과 철도, 골목, 건물). 서쪽은 시모키타자와, 동쪽은 스카이트리와 도요스, 북쪽은 이케부쿠로, 남쪽은 오다이바까지 들어 있습니다. `tools/osm.py`로 자료를 꺼낸 뒤 `tools/basemap.py`로 만듭니다 |
| app/shops.json, app/shops.js, app/pins.js | 검색할 때 같이 찾는 가게와 시설 26만 곳(OpenStreetMap, Overture Maps), 지도 표시 그리기. 자료는 `data/overture.py`와 `data/all.py`로 만듭니다 |
| app/far.json | 중심부 바깥과 멀리서 볼 때 쓰는 지도(큰길, 철도, 물). `tools/far.py`로 만듭니다 |
| app/rail.json, app/rail.js | 전철 노선과 정차역, 갈아타는 길 찾기. 자료는 `data/rail.py`로 만듭니다 |
| app/stations.json | 지도에 쓰는 역 이름. `data/stations.py`로 만듭니다 |
| app/daily.json | 편의점, 마트, 드럭스토어, 약국. `data/daily.py`로 만듭니다 |
| app/marts.json | 장 보기 좋은 큰 마트 설명. `data/marts.py`로 만들고, 이때 daily.json에 빠진 지점도 더합니다 |
| data/events.py | 기간이 정해진 행사. 고친 뒤 `python3 data/events.py`, `python3 data/build.py`를 실행합니다. 홈의 오늘 핫한 곳은 이 기간을 보고 날마다 바뀝니다 |
| app/brands.json | 편의점, 마트, 드럭스토어 체인별 소개, 후기, 영상, 사진. `data/brands.py`로 만듭니다 |
| app/foods.json | 편의점 추천 음식 |
| app/img | 장소 사진 |
| data/places-source.json | 장소 원본. 장소를 고칠 때는 이 파일을 고칩니다 |
| data/photos.json | 장소별 사진 목록 |
| docs/architecture.md | 서버, DB, 배포, 화면 공통 규칙 |
| data/booking.py, data/phones.json | 예약 페이지와 방법, 가게 전화번호 |
| data/voice.py, data/voice_lines.py | 일본어 문장과 여성·남성 소리를 만드는 스크립트 |
| data/spots.py | 시계에 보낼 장소 이름과 좌표(server/spots.txt)를 만드는 스크립트. daily.json이나 marts.json을 새로 만들면 실행합니다 |
| docs/watch.md | 시계 앱과 주고받는 주소와 형식 |
| data/build.py | 원본으로 app/places.json을 만드는 스크립트 |
| data/courses.py | 유튜버 영상 코스를 적고 app/courses.json을 만드는 스크립트 |
| data/tubes.py | courses.py 다음에 실행합니다. 영상에 나온 가게와 건물을 app/tubes.json으로 모아 지도의 유튜버 추천 탭에 넣는 스크립트 |
| data/tags.py | 이름과 소개에서 해시태그를 뽑는 규칙. 틀리면 원본에 `tg`를 직접 적습니다 |

장소를 고친 뒤에는 `python3 data/build.py`를 실행합니다.

## 디자인

피그마 원본: [숙소 주변 지도 앱 (복사)](https://www.figma.com/design/xRH4NoRugmJlcn9BEtzzSq)

- 2026년 12월의 화면입니다. 지금 화면은 코드가 기준이고, 디자인 규칙은 docs/architecture.md에 있습니다.
- 이전 파일(fXySfcf2WLyQcJ1Jab03UL)은 더 쓰지 않습니다.
- 무료 팀에 있는 파일이라 AI가 피그마를 읽는 횟수에 제한이 있습니다. 필요한 화면의 링크만 주고, 횟수를 다 쓰면 화면 캡처를 줍니다.

## 미리보기

`python3 tools/preview/build.py`를 실행하면 `tools/preview/out`에 클로드 지도 링크용 파일이 만들어집니다. 원본은 항상 `app/`이고, 미리보기 파일은 직접 고치지 않습니다. 미리보기의 그룹, 메모, 캘린더는 예시 자료이고 서버 대신 브라우저에 저장하므로 다른 사람과 공유되지 않습니다. PC에서는 창 크기와 상관없이 폰 크기(390×844)로 나오고, 창이 더 작으면 비율 그대로 줄어듭니다.

## 작업하는 순서

1. `git pull`로 최신 버전을 받습니다.
2. `git switch -c 작업이름`으로 브랜치를 만듭니다.
3. 고치고 직접 열어서 확인한 다음 커밋하고 푸시합니다.
4. 깃허브에서 PR을 올리고 바로 main에 합칩니다. 지금은 혼자 수정하므로 다른 사람의 확인을 기다리지 않습니다.

AI에게 맡길 때 따라야 할 규칙은 AGENTS.md에 있습니다.
