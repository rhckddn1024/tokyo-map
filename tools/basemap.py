# 바탕 지도를 오픈스트리트맵 자료로 다시 만든다. 큰길, 철도, 물, 공원은 app/base.json, 골목은 app/way/*.json, 건물은 app/bld/*.json에 넣는다.
#   python3 tools/basemap.py 꺼낸폴더      (tools/osm.py로 꺼낸 폴더)
import glob, json, math, pathlib, sys
S, N, W, E = 35.605, 35.735, 139.645, 139.83
NX, NY = 14, 10  # 골목과 건물 파일을 나누는 칸 수. index.html의 NX, NY와 같아야 한다.
app = pathlib.Path(__file__).parents[1] / 'app'
ROAD = {'service': 'r0', 'residential': 'r1', 'unclassified': 'r1', 'living_street': 'r1', 'tertiary': 'r2', 'tertiary_link': 'r2',
        'secondary': 'r3', 'secondary_link': 'r3', 'primary': 'r4', 'primary_link': 'r4', 'trunk': 'r4', 'trunk_link': 'r4', 'motorway': 'r5', 'motorway_link': 'r5'}
read = lambda name: json.load(open(pathlib.Path(sys.argv[1]) / name, encoding='utf8'))['elements']
xy = lambda g: [(round((p['lon'] - 139.67) * 1e5), round((p['lat'] - 35.66) * 1e5)) for p in g if p]

def thin(p, tol):  # 모양이 거의 그대로인 점을 뺀다
    keep = [False] * len(p); keep[0] = keep[-1] = True; todo = [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop(); (ax, ay), (bx, by) = p[a], p[b]; dx, dy = (bx - ax) * .81, by - ay; d = math.hypot(dx, dy); far, at = tol, 0
        for i in range(a + 1, b):
            px, py = (p[i][0] - ax) * .81, p[i][1] - ay
            h = abs(px * dy - py * dx) / d if d else math.hypot(px, py)
            if h > far: far, at = h, i
        if at: keep[at] = True; todo += [(a, at), (at, b)]
    return [q for q, k in zip(p, keep) if k]
def rings(e):  # 관계는 바깥 테두리 조각을 이어 붙인다
    if e['type'] == 'way': return [xy(e.get('geometry', []))]
    parts = [xy(m['geometry']) for m in e.get('members', []) if m['type'] == 'way' and m.get('role') != 'inner' and m.get('geometry')]; out = []
    while parts:
        r = parts.pop()
        while r[0] != r[-1]:
            i = next((i for i, q in enumerate(parts) if r[-1] in (q[0], q[-1])), None)
            if i is None: break
            q = parts.pop(i); r = r + (q if q[0] == r[-1] else q[::-1])[1:]
        out.append(r)
    return out
def area(r): return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1]))) / 2 * .81
def pack(p):
    o = [p[0][0], p[0][1]]
    for a, b in zip(p, p[1:]): o += [b[0] - a[0], b[1] - a[1]]
    return o
def close(r, tol):  # 닫힌 도형은 둘로 나눠서 점을 빼야 처음과 끝이 같은 점이라도 뭉개지지 않는다
    if r[0] == r[-1]: r = r[:-1]
    if len(r) < 3: return None
    m = max(range(len(r)), key=lambda i: (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2)
    r = thin(r[:m + 1], tol)[:-1] + thin(r[m:] + r[:1], tol)[:-1]
    return r if len(r) > 2 else None

def main():
    base = []; cell = lambda p: (min(NX - 1, max(0, int((139.67 + p[0] / 1e5 - W) / (E - W) * NX))), min(NY - 1, max(0, int((35.66 + p[1] / 1e5 - S) / (N - S) * NY))))
    for e in read('area.json'):
        t = e['tags']; kind = 'w' if t.get('natural') == 'water' or 'waterway' in t else 'f' if t.get('natural') == 'wood' or t.get('landuse') == 'forest' else 'g'
        if t.get('landuse') == 'religious': continue
        for r in rings(e):
            if len(r) > 3 and area(r) > (60 if kind == 'w' else 400) and (r := close(r, 1.2)): base.append([kind, *pack(r)])
    ways = {(i, j): [] for i in range(NX) for j in range(NY)}
    for e in read('roads.json'):
        t = e['tags']; h = t.get('highway')
        if t.get('tunnel') not in (None, 'no', 'building_passage') or t.get('indoor') == 'yes' or t.get('layer', '0').startswith('-') and (h is None or h in ('footway', 'steps', 'path')): continue
        if t.get('footway') in ('sidewalk', 'crossing'): continue
        p = xy(e['geometry'])
        if len(p) < 2: continue
        kind = ROAD.get(h, 'p') if h else 'rail'; p = thin(p, .8)
        # 골목은 가운데 점이 있는 칸에 넣는다
        if kind in ('p', 'r0', 'r1'): ways[cell(p[len(p) // 2])].append([kind, *pack(p)])
        else: base.append([kind, *pack(p)])
    (app / 'base.json').write_text(json.dumps(base, separators=(',', ':')))
    tiles = {(i, j): [] for i in range(NX) for j in range(NY)}
    for e in read('bld.json'):
        if e['tags'].get('location') == 'underground': continue
        for r in rings(e):
            if len(r) < 4 or area(r) < 18 or not (r := close(r, .9)): continue
            tiles[cell(r[0])].append(pack(r))
    for name, cells in (('way', ways), ('bld', tiles)):
        folder = app / name; folder.mkdir(exist_ok=True)
        for old in folder.glob('*.json'): old.unlink()
        for (i, j), t in cells.items(): (folder / f'{i}-{j}.json').write_text(json.dumps(t, separators=(',', ':')))
    import collections
    print(len(base), collections.Counter(b[0] for b in base), sum(map(len, tiles.values())))

if __name__ == '__main__': main()
