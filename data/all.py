# 검색할 때 같이 찾는 가게와 시설을 오픈스트리트맵과 Overture Maps에서 모아 app/shops.json으로 만든다.
#   python3 data/overture.py 2026-12-16.0 tokyo.parquet && python3 data/all.py Tokyo.osm.pbf tokyo.parquet
# 25만 곳이 넘어서 줄마다 이름 하나인 긴 글(names)과 숫자 배열로 나눠 담는다. 좌표는 바로 앞 곳과의 차이만 적는다.
# 편의점, 마트, 약국은 중심부 안에서는 daily.json을 쓰므로 바깥 것만 넣는다.
import json, pathlib, re, sys, unicodedata
import osmium
from osm_hours import hours
S, N, W, E = 35.605, 35.735, 139.645, 139.83          # 중심부. tools/basemap.py와 같다
FS, FN, FW, FE = 35.554, 35.79, 139.615, 139.935       # 전체. tools/far.py와 같다
app = pathlib.Path(__file__).parents[1] / 'app'

CUISINE = {'ramen': '라멘', 'sushi': '초밥', 'soba': '소바', 'udon': '우동', 'yakiniku': '야키니쿠', '焼肉': '야키니쿠', 'barbecue': '고깃집', 'yakitori': '야키토리', 'tonkatsu': '돈카쓰', 'とんかつ': '돈카쓰', 'unagi': '장어', 'tempura': '덴푸라',
  'okonomiyaki': '오코노미야키', 'takoyaki': '다코야키', 'teppanyaki': '철판구이', 'beef_bowl': '규동', 'gyoza': '교자', 'curry': '카레', 'noodle': '면 요리', 'noodles': '면 요리', 'burger': '햄버거', 'pizza': '피자', 'italian': '이탈리아 음식', 'pasta': '파스타', 'chinese': '중국 음식', 'korean': '한국 음식',
  'indian': '인도 음식', 'nepalese': '네팔 음식', 'french': '프랑스 음식', 'steak_house': '스테이크', 'steak': '스테이크', 'thai': '태국 음식', 'vietnamese': '베트남 음식', 'taiwanese': '대만 음식', 'spanish': '스페인 음식', 'mexican': '멕시코 음식', 'seafood': '해산물', 'fish': '해산물', 'chicken': '닭 요리',
  'kebab': '케밥', 'turkish': '튀르키예 음식', 'sandwich': '샌드위치', 'friture': '튀김', 'western': '양식', 'american': '미국 음식', 'asian': '아시아 음식', 'german': '독일 음식', 'japanese': '일식', 'hot_pot': '전골', 'shabu-shabu': '샤부샤부', 'buffet': '뷔페'}
SWEET = {'donut': '도넛', 'crepe': '크레이프', 'bubble_tea': '버블티', 'cake': '케이크', 'dessert': '디저트', 'juice': '주스', 'tea': '찻집', 'ice_cream': '아이스크림'}
AMENITY = {'restaurant': ('food', '음식점'), 'fast_food': ('food', '간단한 식사'), 'food_court': ('food', '푸드코트'), 'pub': ('pub', '이자카야'), 'bar': ('pub', '바'), 'biergarten': ('pub', '맥줏집'), 'cafe': ('cafe', '카페'), 'ice_cream': ('cafe', '아이스크림'),
  'pharmacy': ('drug', '약국'), 'hospital': ('life', '병원'), 'clinic': ('life', '의원'), 'doctors': ('life', '의원'), 'bank': ('life', '은행'), 'atm': ('life', 'ATM'), 'bureau_de_change': ('life', '환전소'), 'post_office': ('life', '우체국'), 'police': ('life', '파출소·경찰서'),
  'toilets': ('life', '화장실'), 'library': ('life', '도서관'), 'public_bath': ('bath', '목욕탕'), 'karaoke_box': ('play', '노래방'), 'cinema': ('play', '영화관'), 'theatre': ('play', '공연장'), 'internet_cafe': ('play', 'PC방·만화방'), 'place_of_worship': ('see', '절·신사'), 'arts_centre': ('see', '전시장'), 'aquarium': ('see', '수족관'), 'marketplace': ('shop', '시장')}
SHOP = {'convenience': ('conv', '편의점'), 'supermarket': ('mart', '마트'), 'chemist': ('drug', '드럭스토어'), 'bakery': ('cafe', '빵집'), 'pastry': ('cafe', '디저트'), 'confectionery': ('cafe', '과자점'), 'coffee': ('cafe', '커피'), 'tea': ('cafe', '찻집'), 'deli': ('food', '반찬·도시락'), 'chocolate': ('cafe', '초콜릿'),
  'clothes': '옷', 'shoes': '신발', 'bag': '가방', 'jewelry': '액세서리', 'watches': '시계', 'fashion_accessories': '액세서리', 'boutique': '옷', 'cosmetics': '화장품', 'perfumery': '향수', 'books': '서점', 'stationery': '문구점', 'gift': '선물 가게', 'toys': '장난감', 'games': '게임', 'video_games': '게임', 'anime': '애니 굿즈', 'hobby': '취미용품', 'model': '프라모델', 'collector': '수집품',
  'music': '음반', 'musical_instrument': '악기', 'electronics': '전자제품', 'computer': '컴퓨터', 'camera': '카메라', 'photo': '사진관', 'mobile_phone': '휴대폰', 'variety_store': '잡화·100엔숍', 'houseware': '생활용품', 'interior_decoration': '인테리어 소품', 'furniture': '가구', 'department_store': '백화점', 'mall': '쇼핑몰', 'general': '잡화', 'sports': '스포츠용품', 'outdoor': '아웃도어',
  'optician': '안경', 'florist': '꽃집', 'craft': '공예 재료', 'fabric': '원단', 'art': '미술품', 'antiques': '골동품', 'kitchenware': '주방용품', 'pottery': '도자기', 'duty_free': '면세점', 'greengrocer': '과일·채소', 'butcher': '정육점', 'seafood': '생선 가게', 'pet': '반려동물용품', 'bicycle': '자전거', 'doityourself': 'DIY', 'laundry': ('life', '세탁방')}
TOUR = {'museum': '박물관·미술관', 'gallery': '갤러리', 'attraction': '볼거리', 'viewpoint': '전망대', 'zoo': '동물원', 'aquarium': '수족관', 'artwork': '조형물', 'theme_park': ('play', '테마파크'), 'hotel': ('stay', '호텔'), 'hostel': ('stay', '호스텔'), 'guest_house': ('stay', '게스트하우스')}
LEIS = {'park': ('see', '공원'), 'garden': ('see', '정원'), 'amusement_arcade': ('play', '오락실'), 'bowling_alley': ('play', '볼링장'), 'escape_game': ('play', '방 탈출'), 'miniature_golf': ('play', '미니 골프'), 'ice_rink': ('play', '아이스링크'), 'water_park': ('play', '수영장'), 'sports_centre': ('play', '체육관'), 'playground': ('play', '놀이터')}

BRAND = dict(re.split('=', x) for x in '''FamilyMart=패밀리마트 ファミリーマート=패밀리마트 まいばすけっと=마이바스켓 7-ELEVEN=세븐일레븐 セブン-イレブン=세븐일레븐 ドトール=도토루 ドトールコーヒーショップ=도토루 スターバックス=스타벅스 LAWSON=로손 ローソン=로손 松屋=마쓰야 タリーズコーヒー=털리스커피 すき家=스키야 みずほ銀行=미즈호은행 SoftBank=소프트뱅크 吉野家=요시노야 サイゼリヤ=사이제리야 マルエツ=마루에쓰 モスバーガー=모스버거 ダイソー=다이소 日高屋=히다카야 CoCo壱番屋=코코이치방야 三菱UFJ銀行=미쓰비시UFJ은행 ガスト=가스토 カフェ・ベローチェ=카페_벨로체 サンマルクカフェ=산마루쿠_카페 ケンタッキーフライドチキン=KFC 三井住友銀行=미쓰이스미토모은행 マツモトキヨシ=마쓰모토키요시 マクドナルド=맥도날드 ほっともっと=홋토못토 ドミノ=도미노피자 ココカラファイン=코코카라파인 富士そば=후지소바 デニーズ=데니즈 ジョナサン=조나산 ライフ=라이프 オリジン弁当=오리진벤토 りそな銀行=리소나은행 キャンドゥ=캔두 Daily_YAMAZAKI=데일리_야마자키 カクヤス=가쿠야스 ユニクロ=유니클로 アパホテル=아파호텔 ブックオフ=북오프 牛角=규카쿠 ルノアール=르누아르 鳥貴族=도리키조쿠 サミット=서밋 トモズ=토모즈 なか卯=나카우 スギ薬局=스기약국 大戸屋=오토야 ミスタードーナツ=미스터도넛 ドン・キホーテ=돈키호테 ちよだ鮨=지요다스시 てんや=덴야 やよい軒=야요이켄 成城石井=세이조이시이 バーミヤン=바미얀 無印良品=무인양품 西友=세이유 小諸そば=고모로소바 カラオケ館=가라오케칸 餃子の王将=교자노오쇼 魚民=우오타미 サブウェイ=서브웨이 おかしのまちおか=오카시노마치오카 ゆで太郎=유데타로 スシロー=스시로 バーガーキング=버거킹 MINISTOP=미니스톱 コメダ珈琲店=고메다커피 ビッグエコー=빅에코 オーケー=오케이 業務スーパー=교무슈퍼 珈琲館=커피칸 丸亀製麺=마루가메제면 東急ストア=도큐_스토어 サンドラッグ=선드러그 セリア=세리아 築地銀だこ=긴다코 上島珈琲店=우에시마커피 ABCマート=ABC마트 ロイヤルホスト=로열호스트 welcia=웰시아 リンガーハット=링가하트 くら寿司=구라스시 はなまるうどん=하나마루우동 東横イン=도요코인 いきなり！ステーキ=이키나리_스테이크 磯丸水産=이소마루수산 カルディコーヒーファーム=칼디커피팜 ピザハット=피자헛 大阪王将=오사카오쇼 しまむら=시마무라 はま寿司=하마스시 串カツ田中=구시카쓰다나카 すしざんまい=스시잔마이 星乃珈琲店=호시노커피 ココス=코코스 ニトリ=니토리 イトーヨーカドー=이토요카도 イオン=이온 松のや=마쓰노야 天下一品=덴카잇핀 京樽=교타루 日乃屋カレー=히노야카레 ビックカメラ=빅카메라 ヨドバシカメラ=요도바시카메라 焼肉ライク=야키니쿠라이크 一風堂=잇푸도 一蘭=이치란 ラーメン二郎=라멘지로 壱角家=이치카쿠야 ゆうちょ銀行=유초은행 セブン銀行=세븐은행 郵便局=우체국 交番=파출소'''.replace('\n', ' ').split())
BRAND = {k.replace('_', ' '): v.replace('_', ' ') for k, v in BRAND.items()}

# 가나를 한글로 옮긴다. 외래어 표기법을 따르되, 말머리가 아닌 か·た행은 거센소리로 적는다.
V = 'ㅏㅣㅜㅔㅗ'
ROW = {'ア': 'ㅇ', 'カ': 'ㅋ', 'サ': 'ㅅ', 'タ': 'ㅌ', 'ナ': 'ㄴ', 'ハ': 'ㅎ', 'マ': 'ㅁ', 'ラ': 'ㄹ', 'ガ': 'ㄱ', 'ザ': 'ㅈ', 'ダ': 'ㄷ', 'バ': 'ㅂ', 'パ': 'ㅍ'}
LINE = {'ア': 'アイウエオ', 'カ': 'カキクケコ', 'サ': 'サシスセソ', 'タ': 'タチツテト', 'ナ': 'ナニヌネノ', 'ハ': 'ハヒフヘホ', 'マ': 'マミムメモ', 'ラ': 'ラリルレロ', 'ガ': 'ガギグゲゴ', 'ザ': 'ザジズゼゾ', 'ダ': 'ダヂヅデド', 'バ': 'バビブベボ', 'パ': 'パピプペポ'}
L_, M_ = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
KANA = {c: (ROW[r], V[i]) for r, l in LINE.items() for i, c in enumerate(l)}
KANA |= {'ス': ('ㅅ', 'ㅡ'), 'ズ': ('ㅈ', 'ㅡ'), 'ツ': ('ㅆ', 'ㅡ'), 'ヅ': ('ㅈ', 'ㅡ'), 'チ': ('ㅊ', 'ㅣ'), 'ヂ': ('ㅈ', 'ㅣ'), 'ヤ': ('ㅇ', 'ㅑ'), 'ユ': ('ㅇ', 'ㅠ'), 'ヨ': ('ㅇ', 'ㅛ'), 'ワ': ('ㅇ', 'ㅘ'), 'ヲ': ('ㅇ', 'ㅗ'), 'ヴ': ('ㅂ', 'ㅡ')}
SMALL = {'ャ': 'ㅑ', 'ュ': 'ㅠ', 'ョ': 'ㅛ', 'ァ': 'ㅏ', 'ィ': 'ㅣ', 'ゥ': 'ㅜ', 'ェ': 'ㅔ', 'ォ': 'ㅗ'}
SOFT = str.maketrans('ㅋㅌㅊ', 'ㄱㄷㅈ')
def hangul(text, native=False, head=True):
    # native: 일본말. 말머리의 か·た행을 예사소리로 적고 긴소리는 줄인다. 외래어는 거센소리 그대로 둔다.
    t = unicodedata.normalize('NFKC', text); t = ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c for c in t)
    out = []
    for c in t:
        if native and c in 'ウー' and out and isinstance(out[-1], list) and out[-1][1] in 'ㅗㅜㅛㅠ' and not out[-1][2]: continue
        if c in KANA: out.append([*KANA[c], 0])
        elif c in SMALL and out and isinstance(out[-1], list):
            v = SMALL[c]; h = out[-1][0]
            if c in 'ャュョ': v = {'ㅑ': 'ㅏ', 'ㅠ': 'ㅜ', 'ㅛ': 'ㅗ'}[v] if h in 'ㅊㅈ' else v
            elif h == 'ㅎ': out[-1][0] = 'ㅍ'
            elif h == 'ㅇ' and out[-1][1] == 'ㅜ': v = {'ㅣ': 'ㅟ', 'ㅔ': 'ㅞ', 'ㅗ': 'ㅝ'}.get(v, v)
            out[-1][1] = v
        elif c == 'ッ' and out and isinstance(out[-1], list): out[-1][2] = 19
        elif c == 'ン' and out and isinstance(out[-1], list): out[-1][2] = 4
        elif c == 'ー': continue
        elif c == '・': out.append(' ')
        elif re.match(r"[ -~가-힣]", c): out.append(c)
        else: return ''
    if native:
        for i, o in enumerate(out):
            if isinstance(o, list) and (i == 0 and head or i and out[i - 1] == ' '): o[0] = o[0].translate(SOFT)
    return re.sub(r' +', ' ', ''.join(o if isinstance(o, str) else chr(0xac00 + (L_.index(o[0]) * 21 + M_.index(o[1])) * 28 + o[2]) for o in out)).strip()

# 한자가 섞인 이름은 읽는 법을 찾아 한글로 옮긴다. 가게 이름이라 틀릴 수 있어서 앱에서는 일본어 이름을 늘 같이 보여 준다.
import pykakasi
KKS = pykakasi.kakasi()
def parts_of(text):
    try: return KKS.convert(unicodedata.normalize('NFC', text))
    except (IndexError, KeyError, AttributeError): return []  # 읽지 못하는 글자가 섞인 이름
WORDS = dict(x.split('=') for x in '公園=_공원 児童公園=_어린이공원 児童遊園=_어린이공원 遊園=_공원 緑地=_녹지 神社=_신사 稲荷神社=_이나리신사 病院=_병원 医院=_의원 クリニック=_클리닉 診療所=_진료소 内科=_내과 外科=_외과 整形外科=_정형외과 眼科=_안과 皮膚科=_피부과 小児科=_소아과 耳鼻咽喉科=_이비인후과 薬局=_약국 郵便局=_우체국 銀行=_은행 信用金庫=_신용금고 交番=_파출소 警察署=_경찰서 図書館=_도서관 美術館=_미술관 博物館=_박물관 記念館=_기념관 劇場=_극장 食堂=_식당 本店=_본점 支店=_지점 店=점 駅前=_역앞 駅=역 東口=_동쪽출구 西口=_서쪽출구 南口=_남쪽출구 北口=_북쪽출구 ホテル=_호텔 教会=_교회 中央=중앙 第一=제일 焼肉=야키니쿠_ 居酒屋=이자카야_ 中華=중화_ 中国料理=중국요리_ 韓国料理=한국요리_ 鮨=스시_ 寿司=스시_ 珈琲=커피 珈琲店=커피점 酒場=사카바 酒店=주점 書店=서점 商店=상점 洋菓子=양과자_ 和菓子=화과자_ 文具=문구 東京=도쿄 新宿=신주쿠 渋谷=시부야 池袋=이케부쿠로 上野=우에노 浅草=아사쿠사 銀座=긴자 品川=시나가와 六本木=롯폰기 原宿=하라주쿠 代々木=요요기'.split())
def read(ja):
    parts = []
    for one in parts_of(ja):
        word = one['orig'].strip()
        if word in WORDS: parts.append(WORDS[word].replace('_', ' ')); continue
        if re.fullmatch(r'[ -~]*', word): parts.append(word); continue
        got = hangul(one['hira'], not re.fullmatch('[ァ-ヶー・]+', word), not parts or parts[-1].endswith(' '))
        if not got: return ''
        parts.append(got)
    return re.sub(r' +', ' ', ''.join(parts)).strip()

def kind(t):
    a, s = t.get('amenity'), t.get('shop')
    foods = [c.strip().lower() for c in t.get('cuisine', '').split(';')]
    if a in ('restaurant', 'fast_food', 'cafe'):
        sweet = next((SWEET[c] for c in foods if c in SWEET), None)
        if sweet: return 'cafe', sweet
        if a == 'cafe': return 'cafe', '카페'
        return 'food', next((CUISINE[c] for c in CUISINE if c in foods), AMENITY[a][1])
    for key, table, group in (('amenity', AMENITY, 'life'), ('shop', SHOP, 'shop'), ('tourism', TOUR, 'see'), ('leisure', LEIS, 'play')):
        v = table.get(t.get(key))
        if v: return v if isinstance(v, tuple) else (group, v)
# 아이도 쓰는 앱이라 성인 업소와 도박장은 넣지 않는다. 중고 옷과 사우나도 뺀다.
BAD = re.compile(r'キャバ|ガールズ|ヘルス|ソープ|ラブホ|パチンコ|スロット|アダルト|信長書店|風俗|SM|fetish|ホストクラブ|無料案内所|sauna|サウナ|古着', re.I)
def skip(t): return t.get('second_hand') == 'only' or 'adult' in t.get('min_age', '') or t.get('min_age') in ('18', '20') and t.get('amenity') != 'bar' or BAD.search(t['name']) or any(k.startswith(('disused', 'abandoned')) for k in t)

out, kinds, seen = [], {}, set()
for o in osmium.FileProcessor(sys.argv[1], osmium.osm.NODE | osmium.osm.WAY).with_locations():
    if not o.tags: continue
    t = dict(o.tags)
    k = kind(t)
    if k and k[1] in ('화장실', 'ATM') and 'name' not in t: t['name'] = k[1]
    if not k or not t.get('name') or skip(t): continue
    if o.is_node(): la, lo = o.lat, o.lon
    else:
        c = [(n.lat, n.lon) for n in o.nodes if n.location.valid()]
        if not c: continue
        la, lo = ((min(v) + max(v)) / 2 for v in zip(*c))
    if not (FS < la < FN and FW < lo < FE): continue
    if k[0] in ('conv', 'mart', 'drug') and S < la < N and W < lo < E: continue
    ja = t.get('name:ja') or t['name']; brand = t.get('brand', '')
    name = BRAND.get(brand) or BRAND.get(re.split(r'[ 　]', ja)[0]) or t.get('name:ko') or hangul(ja, not re.search('[ァ-ヺ]', ja)) or read(ja)
    if not name or not re.search('[가-힣A-Za-z0-9]', name): name = t.get('name:en') or ja
    name, ja = name.strip()[:40], ja.strip()[:40]
    if name in ('공중화장실',) or name.endswith('toilet'): name = '화장실'
    at = (name, round(la, 4), round(lo, 4))
    if at in seen: continue
    seen.add(at)
    when = hours(t.get('opening_hours')); when = when if len(when) < 90 else ''
    out.append([kinds.setdefault(k, len(kinds)), name, '' if ja == name else ja, round(la * 1e5), round(lo * 1e5)] + ([when] if when else []))

# Overture 자료를 더한다. 이름이 같거나 로마자로 같은 곳이 가까이에 이미 있으면 뺀다.
from overture import places
plain = lambda t: re.sub(r"[\s　・･\-‐－()（）【】\[\]「」'’&＆.,、。!！/／|｜~〜]", '', unicodedata.normalize('NFKC', t).lower())
roman = lambda t: re.sub('[^a-z0-9]', '', ''.join(x['hepburn'] for x in parts_of(t)).lower())
grid = {}
def near(la, lo): a, b = int(la // 90), int(lo // 110); return (p for i in (-1, 0, 1) for j in (-1, 0, 1) for p in grid.get((a + i, b + j), ()))
def known(ja, la, lo, group):
    w = plain(ja); r = roman(ja)
    for v, x, a, b, g in near(la, lo):
        if abs(a - la) > 90 or abs(b - lo) > 110: continue
        if v == w or len(v) > 2 and len(w) > 2 and (v.startswith(w) or w.startswith(v)) : return True
        if g == group and len(r) > 3 and len(x) > 3 and (r[:6] == x[:6]): return True
    grid.setdefault((int(la // 90), int(lo // 110)), []).append((w, r, la, lo, group))
groups = {i: k[0] for k, i in kinds.items()}
for x in out: grid.setdefault((x[3] // 90, x[4] // 110), []).append((plain(x[2] or x[1]), roman(x[2] or x[1]), x[3], x[4], groups[x[0]]))
osm = len(out)
for k, ja, la, lo in places(sys.argv[2]):
    if sys.modules['__main__'].BAD.search(ja) or len(ja) < 2 or k[0] in ('life', 'see') and re.fullmatch('[ -~]+', ja) and k[1] not in ('박물관·미술관', '갤러리', '대사관'): continue
    la, lo = round(la * 1e5), round(lo * 1e5)
    if known(ja, la, lo, k[0]): continue
    first = re.split(r'[ 　]', ja)[0]
    name = BRAND.get(ja) or BRAND.get(first) or next((v for b, v in BRAND.items() if len(b) > 2 and ja.startswith(b)), None) or (ja if re.fullmatch(r'[ -~À-ÿ]+', ja) else hangul(ja, not re.search('[ァ-ヺ]', ja)) or read(ja) or ja)
    name, ja = name.strip()[:40], ja[:40]
    out.append([kinds.setdefault(k, len(kinds)), name, '' if ja == name else ja, la, lo])
out.sort(key=lambda x: (x[3] // 500, x[4]))
clean = lambda t: re.sub(r'[\t\n\r]', ' ', t)
def steps(values):
    last, got = 0, []
    for v in values: got.append(v - last); last = v
    return got
data = {'kinds': [list(k) for k in kinds], 'kind': [x[0] for x in out], 'lat': steps(x[3] for x in out), 'lng': steps(x[4] for x in out),
  'hours': {i: x[5] for i, x in enumerate(out) if len(x) > 5}, 'names': '\n'.join(clean(x[1]) + ('\t' + clean(x[2]) if x[2] else '') for x in out)}
(app / 'shops.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
import collections, random
print(osm, len(out), (app / 'shops.json').stat().st_size, collections.Counter(list(kinds)[x[0]][0] for x in out))
new = out
print('한글 이름', sum(bool(re.search('[가-힣]', x[1])) for x in out)); random.seed(3); print([x[1:3] for x in random.sample(out, 50)])
