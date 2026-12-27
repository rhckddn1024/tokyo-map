// 앱을 폰 화면으로 띄워 캡처한다. 관리자 권한이 필요 없다.
//   npm install
//   node screens.mjs                  준비된 화면을 전부 캡처
//   node screens.mjs filter            이름에 이 말이 들어간 화면만 캡처
//   node screens.mjs --do "코드"       page로 직접 조작한 뒤 캡처. 예: --do "await page.fill('#q','카페')"
// 결과: tools/shots/*.png, 화면 오류가 있으면 종료 코드 1
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { rmSync, mkdirSync, cpSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..', 'app');
const out = path.join(here, 'shots');
const args = process.argv.slice(2);

const open = name => `await page.locator('#ul >> text=${name}').first().click()`;
const search = word => `await page.fill('#q', '${word}')`;
const screens = [
  ['1-map', ''],
  ['2-list', `await page.click('#grip')`],
  ['3-place', open('우동 신')],
  ['4-place-open', `${open('우동 신')}; await page.waitForTimeout(500); await page.click('#grip'); await page.waitForTimeout(500); await page.evaluate(() => { document.getElementById('detail').scrollTop = 330 })`],
  ['5-filter', `await page.locator('#chips button', { hasText: '후기 필터' }).click()`],
  ['6-search', search('라멘')],
  ['7-no-result', search('해운대')],
  ['8-move-lodging', `await page.evaluate(() => document.getElementById('move').click())`],
];

// 기기에 설치된 브라우저 대신 npm으로 받은 크로미움을 쓴다. 필요한 라이브러리와 한글 글꼴도 같이 준비한다.
async function launch() {
  process.env.AWS_EXECUTION_ENV ??= 'AWS_Lambda_nodejs22.x';
  const fonts = path.join(tmpdir(), 'tokyo-map-fonts');
  rmSync(fonts, { recursive: true, force: true });
  mkdirSync(fonts, { recursive: true });
  const src = path.join(here, 'node_modules', '@expo-google-fonts', 'ibm-plex-sans-kr');
  for (const w of ['400Regular', '500Medium', '700Bold']) {
    const f = readdirSync(src, { recursive: true }).find(n => String(n).endsWith(`IBMPlexSansKR_${w}.ttf`));
    cpSync(path.join(src, String(f)), path.join(fonts, `${w}.ttf`));
  }
  writeFileSync(path.join(fonts, 'fonts.conf'), `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${fonts}</dir><dir>/usr/share/fonts</dir><cachedir>${fonts}/cache</cachedir></fontconfig>`);
  const { default: pack } = await import('@sparticuz/chromium');
  const executablePath = await pack.executablePath();
  const env = { ...process.env, FONTCONFIG_PATH: fonts, FONTCONFIG_FILE: path.join(fonts, 'fonts.conf') };
  return chromium.launch({ executablePath, env, args: ['--no-sandbox', '--no-zygote', '--disable-gpu', '--font-render-hinting=none'] });
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(app, name === '/' ? 'index.html' : name);
    if (!file.startsWith(app + path.sep)) throw 0;
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const custom = args.indexOf('--do');
const list = custom >= 0 ? [['custom', args[custom + 1] ?? '']] : screens.filter(([n]) => !args.length || args.some(a => n.includes(a)));
if (!list.length) { console.error('그런 화면이 없습니다: ' + screens.map(s => s[0]).join(', ')); process.exit(1); }

await mkdir(out, { recursive: true });
const browser = await launch();
let bad = 0;
for (const [name, code] of list) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.url().startsWith(url) && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  try {
    await page.goto(url);
    await page.waitForSelector('#ul > *');
    await page.waitForTimeout(800);
    if (code) await new (Object.getPrototypeOf(async () => {}).constructor)('page', code)(page);
    await page.waitForTimeout(700);
  } catch (e) { errors.push(e.message.split('\n')[0]); }
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file });
  bad += errors.length;
  console.log(`${errors.length ? '오류' : '정상'}  ${path.relative(process.cwd(), file)}${errors.map(e => '\n      ' + e).join('')}`);
  await ctx.close();
}
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
