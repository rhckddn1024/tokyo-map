# 가족이 조심할 구역을 app/caution.json으로 만든다. 경시청, 구청, 언론 자료에 이름이 나온 곳만 넣는다.
#   python3 data/caution.py 오버패스파일.json    (행정구역 경계: 오픈스트리트맵, out geom)
# 롯폰기는 3~7초메 중에서 역 사거리 300m 안쪽만 자른다. 미드타운 정원이나 힐스 안쪽까지 칠하지 않으려는 것이다.
import json, pathlib, sys
from shapely.geometry import LineString, Point
from shapely.ops import polygonize, unary_union
from shapely import affinity
root = pathlib.Path(__file__).parents[1]
area = {}
for e in json.load(open(sys.argv[1]))['elements']:
    lines = [LineString([(p['lon'], p['lat']) for p in m['geometry']]) for m in e['members'] if m['type'] == 'way' and m['role'] == 'outer']
    area[e['tags']['name']] = unary_union(list(polygonize(unary_union(lines))))
near = affinity.scale(Point(139.7313, 35.6628).buffer(1, 32), 300 / 90400, 300 / 111000)
POLICE = ['경시청, 외국인을 노린 번화가 범죄 (한국어)', 'https://www.keishicho.metro.tokyo.lg.jp/multilingual/korean/safe_society/victim_of_crime/hankagai.html']
TOPICS = ['경시청, 번화가 호객 안내 (한국어)', 'https://www.keishicho.metro.tokyo.lg.jp/multilingual/korean/safe_society/victim_of_crime/sakariba_topics.html']
LIST = ['경시청, 호객 규제 구역 (일본어)', 'https://www.keishicho.metro.tokyo.lg.jp/about_mpd/keiyaku_horei_kohyo/horei_jorei/kyaku_ku.html']
CROWD = ['경시청, 번화가 피해 사례 (일본어)', 'https://www.keishicho.metro.tokyo.lg.jp/kurashi/anzen/sakaribasogo/sakaribatopics.html']
ZONES = [
  dict(id='kabukicho', k='가부키초', at='가부키초 1초메, 신주쿠역 동쪽 출구에서 북쪽', names=['歌舞伎町一丁目'],
    when='해가 진 뒤부터 새벽까지', w='호객과 바가지 피해가 많은 유흥가예요.',
    why=['신주쿠 경찰서에 들어온 바가지 피해가 2026년 1~10월에 약 340건이었어요. 1년 전 같은 기간보다 195건쯤 늘었어요.',
         '호객꾼을 따라간 가게에서 독한 술을 먹이고 카드를 몰래 결제하는 수법이 알려져 있어요.',
         '도호시네마 옆 광장에 모이는 청소년이 범죄에 휘말리는 일이 이어져 도쿄도가 주의를 주고 있어요.'],
    do=['극장이나 식당은 낮에 다녀오기', '말을 거는 사람은 대답하지 말고 지나가기', '아이 혼자 두거나 따로 다니지 않기'],
    src=[POLICE, ['요미우리 신문 보도, 2026년 12월 (영어)', 'https://www.thestar.com.my/aseanplus/aseanplus-news/2026/12/07/scams-surge-in-tokyos-kabukicho-district-as-touts-target-foreign-tourists-say-police'], ['도쿄도, 토요코 청소년 대책 (일본어)', 'https://www.metro.tokyo.lg.jp/information/press/2026/07/2026072408']]),
  dict(id='okubo-park', k='오쿠보공원과 호텔 골목', at='가부키초 2초메', names=['歌舞伎町二丁目'],
    when='하루 종일, 특히 저녁에', w='거리 성매매 때문에 구청과 경찰이 순찰하는 곳이에요.',
    why=['단속이 세진 뒤로 공원 주변에서 호텔 골목 쪽으로 흩어졌다고 해요.', '신주쿠구가 방범 카메라와 경고 현수막을 달고 경비원 순찰을 돌리고 있어요.'],
    do=['아이와 함께라면 낮에도 이 골목으로 지나가지 않기', '신오쿠보에 갈 때는 JR을 타고 신오쿠보역에서 내리기'],
    src=[['신주쿠구 발표 자료, 2026년 7월 (일본어)', 'https://www.moj.go.jp/content/001466631.pdf'], LIST]),
  dict(id='shibuya', k='시부야 센터가이와 도겐자카', at='우다가와초, 도겐자카 1~2초메', names=['宇田川町', '道玄坂一丁目', '道玄坂二丁目'],
    when='밤늦게', w='술집과 유흥업소 호객이 많아서 경찰이 단속하는 곳이에요.',
    why=['저녁 6시부터 다음 날 새벽 5시까지 길이나 공원에서 술을 마실 수 없어요. 벌금은 없지만 순찰하는 사람이 말려요.'],
    do=['저녁에는 스크램블 교차로와 큰길 쪽으로 다니기', '술은 가게 안에서만 마시기', '말을 거는 사람은 대답하지 말고 지나가기'],
    src=[TOPICS, ['시부야구 길거리 음주 금지 보도 (일본어)', 'https://www.businessinsider.jp/article/294544/']]),
  dict(id='maruyamacho', k='마루야마초', at='시부야 도겐자카 위쪽', names=['円山町'],
    when='저녁부터 새벽까지', w='나이트클럽과 호텔이 모여 있는 골목이에요.',
    why=['길거리 음주 금지 구역에 새로 들어간 곳이에요.'],
    do=['아이와 함께라면 저녁에는 지나가지 않기', '시부야역에서 신센역 쪽으로 갈 때는 한 정거장이라도 전철 타기'],
    src=[['길거리 음주 규제 보도 (일본어)', 'https://www.ben54.jp/news/1568']]),
  dict(id='roppongi', k='롯폰기역 주변', at='롯폰기 3~7초메, 롯폰기 사거리', names=['六本木三丁目', '六本木四丁目', '六本木五丁目', '六本木六丁目', '六本木七丁目'], clip=near,
    when='밤늦게', w='바와 클럽이 많고, 호객과 유흥업소 권유가 있는 곳이에요.',
    why=['도쿄도가 호객 규제 구역으로 정한 곳이에요.', '미나토구가 2026년에도 역 주변에서 유흥업소 일을 권하는 사람들을 확인했다고 밝혔어요.'],
    do=['미드타운과 롯폰기 힐스는 역에서 큰길로 다니기', '밤에 말을 거는 사람은 따라가지 않기'],
    src=[LIST, ['미나토구 답변, 2026년 5월 (일본어)', 'https://www.city.minato.tokyo.jp/kouchou/kuse/kocho/ikenshokai49/3921.html']]),
  dict(id='ueno', k='우에노 나카초도리', at='우에노 2초메와 유시마 3초메, 아메요코 서쪽', names=['上野二丁目', '湯島三丁目'],
    when='저녁부터 새벽까지', w='유흥업소 호객과 카드 바가지 피해가 많은 술집 거리예요.',
    why=['경시청이 호객꾼을 따라간 가게에서 카드를 몰래 결제하거나 취한 손님에게 돈을 뽑게 하는 피해가 많다고 안내하고 있어요.', '2026년 7월에도 우에노의 한 가게가 손님에게 120만 엔을 내라고 협박한 일로 점장 등 5명이 체포됐어요.'],
    do=['아메요코와 우에노공원은 낮에 다녀오기', '저녁에는 나카초도리 대신 큰길로 역까지 가기', '말을 거는 사람은 대답하지 말고 지나가기'],
    src=[CROWD, ['우에노 바가지 체포 보도, 2026년 7월 (일본어)', 'https://times.abema.tv/articles/-/10258463'], LIST]),
  dict(id='ikebukuro', k='이케부쿠로역 서쪽 출구', at='니시이케부쿠로 1초메와 이케부쿠로 2초메', names=['西池袋一丁目', '池袋二丁目'],
    when='저녁부터 새벽까지', w='술집과 유흥업소가 모여 있고 호객이 많은 곳이에요.',
    why=['경시청이 이케부쿠로에서 호객꾼을 따라간 가게가 처음 말과 다르게 비싼 요금을 받는 피해가 있다고 안내하고 있어요.'],
    do=['선샤인시티와 애니메이트는 동쪽 출구로 나가기', '저녁에 서쪽 출구로 나왔다면 큰길로 다니기'],
    src=[CROWD, LIST]),
  dict(id='akihabara', k='아키하바라 메이드 카페 호객', at='소토칸다 1·3·4초메, 주오도리 주변', names=['外神田一丁目', '外神田三丁目', '外神田四丁目'],
    when='오후부터 밤까지', w='길에서 메이드 복장으로 손님을 부르는 가게가 많아요.',
    why=['메이드 카페처럼 보여도 시간 요금에 직원 음료값까지 따로 받는 술집 방식의 가게가 늘었어요.'],
    do=['메이드 카페는 가게 이름과 요금을 미리 찾아보고 가기', '길에서 부르는 사람을 따라 건물 위층으로 올라가지 않기'],
    src=[['아키하바라 현장 취재 (일본어)', 'https://president.jp/articles/-/115871'], ['콘셉트 카페 요금 설명 (일본어)', 'https://gendai.media/articles/-/95878']]),
  dict(id='senzoku', k='센조쿠 4초메', at='아사쿠사 센소지 북쪽', names=['千束四丁目'],
    when='하루 종일', w='유흥업소가 모여 있는 동네예요.',
    why=['도쿄도가 호객 규제 구역으로 정한 곳이에요.'],
    do=['아이와 함께라면 센소지에서 북쪽으로 더 올라가지 않기'],
    src=[LIST]),
]
out = []
for zone in ZONES:
    shape = unary_union([area[n] for n in zone.pop('names')]); clip = zone.pop('clip', None)
    if clip is not None: shape = shape.intersection(clip)
    shape = shape.buffer(.00002).buffer(-.00002).simplify(.00003)
    parts = [shape] if shape.geom_type == 'Polygon' else list(shape.geoms)
    big = max(parts, key=lambda p: p.area); c = big.representative_point()
    zone['c'] = [round(c.y, 5), round(c.x, 5)]; zone['g'] = [[[round(y, 5), round(x, 5)] for x, y in p.exterior.coords[:-1]] for p in parts if p.area > big.area / 50]
    out.append(zone); print(zone['id'], zone['c'], [len(g) for g in zone['g']])
(root / 'app/caution.json').write_text('[\n' + ',\n'.join(json.dumps(z, ensure_ascii=False, separators=(',', ':')) for z in out) + '\n]\n', encoding='utf8')
