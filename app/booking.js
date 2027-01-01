/* 예약 방법: 인터넷 예약 페이지, 전화번호, 대신 예약해 주는 앱. 주소와 전화번호는 data/booking.py와 data/phones.json에서 옵니다. */
import { alertLine, button, dateText, el, field, fill, icon, link, openSheet, shift, showToast, today } from './ui.js';

const SITES = [['tablecheck', '테이블체크'], ['hotpepper', '핫페퍼'], ['tabelog', '타베로그'], ['ikyu', '잇큐 레스토랑'], ['jalan', '자란넷'], ['asoview', '아소뷰'], ['toreta', '토레타']];
const siteOf = url => `${SITES.find(([key]) => new URL(url).hostname.includes(key))?.[1] ?? '공식 예약'} 페이지가 열려요.`;
const outside = (className, url, ...children) => Object.assign(link(className, url, ...children), { target: '_blank', rel: 'noopener' });
const webOf = place => place.bk?.[0] || '';
const callUrl = tel => `tel:+81${tel.replace(/\D/g, '').slice(1)}`;
// 타베로그 가게 페이지. 후기 주소에서 가게 주소만 남깁니다.
const tabelogOf = place => place.tb ?? place.l.map(row => row[2] || row[3]).find(url => url?.includes('tabelog.com'))?.match(/^.*\/\d{8}\//)?.[0];

/* 장소 화면에 들어가는 예약 안내. 인터넷 예약, 전화, 피클 순서로 보여 줍니다. */
export function bookBox(place, needs, when) {
  const web = webOf(place);
  const note = place.bk?.[1];
  const kind = place.bk?.[2] ?? '';
  const tip = text => text && el('p', 'book-tip', text);
  if (kind === 'no') return el('div', 'book-box', tip(note));
  if (!web && !kind && !needs && place.c !== 'food') return null;
  const tabelog = !web && !kind && tabelogOf(place);
  return el('div', 'book-box',
    web && outside('btn key wide book-go', web, icon('calendar'), '인터넷으로 예약'),
    web && tip([siteOf(web), note].filter(Boolean).join(' ')),
    tabelog && outside('btn wide book-go', tabelog, icon('calendar'), '타베로그에서 예약 확인'),
    tabelog && tip('예약 달력이 보이면 날짜, 시각, 인원을 골라서 예약해요. 한국어 페이지는 1인 440엔 수수료가 있어요. 달력이 없으면 타베로그로는 예약할 수 없는 곳이에요.'),
    kind === 'call' && tip(note),
    el('div', 'book-two', place.tel && outside('btn', callUrl(place.tel), icon('phone'), place.tel), button('btn', '피클에 예약 부탁', () => openPickle(place, when))));
}

/* AI 비서 앱 피클에 보낼 글. 공개된 연동 방법이 없어서 글을 복사하고 앱을 엽니다. */
const PICKLE = /iPhone|iPad/.test(navigator.userAgent) ? 'https://apps.apple.com/app/id6795790129' : 'https://play.google.com/store/apps/details?id=com.pickle.client';
const pick = (options, value) => {
  const node = el('select', 'input');
  for (const [key, text] of options) node.append(Object.assign(el('option', '', text), { value: key, selected: key === value }));
  return node;
};

const TIMES = Array.from({ length: 26 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function openPickle(place, when = {}) {
  const dialog = openSheet();
  const days = [];
  for (let day = today() > '2027-01-07' ? today() : '2027-01-07'; day <= '2027-02-04'; day = shift(day, 1)) days.push([day, dateText(day)]);
  const date = pick(days, when.date);
  const start = pick(TIMES.map(time => [time, time]), TIMES.find(time => time >= (when.start ?? '18:00')) ?? '18:00');
  const many = pick(Array.from({ length: 10 }, (_, i) => [String(i + 1), `${i + 1}명`]), String(when.many ?? 5));
  const text = Object.assign(el('textarea', 'input area pickle-text'), { rows: 9 });
  const write = () => {
    const [, month, day] = date.value.split('-').map(Number);
    text.value = ['도쿄에 있는 가게 예약을 부탁해.', `가게: ${place.j || place.k} (${place.k})`, place.a && `주소: ${place.a}`, place.tel && `전화: ${place.tel}`, `날짜: 2027년 ${month}월 ${day}일, 일본 시간 ${start.value}`, `인원: ${many.value}명`, webOf(place) && `예약 페이지: ${webOf(place)}`,
      '인터넷으로 예약이 안 되면 가게에 일본어로 전화해 줘. 그 시간이 안 되면 바로 예약하지 말고 가능한 시간부터 알려 줘. 예약금이나 취소 수수료가 있으면 먼저 물어봐 줘. 예약이 되면 예약 번호와 확인 화면을 보내 줘.'].filter(Boolean).join('\n');
  };
  for (const node of [date, start, many]) node.addEventListener('change', write);
  write();
  const alert = alertLine();
  const go = button('btn key wide', '복사하고 피클 열기', async () => {
    try { await navigator.clipboard.writeText(text.value); } catch { text.select(); if (!document.execCommand('copy')) { alert.textContent = '복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요'; return; } }
    showToast('복사했어요. 피클 대화창에 붙여 넣어 주세요');
    dialog.close();
    Object.assign(link('', PICKLE), { target: '_blank', rel: 'noopener' }).click();
  });
  fill(dialog, '피클에 예약 부탁', () => dialog.close(), el('p', 'sub', '일본어로 대신 전화해 주는 AI 앱이에요. 아래 글을 피클 대화창에 붙여 넣으면 돼요.'),
    el('div', 'pair', field('날짜', date), field('시각', start)), field('인원', many), field('보낼 글', text), alert, go);
}
