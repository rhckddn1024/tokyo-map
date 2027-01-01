# 전철 노선과 정차역을 app/rail.json으로 만든다. app/rail.js가 이 자료로 갈아타는 길을 찾는다.
#   python3 data/rail.py 꺼낸폴더      (tools/osm.py로 꺼낸 routes.json, stations.json)
import difflib, json, math, pathlib, re, sys
root = pathlib.Path(__file__).parents[1]; src = pathlib.Path(sys.argv[1]); sys.path.insert(0, str(root / 'tools')); sys.path.insert(0, str(root / 'data'))
from basemap import S, N, W, E
import importlib.util
# 번호, 이름, 기호, 색, 오픈스트리트맵 관계 번호. 같은 구간을 다니는 직통과 특급은 뺐다.
LINES = [('야마노테선', 'JY', '#80a500', 1972920), ('주오·소부선 (각역정차)', 'JB', '#d9a900', 10312043), ('주오선 쾌속', 'JC', '#f15a22', 10363876), ('게이힌토호쿠선', 'JK', '#00a7db', 5195691), ('사이쿄선', 'JA', '#00ac9a', 21361897), ('우에노도쿄라인', 'JU', '#f68b1e', 12200178), ('게이요선', 'JE', '#c9252f', 5326726), ('조반선 쾌속', 'JJ', '#00b261', 10757873),
  ('긴자선', 'G', '#f39700', 8026074), ('마루노우치선', 'M', '#e60012', 8015932), ('마루노우치선 (호난초 방면)', 'M', '#e60012', 8015930), ('히비야선', 'H', '#8f9a9f', 443272), ('도자이선', 'T', '#00a7db', 5371620), ('지요다선', 'C', '#009944', 21780070), ('유라쿠초선', 'Y', '#c1a470', 443269), ('한조몬선', 'Z', '#8f76d6', 443279), ('난보쿠선', 'N', '#00ac9b', 7730199), ('후쿠토신선', 'F', '#9c5e31', 8026168),
  ('도에이 아사쿠사선', 'A', '#e85298', 8019849), ('도에이 미타선', 'I', '#0079c2', 443286), ('도에이 신주쿠선', 'S', '#6cbb5a', 8019858), ('도에이 오에도선', 'E', '#b6007a', 3355612), ('도덴 아라카와선', 'SA', '#d85b81', 9254425), ('닛포리·도네리 라이너', 'NT', '#d142a2', 3423146),
  ('오다큐선 (각역정차)', 'OH', '#2288cc', 9483158), ('오다큐선 쾌속급행', 'OH', '#2288cc', 12463697), ('게이오선', 'KO', '#dd0077', 11271039), ('게이오 신선', 'KO', '#dd0077', 10056053), ('이노카시라선', 'IN', '#00377e', 11602038), ('이노카시라선 급행', 'IN', '#00377e', 11813271),
  ('도큐 도요코선', 'TY', '#da0442', 9288982), ('도큐 메구로선', 'MG', '#009cd2', 9340969), ('도큐 덴엔토시선', 'DT', '#20a288', 9341815), ('도큐 오이마치선', 'OM', '#f18c43', 9341647), ('도큐 이케가미선', 'IK', '#ee86a7', 9342008), ('도큐 세타가야선', 'SG', '#d9a900', 7215409),
  ('세이부 신주쿠선', 'SS', '#00a6bf', 9506864), ('세이부 이케부쿠로선', 'SI', '#ed772d', 9477760), ('도부 스카이트리라인', 'TS', '#0f6cc3', 5392090), ('도부 스카이트리라인 (오시아게 출발)', 'TS', '#0f6cc3', 11065584), ('도부 가메이도선', 'TS', '#0f6cc3', 5219680),
  ('게이큐 본선', 'KK', '#00a5de', 9498719), ('게이세이 본선', 'KS', '#005aaa', 19928462), ('게이세이 오시아게선', 'KS', '#005aaa', 9480126), ('린카이선', 'R', '#00418e', 7963668), ('유리카모메', 'U', '#1662b8', 3300716), ('쓰쿠바 익스프레스', 'TX', '#000084', 4589046), ('도쿄 모노레일', 'MO', '#003685', 3417174)]
source = (root / 'data/stations.py').read_text(); space = {}
exec(source[source.index('FIX = {'):source.index('SKIP = ')], space); FIX = {k.replace('ヶ', 'ケ'): v for k, v in space['FIX'].items()} | {'四ツ谷': '요쓰야', '四谷三丁目': '요쓰야산초메', '国立競技場': '고쿠리쓰쿄기조', 'モノレール浜松町': '하마마쓰초(모노레일)', '大塚駅前': '오쓰카에키마에', '築地市場': '쓰키지시조', '駒込': '고마고메', '田端': '다바타', '千川': '센카와', '巣鴨新田': '스가모신덴', '荒川二丁目': '아라카와니초메', '南砂町': '미나미스나마치', '荏原町': '에바라마치', '奥沢': '오쿠사와', '長原': '나가하라'}
base = json.loads((root / 'data/stations-base.json').read_text())
clean = lambda name: re.sub(r'\d+$', '', re.sub(r'[〈（(].*|駅$', '', name).replace('ヶ', 'ケ').replace('麴', '麹')).strip()
far = lambda a, b: math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 90400)
korean = dict(FIX)
for e in json.load(open(src / 'stations.json'))['elements']:
    ja = clean(e['tags'].get('name:ja') or e['tags'].get('name') or '')
    ko = FIX.get(ja) or e['tags'].get('name:ko')
    if ko: korean.setdefault(ja, re.sub(r'[〈(](?!모노).*| ?역$', '', ko).strip())
places = {}
for e in json.load(open(src / 'stations.json'))['elements']: places.setdefault(clean(e['tags'].get('name:ja') or e['tags'].get('name') or ''), []).append((e['lat'], e['lon']))
for name, la, lo, _ in base:
    close = [(difflib.SequenceMatcher(None, korean[ja], name[:-1]).ratio(), ja) for ja in korean if ja not in FIX and any(far(at, (la, lo)) < 350 for at in places.get(ja, []))]
    if close and max(close)[0] >= .6: korean[max(close)[1]] = name[:-1]
stations, lines, missing = [], [], set()
def find(ja, at):
    for i, s in enumerate(stations):
        if s['ja'] == ja and far(s['at'], at) < 480: s['all'].append(at); return i
    if ja not in korean: missing.add(ja); return None
    stations.append(dict(ja=ja, at=at, all=[at])); return len(stations) - 1
routes = {r['id']: r for r in json.load(open(src / 'routes.json'))}
for name, code, color, rid in LINES:
    parts, now = [], []
    for la, lo, ja in routes[rid]['stops']:
        i = find(clean(ja), (la, lo)) if S - .004 < la < N + .004 and W - .004 < lo < E + .004 else None
        if i is None: parts.append(now); now = []
        elif not now or now[-1] != i: now.append(i)
    parts = [p for p in [*parts, now] if len(p) > 1]
    lines.append([name, code, color, parts]); print(name, [[korean[stations[i]['ja']] for i in p] if len(p) < 4 else f"{korean[stations[p[0]]['ja']]}~{korean[stations[p[-1]]['ja']]} {len(p)}" for p in parts])
for s in stations: s['at'] = [round(sum(a[k] for a in s['all']) / len(s['all']), 5) for k in (0, 1)]
walks = [[i, j, round(far(a['at'], b['at']) * 1.3)] for i, a in enumerate(stations) for j, b in enumerate(stations) if i < j and far(a['at'], b['at']) < 420]
names = [korean[s['ja']] for s in stations]
TWICE = {('浅草', 139.795): '(쓰쿠바 익스프레스)', ('早稲田', 139.7195): '(도덴)'}
def title(i, s):
    if s['ja'] == 'モノレール浜松町': return '하마마쓰초역(모노레일)'
    return names[i] + '역' + next((t for (ja, lo), t in TWICE.items() if s['ja'] == ja and s['at'][1] < lo), '')
rows = [[title(i, s), *s['at'], s['ja']] for i, s in enumerate(stations)]
(root / 'app/rail.json').write_text(json.dumps(dict(stations=rows, lines=lines, walks=walks), ensure_ascii=False, separators=(',', ':')) + '\n')
print(len(rows), len(lines), len(walks), '이름 없음', missing); print([r[0] + r[3] for r in rows])
