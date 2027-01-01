// 도쿄 날씨 예보. Open-Meteo에서 받고 한 시간 동안 다시 씁니다. 받지 못하면 저장해 둔 예보를 보여 줍니다.
const KEY = 'stay-weather-2';
const KEEP = 36e5;
const WORDS = [[0, '맑음'], [1, '대체로 맑음'], [2, '구름 조금'], [3, '흐림'], [48, '안개'], [57, '이슬비'], [67, '비'], [77, '눈'], [82, '소나기'], [86, '눈'], [99, '뇌우']];
const HOURS = [6, 9, 12, 15, 18, 21];
let days = {};
let asked = 0;
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved) [days, asked] = [saved.days, saved.at];
} catch { /* 저장된 값이 없으면 새로 받습니다. */ }

export const wordOf = code => WORDS.find(([max]) => code <= max)?.[1] ?? '';
// { code, high, low, rain, hours: [[시, 기온, 날씨, 강수 확률], …] }
export const weatherOn = date => days[date] ?? null;
export const weatherDays = () => Object.keys(days).sort();

export function weatherText(date) {
  const day = days[date];
  if (!day) return '';
  return [wordOf(day.code), `최저 ${day.low}°, 최고 ${day.high}°`, day.rain !== null && day.rain >= 20 && `강수 확률 ${day.rain}%`].filter(Boolean).join(', ');
}

export async function loadWeather(onDone) {
  if (Date.now() - asked < KEEP) return;
  asked = Date.now();
  try {
    const response = await fetch('https://api.open-meteo.com/v1/forecast?latitude=35.685&longitude=139.7&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=temperature_2m,weather_code,precipitation_probability&timezone=Asia%2FTokyo&forecast_days=16');
    const { daily, hourly } = await response.json();
    const next = Object.fromEntries(daily.time.map((date, i) => [date, { code: daily.weather_code[i], high: Math.round(daily.temperature_2m_max[i]), low: Math.round(daily.temperature_2m_min[i]), rain: daily.precipitation_probability_max[i] ?? null, hours: [] }]));
    hourly.time.forEach((time, i) => {
      const hour = Number(time.slice(11, 13));
      if (HOURS.includes(hour) && hourly.temperature_2m[i] !== null) next[time.slice(0, 10)]?.hours.push([hour, Math.round(hourly.temperature_2m[i]), hourly.weather_code[i], hourly.precipitation_probability[i] ?? 0]);
    });
    days = next;
    localStorage.setItem(KEY, JSON.stringify({ days, at: asked }));
    onDone();
  } catch { asked = 0; }
}
