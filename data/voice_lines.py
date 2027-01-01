"""일본어 소리로 만들 문장. 왼쪽은 화면에서 찾는 글자, 오른쪽은 소리로 읽힐 글자입니다."""
import pathlib
import re

page = (pathlib.Path(__file__).parents[1] / 'app/index.html').read_text()
TALK = list(dict.fromkeys(re.findall(r"\['[^']+','([^']+)','[가-힣 ]+'\]", page[page.index('const TALK={'):page.index('const speak=')])))
LINES = {line: line.replace('免税', 'めんぜい') for line in TALK}
