# 멀리서 볼 때와 중심부 바깥에 쓰는 지도를 만든다. 큰길, 철도, 물, 큰 공원만 app/far.json에 넣는다.
#   python3 tools/far.py Tokyo.osm.pbf
import json, pathlib, sys
import osmium
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union
from basemap import ROAD, S, N, W, E, area, close, pack, thin
# index.html의 F와 같아야 한다.
FS, FN, FW, FE = 35.554, 35.79, 139.615, 139.935
app = pathlib.Path(__file__).parents[1] / 'app'
RAIL = {'rail', 'light_rail', 'monorail', 'subway', 'tram'}
frame = box(FW, FS, FE, FN)
unit = lambda c: [(round((x - 139.67) * 1e5), round((y - 35.66) * 1e5)) for x, y in c]
def area_kind(t):
    if t.get('natural') == 'water' or t.get('waterway') == 'riverbank': return 'w'
    if t.get('natural') == 'wood' or t.get('landuse') == 'forest': return 'f'
    if t.get('leisure') in ('park', 'garden', 'golf_course') or t.get('landuse') in ('cemetery', 'recreation_ground', 'grass'): return 'g'

need, rels = {}, []
for r in osmium.FileProcessor(sys.argv[1], osmium.osm.RELATION):
    t = dict(r.tags)
    if t.get('type') == 'multipolygon' and area_kind(t):
        ms = [m.ref for m in r.members if m.type == 'w' and m.role != 'inner']; rels.append((area_kind(t), ms)); need |= dict.fromkeys(ms)
out, coast = [], []
def line(kind, c, tol):
    cut = LineString(c).intersection(frame)
    for q in getattr(cut, 'geoms', [cut]):
        if q.geom_type == 'LineString' and not q.is_empty and len(p := thin(unit(q.coords), tol)) > 1: out.append([kind, *pack(p)])
def shape(kind, polygon, least):
    cut = polygon.buffer(0).intersection(frame)
    for q in getattr(cut, 'geoms', [cut]):
        if q.geom_type == 'Polygon' and not q.is_empty and area(r := unit(q.exterior.coords)) > least and (r := close(r, 4)): out.append([kind, *pack(r)])
for o in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY).with_locations():
    if o.is_node(): continue
    t = dict(o.tags); kind = area_kind(t); road = ROAD.get(t.get('highway')); rail = t.get('railway') in RAIL and 'service' not in t
    if not (o.id in need or kind or road or rail or t.get('natural') == 'coastline'): continue
    c = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
    if len(c) < 2: continue
    if o.id in need: need[o.id] = LineString(c)
    if t.get('natural') == 'coastline': coast.append(LineString(c))
    if kind and len(c) > 3 and c[0] == c[-1]: shape(kind, Polygon(c), 9000 if kind == 'w' else 30000)
    if t.get('tunnel') not in (None, 'no', 'building_passage'): continue
    inside = all(W < x < E and S < y < N for x, y in c)
    if road in ('r3', 'r4', 'r5') or road == 'r2' and not inside: line(road, c, 3)
    elif rail: line('rail', c, 3)
for kind, refs in rels:
    for polygon in polygonize(unary_union([need[i] for i in refs if need[i] is not None])): shape(kind, polygon, 9000 if kind == 'w' else 30000)
# 바다: 해안선으로 상자를 잘라 해안선 오른쪽에 있는 조각을 고른다
lines = unary_union(coast).intersection(frame)
for piece in polygonize(unary_union([lines, frame.exterior])):
    p = piece.representative_point(); c = list(min(coast, key=lambda c: c.distance(p)).coords)
    _, a, b = min((LineString(s).distance(p), *s) for s in zip(c, c[1:]))
    if (b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.x - a[0]) < 0: shape('w', piece, 3000)
(app / 'far.json').write_text(json.dumps(out, separators=(',', ':')))
import collections
print(len(out), collections.Counter(x[0] for x in out), (app / 'far.json').stat().st_size)
