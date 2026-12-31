# 오픈스트리트맵에서 받은 편의점·슈퍼마켓·드럭스토어·약국으로 app/daily.json을 만든다.
#   python3 data/daily.py 받은파일.json
# id는 p + (200000 + 순서)이고 data/daily-ids.json에 남긴다. 다시 만들어도 같은 가게는 같은 id를 쓴다.
import collections, json, pathlib, re, sys
root = pathlib.Path(__file__).parents[1]
BRAND = [('セブン', '세븐일레븐', '편의점'), ('7-Eleven', '세븐일레븐', '편의점'), ('ファミリーマート', '패밀리마트', '편의점'), ('FamilyMart', '패밀리마트', '편의점'), ('ナチュラルローソン', '내추럴 로손', '편의점'), ('ローソンストア100', '로손 스토어 100', '편의점'), ('ローソン', '로손', '편의점'), ('LAWSON', '로손', '편의점'),
  ('ミニストップ', '미니스톱', '편의점'), ('デイリーヤマザキ', '데일리 야마자키', '편의점'), ('ヤマザキ', '야마자키 숍', '편의점'), ('NewDays', '뉴데이즈', '편의점'), ('スリーエフ', '스리에프', '편의점'), ('ポプラ', '포플러', '편의점'),
  ('まいばすけっと', '마이바스켓', '슈퍼마켓'), ('ピアゴ', '미니 피아고', '슈퍼마켓'), ('マルエツ', '마루에쓰', '슈퍼마켓'), ('成城石井', '세이조이시이', '슈퍼마켓'), ('サミット', '서밋', '슈퍼마켓'), ('東急ストア', '도큐 스토어', '슈퍼마켓'), ('ライフ', '라이프', '슈퍼마켓'), ('オオゼキ', '오제키', '슈퍼마켓'), ("Bio C' Bon", '비오세봉', '슈퍼마켓'),
  ('業務スーパー', '교무슈퍼', '슈퍼마켓'), ('ドン・キホーテ', '돈키호테', '할인점'), ('マルマン', '마루만 스토어', '슈퍼마켓'), ('ハナマサ', '니쿠노 하나마사', '슈퍼마켓'), ('ピーコック', '피콕 스토어', '슈퍼마켓'), ('peacock', '피콕 스토어', '슈퍼마켓'), ('オーケー', '오케이', '슈퍼마켓'), ('オリンピック', '올림픽', '슈퍼마켓'), ('西友', '세이유', '슈퍼마켓'), ('明治屋', '메이지야', '슈퍼마켓'), ('イオン', '이온', '슈퍼마켓'), ('ダイエー', '다이에', '슈퍼마켓'), ('コープ', '코프', '슈퍼마켓'), ('ベルクス', '벨크스', '슈퍼마켓'), ('Santoku', '산토쿠', '슈퍼마켓'), ('三徳', '산토쿠', '슈퍼마켓'), ('信濃屋', '시나노야', '슈퍼마켓'), ('紀ノ国屋', '기노쿠니야', '슈퍼마켓'),
  ('マツモトキヨシ', '마쓰모토키요시', '드럭스토어'), ('ココカラファイン', '코코카라파인', '드럭스토어'), ('トモズ', '토모즈', '드럭스토어'), ('スギ', '스기약국', '드럭스토어'), ('サンドラッグ', '선드러그', '드럭스토어'), ('ウエルシア', '웰시아', '드럭스토어'), ('ダイコクドラッグ', '다이코쿠 드러그', '드럭스토어'), ('ぱぱす', '파파스', '드럭스토어'), ('ツルハ', '쓰루하 드러그', '드럭스토어'), ('オーエスドラッグ', 'OS 드러그', '드럭스토어'), ('コスモス', '코스모스', '드럭스토어'), ('セイムス', '세임스', '드럭스토어'), ('クリエイト', '크리에이트', '드럭스토어'), ('ミネドラッグ', '미네 드러그', '드럭스토어'), ('セイジョー', '세이조', '드럭스토어')]
KIND = {'convenience': '편의점', 'supermarket': '슈퍼마켓', 'chemist': '드럭스토어', 'pharmacy': '약국'}
DAY = dict(Mo='월', Tu='화', We='수', Th='목', Fr='금', Sa='토', Su='일', PH='공휴일')

def hours(text):
    if not text: return ''
    if text.strip() == '24/7': return '24시간 영업'
    parts = []
    for part in re.split(r'\s*;\s*', text.strip(' ;')):
        if not re.fullmatch(r'[A-Za-z0-9:,\-+ "]*', part) or re.search(r'[a-z]{4,}|Jan|Dec|week|"', part): return ''
        part = re.sub(r'\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b', lambda m: DAY[m[1]], part).replace('월-일', '매일')
        part = re.sub(r'([월화수목금토일])-([월화수목금토일])', r'\1~\2', part); part = re.sub(r'(\d\d:\d\d)-(\d\d:\d\d)', r'\1~\2', part)
        part = re.sub(r'\boff\b|\bclosed\b', '휴무', part).replace('00:00~24:00', '24시간')
        if re.search('[A-Za-z]', part): return ''
        parts.append(re.sub(r',(?=\S)', ', ' if '~' in part.split(',')[0] and ':' in part.split(',')[0] else '·', part) if part[:1].isdigit() is False else '매일 ' + part)
    text = ', '.join(parts).replace('매일·공휴일', '매일').replace('매일, 공휴일', '매일')
    return '24시간 영업' if text in ('매일 24시간', '매일 00:00~00:00', '매일 00:00~23:59') else text

file = root / 'data/daily-ids.json'; ids = json.loads(file.read_text()) if file.exists() else {}
seen, out = [], []
for e in sorted(json.load(open(sys.argv[1]))['elements'], key=lambda e: (e['type'], e['id'])):
    t = e['tags']; kind = KIND[t.get('shop') if t.get('shop') in KIND else t['amenity']]
    la, lo = (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon'])
    ja = t.get('name:ja') or t.get('name') or t.get('brand:ja') or t.get('brand')
    if not ja or 'サンクス' in ja or 'missha' in ja.lower(): continue
    whole = f"{ja} {t.get('brand:ja', '')} {t.get('brand', '')}"
    ko = next(((k, n) for w, k, n in BRAND if w in whole), None)
    name, kind = ko if ko else (t.get('name:ko') or kind, kind)
    if any(name == n and abs(la - a) < .0002 and abs(lo - b) < .00025 for n, a, b in seen): continue
    seen.append((name, la, lo)); key = f"{e['type'][0]}{e['id']}"
    if key not in ids: ids[key] = max([200000, *ids.values()]) + 1
    branch = t.get('branch', ''); full = ja if not branch or branch in ja else f'{ja} {branch}'
    out.append([f'p{ids[key]}', name, kind, full, round(la, 5), round(lo, 5), hours(t.get('opening_hours'))])
file.write_text(json.dumps(ids, separators=(',', ':')))
(root / 'app/daily.json').write_text('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in out) + '\n]\n')
print(len(out), collections.Counter(x[2] for x in out)); print(collections.Counter(x[6] for x in out).most_common(40)); print([x[1] for x in out if x[2] != '편의점'][:60])
