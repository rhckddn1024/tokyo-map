// 도쿄 날씨 예보. Open-Meteo에서 받고 세 시간 동안 다시 씁니다. 받지 못하면 아무것도 보여 주지 않습니다.
const KEY = 'stay-weather';
const KEEP = 3 * 36e5;
const WORDS = [[0, '맑음'], [1, '대체로 맑음'], [2, '구름 조금'], [3, '흐림'], [48, '안개'], [57, '이슬비'], [67, '비'], [77, '눈'], [82, '소나기'], [86, '눈'], [99, '뇌우']];
let days = {};
let asked = 0;
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved) [days, asked] = [saved.days, saved.at];
} catch { /* 저장된 값이 없으면 새로 받습니다. */ }

export function weatherText(date) {
  const day = days[date];
  if (!day) return '';
  const [code, high, low, rain] = day;
  const word = WORDS.find(([max]) => code <= max)?.[1] ?? '';
  return [word, `최저 ${low}°, 최고 ${high}°`, rain !== null && rain >= 20 && `강수 확률 ${rain}%`].filter(Boolean).join(', ');
}

export async function loadWeather(onDone) {
  if (Date.now() - asked < KEEP) return;
  asked = Date.now();
  try {
    const response = await fetch('https://api.open-meteo.com/v1/forecast?latitude=35.685&longitude=139.7&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=16');
    const { daily } = await response.json();
    days = Object.fromEntries(daily.time.map((date, i) => [date, [daily.weather_code[i], Math.round(daily.temperature_2m_max[i]), Math.round(daily.temperature_2m_min[i]), daily.precipitation_probability_max[i] ?? null]]));
    localStorage.setItem(KEY, JSON.stringify({ days, at: asked }));
    onDone();
  } catch { asked = 0; }
}
