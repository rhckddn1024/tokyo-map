"""일본어 소리로 만들 문장. 왼쪽은 화면에서 찾는 글자, 오른쪽은 소리로 읽힐 글자입니다. 전화 예약 문장은 app/booking.js와 같아야 합니다."""
import pathlib
import re

page = (pathlib.Path(__file__).parents[1] / 'app/index.html').read_text()
TALK = list(dict.fromkeys(re.findall(r"\['[^']+','([^']+)','[가-힣 ]+'\]", page[page.index('const TALK={'):page.index('const speak=')])))
DAYS = 'ついたち ふつか みっか よっか いつか むいか なのか ようか ここのか とおか じゅういちにち じゅうににち じゅうさんにち じゅうよっか じゅうごにち じゅうろくにち じゅうしちにち じゅうはちにち じゅうくにち はつか にじゅういちにち にじゅうににち にじゅうさんにち にじゅうよっか にじゅうごにち にじゅうろくにち にじゅうしちにち にじゅうはちにち にじゅうくにち さんじゅうにち さんじゅういちにち'.split()
HOURS = '_ いちじ にじ さんじ よじ ごじ ろくじ しちじ はちじ くじ じゅうじ じゅういちじ じゅうにじ'.split()
PEOPLE = '_ ひとり ふたり さんにん よにん ごにん ろくにん ななにん はちにん きゅうにん じゅうにん'.split()
CALL = ['すみません、予約をお願いします', '日本語があまり話せません', 'その時間は空いていますか', '何時なら空いていますか', 'キャンセル料はかかりますか', 'もう一度ゆっくりお願いします', 'よろしくお願いします、ありがとうございました']
LINES = {line: line.replace('免税', 'めんぜい') for line in TALK + CALL}
LINES.update({f'{month}月{day}日の': f"{'いちがつ' if month == 1 else 'にがつ'}{DAYS[day - 1]}の" for month, days in ((1, range(7, 32)), (2, range(1, 5))) for day in days})
for hour in range(11, 22):
    part, name = ('午前', hour) if hour < 12 else ('お昼の', 12) if hour == 12 else ('午後', hour - 12)
    for half in ('', '半'):
        LINES[f'{part}{name}時{half}に'] = f"{part}{HOURS[name]}{'はん' if half else ''}に"
LINES.update({'午後6時に': '午後六時に', '午後6時半に': '午後六時半に'})
LINES.update({f'{n}人です': f'{PEOPLE[n]}です' for n in range(1, 11)})
