# 클로드 지도 링크에 올릴 미리보기를 만든다. 결과: tools/preview/out
# 앱과 다른 점: 설치 파일과 오프라인 저장이 빠지고, 캘린더는 서버 대신 브라우저에 저장한다.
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
    ('<script type="module" src="plan.js">', '<script src="preview.js"></script>\n<script type="module" src="plan.js">'),
    ("<script>if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js')</script>", ''),
]:
    assert s.count(old) == 1, old
    s = s.replace(old, new)
(out / 'index.html').write_text(s, encoding='utf8')
shutil.copy(here / 'preview.js', out)
print(len(list(out.rglob('*'))), 'files')
