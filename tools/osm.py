# 오픈스트리트맵 도쿄 파일에서 바탕 지도와 편의점 자료를 꺼낸다. 오버패스에서 받은 것과 같은 모양으로 저장한다.
#   curl -o Tokyo.osm.pbf https://download.bbbike.org/osm/bbbike/Tokyo/Tokyo.osm.pbf
#   pip install osmium shapely
#   python3 tools/osm.py Tokyo.osm.pbf 꺼낼폴더
import json, pathlib, sys
import osmium
from shapely.geometry import LineString, box
from shapely.ops import linemerge, polygonize, unary_union
from basemap import S, N, W, E
PAD = .003
out = pathlib.Path(sys.argv[2]); out.mkdir(exist_ok=True)
ROADS = set('motorway motorway_link trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link residential unclassified living_street service pedestrian footway path steps cycleway'.split())
RAIL = {'rail', 'subway', 'light_rail', 'tram', 'monorail'}
def area_kind(t):
    return t.get('leisure') in ('park', 'garden', 'pitch', 'golf_course', 'playground') or t.get('landuse') in ('grass', 'forest', 'cemetery', 'recreation_ground') \
        or t.get('natural') in ('wood', 'water', 'grassland', 'scrub') or t.get('waterway') == 'riverbank'
def daily_kind(t): return t.get('shop') in ('convenience', 'supermarket', 'chemist') or t.get('amenity') == 'pharmacy'
inside = lambda g, pad=PAD: any(S - pad < p['lat'] < N + pad and W - pad < p['lon'] < E + pad for p in g)
roads, areas, blds, daily, coast, stations = [], [], [], [], [], []

# 관계에 들어가는 길을 먼저 찾는다
need, rels = set(), []
for r in osmium.FileProcessor(sys.argv[1], osmium.osm.RELATION):
    t = dict(r.tags)
    if t.get('type') != 'multipolygon' or not ('building' in t or area_kind(t) or daily_kind(t)): continue
    ms = [(m.ref, m.role) for m in r.members if m.type == 'w']; rels.append((r.id, t, ms)); need |= {m[0] for m in ms}
parts = {}
for o in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY).with_locations():
    if o.is_node():
        t = o.tags
        if not t: continue
        if daily_kind(t) and S < o.location.lat < N and W < o.location.lon < E: daily.append(dict(type='node', id=o.id, lat=o.location.lat, lon=o.location.lon, tags=dict(t)))
        if t.get('railway') == 'station' and S < o.location.lat < N and W < o.location.lon < E: stations.append(dict(lat=o.location.lat, lon=o.location.lon, tags=dict(t)))
        continue
    t = dict(o.tags)
    use = o.id in need or t.get('highway') in ROADS or t.get('railway') in RAIL or 'building' in t or area_kind(t) or daily_kind(t) or t.get('natural') == 'coastline'
    if not use: continue
    g = [dict(lat=n.lat, lon=n.lon) for n in o.nodes if n.location.valid()]
    if len(g) < 2: continue
    if o.id in need: parts[o.id] = g
    if t.get('natural') == 'coastline': coast.append(LineString([(p['lon'], p['lat']) for p in g]))
    if not inside(g): continue
    e = dict(type='way', id=o.id, tags=t, geometry=g)
    if t.get('highway') in ROADS or t.get('railway') in RAIL and t.get('tunnel') != 'yes': roads.append(e)
    if area_kind(t): areas.append(e)
    if 'building' in t: blds.append(e)
    if daily_kind(t):
        c = dict(lat=sum(p['lat'] for p in g) / len(g), lon=sum(p['lon'] for p in g) / len(g))
        if S < c['lat'] < N and W < c['lon'] < E: daily.append(dict(type='way', id=o.id, center=c, tags=t))
for i, t, ms in rels:
    m = [dict(type='way', role=role, geometry=parts[ref]) for ref, role in ms if ref in parts]
    if not m or not any(inside(x['geometry']) for x in m): continue
    e = dict(type='relation', id=i, tags=t, members=m)
    if area_kind(t): areas.append(e)
    if 'building' in t: blds.append(e)

# 바다: 해안선으로 상자를 잘라 해안선 오른쪽에 있는 조각을 고른다
frame = box(W - PAD, S - PAD, E + PAD, N + PAD); lines = unary_union(coast).intersection(frame.buffer(.01))
for piece in polygonize(unary_union([lines, frame.buffer(.01).exterior])):
    p = piece.representative_point(); near = min(coast, key=lambda c: c.distance(p)); c = list(near.coords)
    d, a, b = min((LineString(s).distance(p), *s) for s in zip(c, c[1:]))
    if (b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.x - a[0]) < 0:
        cut = piece.intersection(frame)
        for q in getattr(cut, 'geoms', [cut]):
            if q.geom_type == 'Polygon': areas.insert(0, dict(type='way', id=0, tags={'natural': 'water', 'sea': 'yes'}, geometry=[dict(lon=x, lat=y) for x, y in q.exterior.coords]))
for name, rows in dict(roads=roads, area=areas, bld=blds, daily=daily, stations=stations).items():
    (out / f'{name}.json').write_text(json.dumps(dict(elements=rows), ensure_ascii=False, separators=(',', ':'))); print(name, len(rows))

# 전철 노선: 정차역 순서가 들어 있는 관계를 꺼낸다. data/rail.py가 쓴다.
lines, want = [], set()
for r in osmium.FileProcessor(sys.argv[1], osmium.osm.RELATION):
    t = dict(r.tags)
    if t.get('type') == 'route' and t.get('route') in ('subway', 'train', 'light_rail', 'monorail', 'tram'):
        stops = [m.ref for m in r.members if m.type == 'n' and m.role.startswith('stop')]
        lines.append((r.id, t, stops)); want |= set(stops)
spot = {o.id: (o.location.lat, o.location.lon, o.tags.get('name:ja') or o.tags.get('name') or '') for o in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE) if o.id in want}
routes = [dict(id=i, name=t.get('name', ''), stops=[spot[n] for n in stops if n in spot]) for i, t, stops in lines]
(out / 'routes.json').write_text(json.dumps(routes, ensure_ascii=False, separators=(',', ':'))); print('routes', len(routes))
