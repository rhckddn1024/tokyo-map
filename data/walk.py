# 걸어서 가는 길찾기 자료를 만든다. 지도 칸마다 app/walk/칸.json에 갈림길 사이의 길을 넣는다.
#   python3 data/walk.py 꺼낸폴더      (tools/osm.py로 꺼낸 폴더)
# 길 하나: [종류, x, y, dx, dy, ...]  종류 0 보통, 1 계단, 2 큰길. 좌표는 지도 파일과 같은 칸(경도 139.67, 위도 35.66에서 1e-5도씩)
import collections, json, math, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / 'tools'))
from basemap import NX, NY, S, N, W, E, thin, pack
app = pathlib.Path(__file__).parents[1] / 'app' / 'walk'; app.mkdir(exist_ok=True)
xy = lambda g: [(round((p['lon'] - 139.67) * 1e5), round((p['lat'] - 35.66) * 1e5)) for p in g if p]
ways = []
for e in json.load(open(pathlib.Path(sys.argv[1]) / 'roads.json', encoding='utf8'))['elements']:
    t = e['tags']; h = t.get('highway')
    if not h or h.startswith('motorway') or t.get('motorroad') == 'yes' or t.get('foot') in ('no', 'private') or t.get('access') in ('no', 'private') and t.get('foot') not in ('yes', 'designated', 'permissive'): continue
    if t.get('indoor') == 'yes' or t.get('service') == 'parking_aisle': continue
    c = xy(e['geometry']); p = [q for i, q in enumerate(c) if not i or q != c[i - 1]]
    if len(p) > 1: ways.append((1 if h == 'steps' else 2 if h in ('trunk', 'primary', 'secondary') else 0, p))
seen = collections.Counter(q for _, p in ways for q in set(p))
for _, p in ways: seen[p[0]] += 1; seen[p[-1]] += 1
edges = []
for kind, p in ways:
    a = 0
    for i in range(1, len(p)):
        if i == len(p) - 1 or seen[p[i]] > 1: edges.append((kind, p[a:i + 1])); a = i
# 이어지지 않은 작은 조각은 길을 찾다가 막히므로 뺀다
up = {}
def find(a):
    while up.setdefault(a, a) != a: up[a] = up[up[a]]; a = up[a]
    return a
for _, p in edges: up[find(p[0])] = find(p[-1])
size = collections.Counter(find(p[0]) for _, p in edges); main = size.most_common(1)[0][0]
kept = [(k, p) for k, p in edges if find(p[0]) == main]
tiles = {(i, j): [] for i in range(NX) for j in range(NY)}
cell = lambda p: (min(NX - 1, max(0, int((139.67 + p[0] / 1e5 - W) / (E - W) * NX))), min(NY - 1, max(0, int((35.66 + p[1] / 1e5 - S) / (N - S) * NY))))
for k, p in kept:
    q = thin(p, 1.5) if p[0] != p[-1] else p
    for c in {cell(p[0]), cell(p[-1])}: tiles[c].append([k, *pack(q)])
for (i, j), t in tiles.items(): (app / f'{i}-{j}.json').write_text(json.dumps(t, separators=(',', ':')))
print(len(ways), len(edges), len(kept), sum(f.stat().st_size for f in app.glob('*.json')) / 1e6)
