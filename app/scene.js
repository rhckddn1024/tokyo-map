/* 날씨 그림: 홈 위쪽의 도쿄 풍경과 작은 날씨 아이콘. 모두 직접 그린 SVG입니다. */
import { NS } from './ui.js';

const kindOf = code => (code <= 1 ? 'clear' : code === 2 ? 'part' : code <= 3 ? 'cloud' : code <= 48 ? 'fog' : code >= 71 && code <= 77 || code === 85 || code === 86 ? 'snow' : code >= 95 ? 'storm' : 'rain');
const LOOK = {
  clear: { sky: '#a9dbf7', far: '#8ac5ea', near: '#4e8fbe', ink: '#10222e', light: true },
  part: { sky: '#b4dcf2', far: '#95c6e2', near: '#5c94ba', ink: '#10222e', light: true },
  cloud: { sky: '#c6d3dc', far: '#adbeca', near: '#758c9c', ink: '#16222a', light: true },
  fog: { sky: '#d3d9dc', far: '#c0c9ce', near: '#98a6ae', ink: '#16222a', light: true },
  rain: { sky: '#4f687b', far: '#435a6c', near: '#2c3e4e', ink: '#ffffff' },
  storm: { sky: '#3f4a63', far: '#353f57', near: '#222a3e', ink: '#ffffff' },
  snow: { sky: '#cbdae6', far: '#b3c7d6', near: '#8098aa', ink: '#16222a', light: true },
  night: { sky: '#15233f', far: '#1f3157', near: '#0c1730', ink: '#ffffff' },
};
// 어두운 화면에서 낮 하늘이 눈부시지 않게 쓰는 색
const DIM = {
  clear: { sky: '#2b4f6d', far: '#375f80', near: '#1b3449', ink: '#f2f6fa', light: true },
  part: { sky: '#304f68', far: '#3c5f7a', near: '#1e3547', ink: '#f2f6fa', light: true },
  cloud: { sky: '#3b4a55', far: '#485964', near: '#252f37', ink: '#f2f6fa', light: true },
  fog: { sky: '#444c51', far: '#525b61', near: '#2c3337', ink: '#f2f6fa', light: true },
  snow: { sky: '#3c4d5c', far: '#4b5e6e', near: '#263440', ink: '#f2f6fa', light: true },
};
const cloud = (x, y, size, color, move = '') => `<g class="${move}"><path transform="translate(${x} ${y}) scale(${size})" fill="${color}" d="M18 40a16 16 0 0 1 2-32 22 22 0 0 1 41-3 18 18 0 0 1 21 17 9 9 0 0 1-1 18z"/></g>`;
const FAR = 'M0 300V226h22v-16h26v28h18v-44h24v30h20v-18h30v34h16v-58h10v-12h8v12h10v46h20v-24h28v32h18v-52h24v40h22v-20h26v34h18v-46h22v30h28v72z';
const NEAR = 'M0 300v-38h30v-24h34v32h22v-46h32v38h26v-20h26v26h58v-8h40v22h30v-52h28v34h24v-22h40v58z';
const TOWER = '<g transform="translate(246 142) scale(.88)"><path fill="#e2583e" d="M14 0h2l1 34 4 40 7 46 14 62h-9l-11-38H8l-11 38h-9L2 120l7-46 4-40z"/><path fill="#fff" opacity=".9" d="M12 48h6l1 10h-8zM6 86h18l1 9H5z"/></g>';
const windows = [[36, 246], [46, 256], [92, 232], [104, 246], [98, 262], [150, 262], [162, 270], [286, 262], [318, 232], [328, 248], [322, 264], [372, 256], [380, 270]];

// 글자가 놓이는 왼쪽에는 비와 눈을 옅게 그립니다.
const faint = x => (x < 225 ? .18 : .6);

export function scene(code, night, dark) {
  const kind = kindOf(code);
  const look = night && !['rain', 'storm', 'snow'].includes(kind) ? LOOK.night : (dark && DIM[kind]) || LOOK[kind];
  const white = look === LOOK.night ? '#33466e' : kind === 'rain' ? '#73899a' : kind === 'storm' ? '#5a657f' : look === DIM[kind] ? '#8c9ba6' : '#ffffff';
  const parts = [];
  if (look === LOOK.night) {
    parts.push('<path transform="translate(-20 20)" fill="#ffe9a8" d="M322 84a26 26 0 1 0 22 36 21 21 0 0 1-22-36z"/>');
    for (const [x, y, r] of [[210, 60, 1.4], [252, 96, 1.1], [286, 52, 1.6], [366, 70, 1.2], [180, 104, 1], [354, 150, 1.3], [262, 142, 1]]) parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`);
  } else if (kind === 'clear' || kind === 'part') parts.push(`<circle cx="304" cy="136" r="33" fill="#ffe08a" opacity="${look === DIM[kind] ? .35 : .9}"/><circle cx="304" cy="136" r="24" fill="#ffc928"/>`);
  if (kind !== 'clear') parts.push(cloud(kind === 'part' ? 288 : 236, kind === 'part' ? 138 : 84, 1, white, 'drift'));
  if (!['clear', 'part'].includes(kind)) parts.push(cloud(330, 128, .7, white, 'drift slow'), cloud(176, 92, .55, white, 'drift slow'));
  parts.push(`<path fill="${look.far}" d="${FAR}"/>`, TOWER, `<path fill="${look.near}" d="${NEAR}"/>`);
  if (!look.light) for (const [x, y] of windows) parts.push(`<rect x="${x}" y="${y}" width="5" height="6" rx="1" fill="#ffd76a"/>`);
  if (kind === 'fog') parts.push('<path d="M0 210h390M0 236h390M0 262h390" stroke="#fff" stroke-width="12" opacity=".35"/>');
  if (kind === 'rain' || kind === 'storm') parts.push(`<g class="fall" stroke="#cfe6f5" stroke-width="1.700" stroke-linecap="round">${Array.from({ length: 30 }, (_, i) => { const x = (i * 71) % 400; const y = (i * 53) % 300; return `<path opacity="${faint(x)}" d="M${x} ${y}l-4 13M${x} ${y - 300}l-4 13"/>`; }).join('')}</g>`);
  if (kind === 'storm') parts.push('<path fill="#ffd400" d="M306 130l-16 30h12l-6 24 22-34h-13l9-20z"/>');
  if (kind === 'snow') parts.push(`<g class="fall slow" fill="#fff">${Array.from({ length: 30 }, (_, i) => { const x = (i * 83) % 390; const y = (i * 47) % 300; const r = 2 + (i % 3); return `<g opacity="${faint(x) + .2}"><circle cx="${x}" cy="${y}" r="${r}"/><circle cx="${x}" cy="${y - 300}" r="${r}"/></g>`; }).join('')}</g>`);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 390 300');
  svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = parts.join('');
  return { svg, sky: look.sky, ink: look.ink };
}

const SUN = '<circle cx="16" cy="16" r="6.5" fill="#ffb800"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.800 6.800l2.800 2.800M22.400 22.400l2.800 2.800M25.200 6.800l-2.800 2.800M9.600 22.400l-2.800 2.800" stroke="#ffb800" stroke-width="2.400" stroke-linecap="round"/>';
const PUFF = (y, color) => `<path transform="translate(0 ${y})" fill="${color}" d="M9 22a6 6 0 0 1 .5-12 8 8 0 0 1 15-1A6.600 6.600 0 0 1 24 22z"/>`;
const DROPS = '<path d="M11 24l-1.500 4M16.500 24L15 28M22 24l-1.500 4" stroke="#2f9be0" stroke-width="2.400" stroke-linecap="round"/>';
const ICONS = {
  clear: SUN,
  part: `<g transform="translate(5 -3) scale(.8)">${SUN}</g>${PUFF(5, 'var(--puff)')}`,
  cloud: PUFF(1, 'var(--puff)'),
  fog: `${PUFF(-3, 'var(--puff)')}<path d="M7 23h18M10 27.500h12" stroke="var(--puff)" stroke-width="2.400" stroke-linecap="round"/>`,
  rain: PUFF(-3, 'var(--puff)') + DROPS,
  storm: `${PUFF(-3, 'var(--puff)')}<path fill="#ffb800" d="M17 18l-5 7h4l-1 5 6-8h-4l2-4z"/>`,
  snow: `${PUFF(-3, 'var(--puff)')}<g fill="#6db7e8"><circle cx="11" cy="24" r="1.700"/><circle cx="16.500" cy="27.500" r="1.700"/><circle cx="22" cy="24" r="1.700"/></g>`,
  moon: '<path fill="#f2c230" d="M20 5a11.500 11.500 0 1 0 8 15A10 10 0 0 1 20 5z"/>',
};
export function skyIcon(code, night = false) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('class', 'sky-icon');
  svg.setAttribute('aria-hidden', 'true');
  const kind = kindOf(code);
  svg.innerHTML = ICONS[night && kind === 'clear' ? 'moon' : kind];
  return svg;
}
