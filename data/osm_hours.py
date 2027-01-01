# 오픈스트리트맵의 영업시간 표기를 한국어로 바꾼다.
import re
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
