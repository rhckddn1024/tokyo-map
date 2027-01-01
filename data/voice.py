"""일본어 문장의 소리를 만듭니다. 여성과 남성 목소리를 따로 만들어 app/voice/w번호.mp3, m번호.mp3에 둡니다.
  pip install qwen-tts faster-whisper  뒤에  python3 data/voice.py   (ffmpeg 필요, CPU로 30분쯤)
모델은 Qwen3-TTS-12Hz-1.7B-Base(Apache-2.0)입니다. data/voice-ref의 목소리도 같은 계열 모델에 말로 설명해서 만든 것이라 실제 사람 목소리가 아닙니다.
문장을 늘리면 voice_lines.py 끝에 더하고 실행합니다. 이미 있는 소리는 다시 만들지 않습니다.
만든 뒤에는 faster-whisper로 받아 적어서 문장과 같은지 확인합니다."""
import json
import pathlib
import subprocess
import tempfile

from voice_lines import LINES

ROOT = pathlib.Path(__file__).parents[1]
REF = 'すみません、ちょっとお聞きしてもいいですか。この近くに、おすすめのお店はありますか。ありがとうございます。'
# 앞뒤 빈 소리를 줄이고 크기를 맞춥니다.
SOUND = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,adelay=60,apad=pad_dur=0.12,loudnorm=I=-15:TP=-1.5'


def save(wav, name):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav), '-af', SOUND, '-ar', '24000', '-ac', '1', '-b:a', '64k', str(ROOT / f'app/voice/{name}.mp3')], check=True)


def main():
    import soundfile
    import torch
    from qwen_tts import Qwen3TTSModel
    (ROOT / 'app/voice').mkdir(exist_ok=True)
    model = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base', device_map='cpu', dtype=torch.bfloat16)
    for who in 'wm':
        prompt = model.create_voice_clone_prompt(ref_audio=str(ROOT / f'data/voice-ref/{who}.wav'), ref_text=REF)
        for number, (line, say) in enumerate(LINES.items(), 1):
            if (ROOT / f'app/voice/{who}{number}.mp3').exists():
                continue
            torch.manual_seed(number)
            text = say + ('？' if line.endswith('か') else '、' if line.endswith(('の', 'に')) else '。')
            waves, rate = model.generate_voice_clone(text=text, language='Japanese', voice_clone_prompt=prompt, max_new_tokens=max(45, len(text) * 5))
            with tempfile.NamedTemporaryFile(suffix='.wav') as file:
                soundfile.write(file.name, waves[0], rate)
                save(file.name, f'{who}{number}')
            print(who, number, line, flush=True)
    (ROOT / 'app/voice.json').write_text(json.dumps({line: i for i, line in enumerate(LINES, 1)}, ensure_ascii=False, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
