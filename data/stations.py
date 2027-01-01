# 역 이름을 app/stations.json으로 만든다.
#   python3 data/stations.py 꺼낸폴더/stations.json    (tools/osm.py로 꺼낸 파일)
# 손으로 맞춘 역은 data/stations-base.json에 있고, 나머지는 오픈스트리트맵의 한국어 이름을 아래 표로 고쳐 쓴다.
# 끝의 숫자는 이름이 보이기 시작하는 확대 단계다.
import json, pathlib, re, sys
root = pathlib.Path(__file__).parents[1]
base = json.loads((root / 'data/stations-base.json').read_text())
FIX = {'明治神宮前': '메이지진구마에', '目白': '메지로', '大塚': '오쓰카', '市ケ谷': '이치가야', '白金高輪': '시로카네타카나와', '赤坂見附': '아카사카미쓰케', '六本木一丁目': '롯폰기잇초메', '北品川': '기타시나가와', '高輪ゲートウェイ': '다카나와 게이트웨이', '新馬場': '신반바',
  '溜池山王': '다메이케산노', '国会議事堂前': '곳카이기지도마에', '虎ノ門ヒルズ': '도라노몬힐스', '天王洲アイル': '덴노즈아일', '東大前': '도다이마에', '竹橋': '다케바시', '本郷三丁目': '혼고산초메', '銀座一丁目': '긴자잇초메', '末広町': '스에히로초', '東京国際クルーズターミナル': '도쿄 국제크루즈터미널', '三越前': '미쓰코시마에',
  '岩本町': '이와모토초', '浜松町': '하마마쓰초', '東京テレポート': '도쿄 텔레포트', 'お台場海浜公園': '오다이바카이힌코엔', 'テレコムセンター': '텔레콤센터', '水天宮前': '스이텐구마에', '東京ビッグサイト': '도쿄 빅사이트', '越中島': '엣추지마', '門前仲町': '몬젠나카초', '豊洲': '도요스', '神田': '간다', '都電雑司ヶ谷': '도덴조시가야',
  '押上': '오시아게', 'とうきょうスカイツリー': '도쿄 스카이트리', '牛込神楽坂': '우시고메카구라자카'}
SKIP = {'モノレール浜松町', '国立競技場', '四谷三丁目', '四ツ谷', '大塚駅前', '築地市場'}
BIG = dict.fromkeys(['東京', '上野', '浅草', '銀座', '秋葉原', '池袋', '品川', '豊洲', '台場', '両国', '中野', '六本木'], 12)
MID = dict.fromkeys('日本橋 新橋 有楽町 大手町 飯田橋 市ケ谷 御茶ノ水 神田 御徒町 日暮里 鶯谷 巣鴨 大塚 目白 高田馬場 五反田 大崎 田町 浜松町 後楽園 神保町 赤坂 麻布十番 築地 月島 錦糸町 押上 清澄白河 門前仲町 蔵前 浅草橋 東京テレポート 有明 国際展示場 自由が丘 武蔵小山 戸越銀座 神楽坂 早稲田 根津 千駄木 人形町 亀戸 新木場 大井町 東中野 高円寺 赤羽橋 神谷町 永田町'.split(), 13)
MAIN = {'신주쿠역': 12, '시부야역': 12, '에비스역': 13, '하라주쿠역': 13, '나카메구로역': 13, '시모키타자와역': 13, '요쓰야역': 13, '롯폰기역': 13, '메구로역': 13, '오모테산도역': 13, '신오쿠보역': 13}
group = {}
for e in json.load(open(sys.argv[1]))['elements']:
    t = e['tags']; ja = re.sub(r'[〈（(].*', '', t.get('name:ja') or t.get('name') or '').strip()
    if ja and ja not in SKIP: group.setdefault(ja, []).append(e)
out = [[n, a, b, MAIN.get(n, z)] for n, a, b, z in base]
for ja, es in group.items():
    la, lo = (sum(e[k] for e in es) / len(es) for k in ('lat', 'lon'))
    ko = FIX.get(ja) or next((e['tags']['name:ko'] for e in es if 'name:ko' in e['tags']), '')
    if not ko: print('한국어 이름 없음', ja); continue
    ko = re.sub(r'[〈(].*| ?역$', '', ko).strip() + '역'
    if any(n == ko or n[:2] == ko[:2] and abs(la - a) < .0022 and abs(lo - b) < .0028 for n, a, b, _ in out): continue
    out.append([ko, round(la, 5), round(lo, 5), BIG.get(ja) or MID.get(ja) or (14 if len(es) > 1 else 15)])
(root / 'app/stations.json').write_text('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in out) + '\n]\n')
print(len(out))
