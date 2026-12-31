# 클로드 지도 링크에 올릴 미리보기를 만든다. 결과: tools/preview/out
# 앱과 다른 점: 설치 파일과 오프라인 저장이 빠지고, 그룹·메모·캘린더는 예시 자료를 서버 대신 브라우저에 저장하고, PC에서도 폰 크기로 보여 준다.
import pathlib, shutil
here = pathlib.Path(__file__).parent; app = here.parents[1] / 'app'; out = here / 'out'
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(app, out, ignore=shutil.ignore_patterns('vendor', 'sw.js', '*.webmanifest', 'icon-*.png'))
s = (out / 'index.html').read_text(encoding='utf8')
CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min'
for old, new in [
    ('<link rel="manifest" href="manifest.webmanifest">\n', ''),
    ('<link rel="apple-touch-icon" href="icon-180.png">\n', ''),
    ('vendor/leaflet/leaflet.css', CDN + '.css'),
    ('vendor/leaflet/leaflet.js', CDN + '.js'),
    ('<script type="module" src="main.js">', '<script src="preview.js"></script>\n<script type="module" src="main.js">'),
    ("<script>if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js')</script>", ''),
    ('</head>', (here / 'phone.html').read_text(encoding='utf8') + '</head>'),
    # 줄여서 보여 줄 때도 목록이 마우스를 따라오게 한다.
    ("top=$('sheet').getBoundingClientRect().top", "top=$('sheet').offsetTop"),
    ('{if(e.pointerId!==id)return;const dy=e.clientY-y0;', '{if(e.pointerId!==id)return;const dy=(e.clientY-y0)/PHONE;'),
]:
    assert s.count(old) == 1, old
    s = s.replace(old, new)
def narrow(t):  # 넓은 화면용 배치를 끈다
    return t.replace('(min-width:860px)', '(min-width:99999px)').replace('(max-width:859.98px)', '(max-width:99998px)')
api = (out / 'api.js').read_text(encoding='utf8'); old = 'export const photoUrl = id => `/api/photos/${id}`;'
assert api.count(old) == 1
(out / 'api.js').write_text(api.replace(old, 'export const photoUrl = id => window.previewPhoto(id);'), encoding='utf8')
(out / 'index.html').write_text(narrow(s), encoding='utf8')
for css in out.glob('*.css'):
    css.write_text(narrow(css.read_text(encoding='utf8')), encoding='utf8')
shutil.copy(here / 'preview.js', out)
print(len(list(out.rglob('*'))), 'files')
