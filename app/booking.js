/* 예약 방법: 인터넷 예약 페이지, 전화번호와 일본어로 할 말, 대신 전화해 주는 앱.
   예약 주소와 전화번호는 data/booking.py와 data/phones.json에서 옵니다. 소리로 읽는 문장은 data/voice_lines.py와 같아야 합니다. */
import { alertLine, button, dateText, el, field, fill, icon, link, openSheet, shift, showToast, today } from './ui.js';

const SITES = [['tablecheck', '테이블체크'], ['hotpepper', '핫페퍼'], ['tabelog', '타베로그'], ['ikyu', '잇큐 레스토랑'], ['jalan', '자란넷'], ['asoview', '아소뷰'], ['toreta', '토레타']];
const siteOf = url => `${SITES.find(([key]) => new URL(url).hostname.includes(key))?.[1] ?? '공식 예약'} 페이지가 열려요.`;
const outside = (className, url, ...children) => Object.assign(link(className, url, ...children), { target: '_blank', rel: 'noopener' });
const webOf = place => place.bk?.[0] || '';
const kindOf = place => place.bk?.[2] ?? '';
const callUrl = tel => `tel:+81${tel.replace(/\D/g, '').slice(1)}`;

/* 소리 나는 대로 적은 한글 */
const DAYS = '쓰이타치 후쓰카 밋카 욧카 이쓰카 무이카 나노카 요카 고코노카 도카 주이치니치 주니니치 주산니치 주욧카 주고니치 주로쿠니치 주시치니치 주하치니치 주쿠니치 하쓰카 니주이치니치 니주니니치 니주산니치 니주욧카 니주고니치 니주로쿠니치 니주시치니치 니주하치니치 니주쿠니치 산주니치 산주이치니치'.split(' ');
const HOURS = '_ 이치지 니지 산지 요지 고지 로쿠지 시치지 하치지 구지 주지 주이치지 주니지'.split(' ');
const PEOPLE = '_ 히토리 후타리 산닌 요닌 고닌 로쿠닌 나나닌 하치닌 규닌 주닌'.split(' ');
export function whenLines(date, start, many) {
  const [month, day] = date.split('-').slice(1).map(Number);
  const [hour, minute] = start.split(':').map(Number);
  const [part, sound, twelve] = hour < 12 ? ['午前', '고젠', hour] : hour === 12 ? ['お昼の', '오히루노', 12] : ['午後', '고고', hour - 12];
  const half = minute === 30;
  return [
    [`${month}月${day}日の`, `${month === 1 ? '이치가쓰' : '니가쓰'} ${DAYS[day - 1]}노`],
    [`${part}${twelve}時${half ? '半' : ''}に`, `${sound} ${HOURS[twelve]}${half ? '한' : ''}니`],
    [`${many}人です`, `${PEOPLE[many]}데스`],
  ];
}
export const TIMES = Array.from({ length: 22 }, (_, i) => `${11 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`);
export const BEFORE = [['예약하고 싶어요', 'すみません、予約をお願いします', '스미마셍, 요야쿠오 오네가이시마스'], ['일본어를 잘 못해요', '日本語があまり話せません', '니혼고가 아마리 하나세마셍']];
export const AFTER = [['그 시간에 자리가 있나요?', 'その時間は空いていますか', '소노 지칸와 아이테이마스카'], ['몇 시면 자리가 있나요?', '何時なら空いていますか', '난지나라 아이테이마스카'],
  ['취소하면 수수료가 있나요?', 'キャンセル料はかかりますか', '캰세루료와 가카리마스카'], ['다시 한번 천천히 말해 주세요', 'もう一度ゆっくりお願いします', '모 이치도 윳쿠리 오네가이시마스'], ['잘 부탁드려요, 감사합니다', 'よろしくお願いします、ありがとうございました', '요로시쿠 오네가이시마스, 아리가토 고자이마시타']];
const HEAR = [['자리가 없어요', '満席です', '만세키데스'], ['알겠습니다', 'かしこまりました', '가시코마리마시타'], ['이름과 전화번호를 알려 주세요', 'お名前とお電話番号をお願いします', '오나마에토 오덴와반고오 오네가이시마스'], ['잠시만 기다려 주세요', '少々お待ちください', '쇼쇼 오마치쿠다사이']];

function phrase([ko, ja, sound], read = ja) {
  const line = el('li', '', el('span', '', el('b', '', ko), Object.assign(el('span', 'book-ja', ja), { lang: 'ja' }), el('small', '', sound)));
  if (!read) return line;
  const play = button('sq', '', () => window.app.speak(read));
  play.setAttribute('aria-label', `${ko} 소리로 듣기`);
  play.append(icon('sound'));
  line.append(play);
  return line;
}

/* 장소 화면에 들어가는 예약 안내 */
export function bookBox(place, needs, when) {
  const web = webOf(place);
  const more = text => button(web ? 'text' : 'btn wide book-go', text, () => openBooking(place, when));
  const tip = text => text && el('p', 'book-tip', text);
  if (web) return el('div', 'book-box', outside('btn key wide book-go', web, icon('calendar'), '인터넷으로 예약'), tip([siteOf(web), place.bk[1]].filter(Boolean).join(' ')), more(place.tel ? '전화번호와 예약 방법' : '예약 방법'));
  if (kindOf(place) === 'no') return el('div', 'book-box', tip(place.bk[1]));
  if (kindOf(place) === 'call') return el('div', 'book-box', more('전화로 예약하기'), tip(place.bk[1]));
  if (!needs && place.c !== 'food') return null;
  return el('div', 'book-box', more(place.tel ? '전화로 예약하기' : '예약 방법 보기'), tip(place.tel && '인터넷 예약 페이지는 찾지 못했어요. 예약을 받는지 전화로 물어보세요.'));
}

const PICKLE = /iPhone|iPad/.test(navigator.userAgent) ? 'https://apps.apple.com/app/id6795790129' : 'https://play.google.com/store/apps/details?id=com.pickle.client';
const pick = (options, value) => {
  const node = el('select', 'input');
  for (const [key, text] of options) node.append(Object.assign(el('option', '', text), { value: key, selected: key === value }));
  return node;
};

export function openBooking(place, when = {}) {
  const dialog = openSheet();
  const web = webOf(place);
  const days = [];
  for (let day = today() > '2027-01-07' ? today() : '2027-01-07'; day <= '2027-02-04'; day = shift(day, 1)) days.push([day, dateText(day)]);
  const date = pick(days, when.date);
  const start = pick(TIMES.map(time => [time, time]), TIMES.find(time => time >= (when.start ?? '18:00')) ?? '18:00');
  const many = pick(Array.from({ length: 10 }, (_, i) => [String(i + 1), `${i + 1}명`]), String(when.many ?? 5));
  const parts = [];

  if (web) parts.push(el('section', 'book-way', el('h3', '', '인터넷으로 예약'), el('p', 'sub', [siteOf(web), place.bk[1]].filter(Boolean).join(' ')),
    el('ul', 'book-tips', el('li', '', '이름은 여권에 적힌 영문으로 넣으세요.'), el('li', '', '전화번호에 나라를 고르는 칸이 있으면 한국(+82)을 고르고 맨 앞의 0을 빼세요.'), el('li', '', '예약 확인 메일이 왔는지 보고, 화면을 캡처해서 일정에 사진으로 넣어 두세요.')),
    outside('btn key wide', web, '예약 페이지 열기')));

  const talk = el('ul', 'book-talk');
  const draw = () => {
    const lines = whenLines(date.value, start.value, many.value);
    const [, month, day] = date.value.split('-').map(Number);
    talk.replaceChildren(...BEFORE.map(line => phrase(line)),
      phrase([`${month}월 ${day}일 ${start.value}에 ${many.value}명이에요`, lines.map(line => line[0]).join(''), lines.map(line => line[1]).join(' ')], lines.map(line => line[0])),
      ...AFTER.map(line => phrase(line)));
  };
  for (const node of [date, start, many]) node.addEventListener('change', draw);
  draw();
  const find = () => outside('btn wide', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.j || place.k} ${place.a || ''}`.trim())}`, '구글 지도에서 전화번호 찾기');
  parts.push(el('section', 'book-way', el('h3', '', '전화로 예약'),
    kindOf(place) === 'call' && el('p', 'sub', place.bk[1]),
    place.h && el('p', 'sub', `영업시간 ${place.h}`),
    place.tel ? outside('btn wide', callUrl(place.tel), icon('phone'), `${place.tel}로 전화하기`) : find(),
    el('p', 'sub', '한국 휴대폰으로 걸면 로밍 통화료가 나와요.'),
    el('div', 'pair', field('날짜', date), field('시각', start)), field('인원', many),
    el('h4', '', '할 말'), window.app.voiceBar(), talk, el('h4', '', '가게에서 자주 하는 말'), el('ul', 'book-talk', ...HEAR.map(line => phrase(line, '')))));

  const alert = alertLine();
  const letter = () => {
    const [, month, day] = date.value.split('-').map(Number);
    return ['도쿄에 있는 가게 예약을 부탁해.', `가게: ${place.j || place.k} (${place.k})`, place.a && `주소: ${place.a}`, place.tel && `전화: ${place.tel}`, `날짜: 2027년 ${month}월 ${day}일, 일본 시간 ${start.value}`, `인원: ${many.value}명`, web && `예약 페이지: ${web}`,
      '인터넷으로 예약이 안 되면 가게에 일본어로 전화해 줘. 그 시간이 안 되면 바로 예약하지 말고 가능한 시간부터 알려 줘. 예약금이나 취소 수수료가 있으면 먼저 물어봐 줘. 예약이 되면 예약 번호와 확인 화면을 보내 줘.'].filter(Boolean).join('\n');
  };
  const ask = button('btn wide', '부탁할 글 복사하고 피클 열기', async () => {
    try { await navigator.clipboard.writeText(letter()); } catch { alert.textContent = '복사하지 못했어요. 다시 눌러 주세요'; return; }
    showToast('복사했어요. 피클 대화창에 붙여 넣어 주세요');
    Object.assign(link('', PICKLE), { target: '_blank', rel: 'noopener' }).click();
  });
  parts.push(el('section', 'book-way', el('h3', '', '직접 전화하기 어려울 때'), el('p', 'sub', 'AI 앱 피클이 일본어로 대신 전화해 줘요. 위에서 고른 날짜와 인원으로 부탁할 글을 만들어요.'), ask, alert));
  fill(dialog, `${place.k} 예약`, () => dialog.close(), ...parts);
}
