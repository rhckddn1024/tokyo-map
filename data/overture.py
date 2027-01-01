# Overture Maps의 공개 장소 자료(가게 이름, 종류, 위치)에서 지도 범위만 받아 쓴다. data/all.py가 불러 쓴다.
#   python3 data/overture.py 2026-12-16.0 tokyo.parquet
# 메타와 마이크로소프트 자료는 CDLA-Permissive-2.0, 포스퀘어 자료는 Apache-2.0, AllThePlaces는 CC0다.
import re, sys
FS, FN, FW, FE = 35.554, 35.79, 139.615, 139.935

KIND = {}
def put(group, text):
    for one in text.split():
        name, label = one.split('=')
        for key in name.split(','): KIND[key] = (group, label.replace('_', ' '))
put('food', '''japanese_restaurant=일식 restaurant,food_and_drink,asian_restaurant,cafeteria,diner,theme_restaurant,soup_restaurant,comfort_food_restaurant,asian_fusion_restaurant,international_fusion_restaurant,food_service,gastropub=음식점 chinese_restaurant,sichuan_restaurant,cantonese_restaurant,shanghainese_restaurant,dim_sum_restaurant=중국_음식
italian_restaurant=이탈리아_음식 sushi_restaurant=초밥 barbecue_restaurant=야키니쿠 ramen_restaurant=라멘 french_restaurant,bistro=프랑스_음식 fast_food_restaurant,food_truck_stand=간단한_식사 delicatessen=반찬·도시락 korean_restaurant=한국_음식 indian_restaurant,south_indian_restaurant,north_indian_restaurant=인도_음식
steakhouse=스테이크 seafood_restaurant=해산물 thai_restaurant=태국_음식 burger_restaurant=햄버거 pizza_restaurant=피자 chicken_restaurant,chicken_wings_restaurant=닭_요리 spanish_restaurant=스페인_음식 bar_and_grill_restaurant=고깃집 vietnamese_restaurant=베트남_음식 taiwanese_restaurant=대만_음식 sandwich_shop,hot_dog_restaurant=샌드위치
dumpling_restaurant=교자 mexican_restaurant,taco_restaurant=멕시코_음식 american_restaurant,hawaiian_restaurant=미국_음식 salad_bar=샐러드 european_restaurant,german_restaurant,mediterranean_restaurant,russian_restaurant=유럽_음식 doner_kebab_restaurant=케밥 turkish_restaurant,middle_eastern_restaurant,halal_restaurant=중동_음식
food_court=푸드코트 vegetarian_restaurant,vegan_restaurant=채식 buffet_restaurant=뷔페 nepalese_restaurant,himalayan_restaurant=네팔_음식 sri_lankan_restaurant,singaporean_restaurant,burmese_restaurant=아시아_음식 brazilian_restaurant,peruvian_restaurant=남미_음식''')
put('pub', 'bar=바 sake_bar=이자카야 wine_bar,winery=와인_바 cocktail_bar,whiskey_bar,speakeasy,dive_bar,hotel_bar=바 pub,irish_pub,sports_bar=펍 beer_bar,beer_garden,brewery=맥줏집 tapas_bar=바')
put('cafe', 'cafe,internet_cafe=카페 coffee_shop,coffee_roastery=커피 bakery,bagel_shop=빵집 dessert_shop,cupcake_shop,pancake_house,breakfast_and_brunch_restaurant=디저트 candy_store=과자점 tea_room=찻집 ice_cream_shop,gelato_shop=아이스크림 bubble_tea_shop=버블티 smoothie_juice_bar=주스 chocolatier=초콜릿 donut_shop=도넛 animal_cafe=동물_카페 shaved_ice_shop=빙수')
put('shop', '''shopping=상점 clothing_store,womens_clothing_store,mens_clothing_store,fashion_boutique,fashion_and_apparel_store,childrens_clothing_store=옷 liquor_store,beer_wine_spirits_store=주류 furniture_store,home_goods_store,lighting_store=가구·생활용품 food_and_beverage_store,specialty_foods_store,imported_food_store,health_food_store,organic_grocery_store,cheese_shop,herb_and_spice_store=식료품 electronics_store,computer_store,appliance_store,audio_visual_equipment_store=전자제품 shopping_mall=쇼핑몰 bookstore,used_bookstore=서점 comic_books_store=만화책
shoe_store=신발 jewelry_store=액세서리 watch_store=시계 flowers_and_gifts_store,gift_shop,souvenir_store=선물_가게 arts_crafts_and_hobby_store,hobby_shop=취미용품 florist=꽃집 cosmetics_and_fragrance_store,beauty_supply_store=화장품 sporting_goods_store,golf_equipment_store,ski_and_snowboard_store,sportswear_store,skate_store=스포츠용품 eyewear_store,sunglasses_store=안경 mobile_phone_store=휴대폰 discount_store=잡화·100엔숍 camera_and_photography_store=카메라
butcher_shop=정육점 produce_store,farmers_market=과일·채소 fashion_accessories_store,luggage_store,leather_goods_store,hat_store=가방·소품 toy_store=장난감 pet_store=반려동물용품 music_and_dvd_store,vinyl_record_store=음반 department_store=백화점 musical_instrument_store=악기 seafood_market,fishmonger=생선_가게 office_supply_store=문구점 outdoor_store=아웃도어 hunting_and_fishing_store=낚시용품 costume_store=의상 fabric_store=원단 kitchen_supply_store=주방용품 video_game_store=게임 baby_gear_and_nursery_store=육아용품 pop_up_store=팝업_스토어 antique_store=골동품''')
put('play', 'karaoke_venue=노래방 arcade=오락실 amusement_park=놀이공원 movie_theater=영화관 theatre_venue,auditorium,performing_arts_venue,comedy_club=공연장 music_venue,jazz_and_blues_venue=라이브_공연장 escape_room=방_탈출 bowling_alley=볼링장 indoor_playcenter=실내_놀이터 playground=놀이터 rock_climbing_spot=클라이밍 pool_hall,pool_billiards=당구장 batting_cage=야구_연습장 stadium_arena,baseball_stadium,stadium=경기장 swimming_pool=수영장')
put('see', 'art_gallery=갤러리 museum,art_museum,history_museum,science_museum=박물관·미술관 aquarium=수족관 zoo=동물원 exhibition_and_trade_fair_venue=전시장 buddhist_place_of_worship=절 shrine=신사 park=공원')
put('stay', 'hotel=호텔 hostel=호스텔 bed_and_breakfast,inn,lodge=숙소')
put('life', 'hospital=병원 doctors_office,primary_care_or_general_clinic,internal_medicine,public_health_clinic=의원 dental_clinic,general_dentistry=치과 ear_nose_and_throat=이비인후과 dermatology=피부과 orthopedics,orthopedic_surgery=정형외과 bank,bank_or_credit_union=은행 post_office=우체국 police_station=파출소·경찰서 laundromat=세탁방 embassy=대사관 package_locker=짐_보관함')

# 이름에 음식이 적혀 있으면 그쪽을 따른다.
NAME = [(re.compile(a, re.I), b) for a, b in [('ラーメン|らーめん|らぁ麺|拉麺|中華そば|つけ麺|麺屋|ramen', '라멘'), ('寿司|鮨|すし(?!詰)|sushi', '초밥'), ('うどん|饂飩|udon', '우동'), ('蕎麦|そば(?!め)|soba', '소바'), ('焼肉|ホルモン|yakiniku', '야키니쿠'), ('焼き?鳥|やきとり|串焼|yakitori', '야키토리'), ('とんかつ|トンカツ|tonkatsu', '돈카쓰'), ('天ぷら|天麩羅|tempura', '덴푸라'), ('うなぎ|鰻|unagi', '장어'), ('お好み焼|もんじゃ|okonomiyaki', '오코노미야키'), ('カレー|curry', '카레'), ('餃子|gyoza', '교자'), ('しゃぶしゃぶ|しゃぶ|すき焼', '샤부샤부'), ('たこ焼', '다코야키'), ('ハンバーグ', '함박스테이크'), ('鉄板焼', '철판구이'), ('牛丼', '규동'), ('海鮮|魚', '해산물'), ('定食', '정식')]]
IZAKAYA = re.compile('居酒屋|酒場|izakaya', re.I)
# 어른만 가는 곳과 회사 이름은 뺀다.
BAD = re.compile('スナック|ラウンジ|パブ|クラブ|キャバ|ガールズ|コンカフェ|メイド|ホスト|バニー|セクキャバ|snack|lounge|girls|株式会社|有限会社|合同会社|法人|事務所|工場|倉庫|（閉店|閉店|閉業|closed|移転', re.I)

def places(path):
    import duckdb
    rows = duckdb.sql(f"""SELECT names."primary", taxonomy."primary", confidence, (bbox.ymin+bbox.ymax)/2, (bbox.xmin+bbox.xmax)/2 FROM '{path}'
      WHERE confidence >= 0.6 AND coalesce(operating_status, 'open') = 'open' AND names."primary" IS NOT NULL ORDER BY confidence DESC""").fetchall()
    for name, tag, sure, lat, lng in rows:
        found = KIND.get(tag)
        if not found or BAD.search(name): continue
        group, label = found
        if group in ('food', 'pub'):
            hit = next((b for a, b in NAME if a.search(name)), None)
            if hit: group, label = 'food', hit
            elif IZAKAYA.search(name): group, label = 'pub', '이자카야'
        yield (group, label), name.strip(), lat, lng

if __name__ == '__main__':
    import os, pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'), tls_ca_file_path=os.environ.get('SSL_CERT_FILE', ''))
    box = lambda name: pc.field('bbox', name)
    table = ds.dataset(f'overturemaps-us-west-2/release/{sys.argv[1]}/theme=places/type=place/', filesystem=s3).to_table(filter=(box('xmin') > FW) & (box('xmax') < FE) & (box('ymin') > FS) & (box('ymax') < FN))
    pq.write_table(table, sys.argv[2])
    print(table.num_rows)
