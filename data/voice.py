# 여행 일본어 문장의 소리를 만든다. 설치한 앱에서는 브라우저 음성 기능이 없어서 파일로 넣어 둔다.
#   pip install pyopenjtalk  뒤에  python3 data/voice.py   (ffmpeg 필요)
# 목소리: HTS Voice "Mei" (MMDAgent Project Team, 나고야공업대학), CC BY 3.0
import json, pathlib, re, subprocess
import numpy as np, pyopenjtalk
app = pathlib.Path(__file__).parents[1] / 'app'
page = (app / 'index.html').read_text()
talk = page[page.index('const TALK={'):page.index('const speak=')]
lines = list(dict.fromkeys(re.findall(r"\['[^']+','([^']+)','[가-힣 ]+'\]", talk)))
# 읽는 법을 잘못 아는 말은 가나로 알려 준다
READ = {'5人です': 'ごにんです', 'お冷': 'おひや', '袋はいりません': 'ふくろは、いりません', '辛いものは食べられません': 'からいものは、たべられません'}
(app / 'voice').mkdir(exist_ok=True)
for old in (app / 'voice').glob('*'): old.unlink()
names = {}
for i, line in enumerate(lines, 1):
    wave, rate = pyopenjtalk.tts(READ.get(line, line), speed=0.88)
    wave = np.concatenate([np.zeros(int(rate * .12)), wave, np.zeros(int(rate * .25))])
    wave = (wave / max(1, abs(wave).max()) * 30000).astype('<i2')
    out = app / f'voice/{i}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(rate), '-ac', '1', '-i', '-', '-af', 'loudnorm=I=-14:TP=-1.5', '-ar', '24000', '-b:a', '48k', str(out)], input=wave.tobytes(), check=True)
    names[line] = i
    print(i, line, pyopenjtalk.g2p(READ.get(line, line), kana=True))
(app / 'voice.json').write_text(json.dumps(names, ensure_ascii=False, separators=(',', ':')) + '\n')
