# AI 작업 규칙

README.md부터 읽는다.

- 지금 있는 기능을 유지하는 것이 목표다. 새 기능은 사람이 정한 뒤에 넣는다.
- main에 바로 푸시하지 않는다. 브랜치에서 작업하고 PR을 올린다.
- 장소는 data/places-source.json만 고치고 `python3 data/build.py`를 실행해 app/places.json과 같이 커밋한다.
- app/index.html은 파일이 하나라 충돌하기 쉽다. 동시에 두 명이 고치지 않게 PR 제목에 맡은 부분을 적는다.
- 디자인은 사람이 확정한 피그마 시안을 따른다.
- 백엔드는 아직 없다. 찜은 각자 기기(localStorage)에만 저장된다. 백엔드를 넣기로 하면 구조를 docs/에 먼저 쓰고 사람이 승인한 뒤에 코드를 쓴다.
- app/sw.js의 저장 방식을 바꾸면 CACHE 버전을 올린다.
- 화면을 고치면 390px 폭에서 확인한다. `cd tools && npm install && node screens.mjs`를 실행하면 화면 8개가 tools/shots에 저장된다. 저장된 그림을 직접 열어 보고 PR에 결과를 적는다. 다른 화면은 `node screens.mjs --do "코드"`로 캡처한다. 관리자 권한과 `playwright install`은 필요 없다. 일본어 글자가 네모로 나오는 건 캡처 환경에 일본어 글꼴이 없어서다.
- 사진과 후기가 들어 있으니 저장소를 공개로 바꾸지 않는다.
