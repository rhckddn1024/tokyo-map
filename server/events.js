import { Fail, empty, invalid, json, readBody } from './http.js';

const FIRST_DAY = '2027-01-07';
const LAST_DAY = '2027-02-06';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const realDate = text => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
};

const checks = {
  date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || !realDate(value)
      || value < FIRST_DAY || value > LAST_DAY) throw invalid('여행 기간 안의 날짜를 골라 주세요');
    return value;
  },
  start(value) {
    if (value === null) return null;
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalid('시작 시각을 확인해 주세요');
    return value;
  },
  min(value) {
    if (!Number.isInteger(value) || value < 5 || value > 1440) throw invalid('소요 시간은 5분부터 24시간까지예요');
    return value;
  },
  title(value) {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 80) throw invalid('제목은 1~80자로 적어 주세요');
    return title;
  },
  place(value) {
    if (value === null) return null;
    if (typeof value !== 'string' || !/^p\d{3,6}$/.test(value)) throw invalid('장소를 다시 골라 주세요');
    return value;
  },
  memo(value) {
    if (typeof value !== 'string' || value.length > 500) throw invalid('메모는 500자까지 적을 수 있어요');
    return value;
  },
  gone(value) {
    if (typeof value !== 'boolean') throw invalid('삭제 여부를 확인해 주세요');
    return value ? 1 : 0;
  },
};

const toEvent = row => ({ ...row, gone: row.gone === 1 });
const bump = db => db.prepare('UPDATE meta SET rev = rev + 1 WHERE id = 1');
const find = (db, id) => db.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();

export async function listPlan(request, env, who) {
  const [meta, events] = await env.DB.batch([
    env.DB.prepare('SELECT rev FROM meta WHERE id = 1'),
    env.DB.prepare('SELECT * FROM events ORDER BY date, start IS NULL, start, id'),
  ]);
  const { rev } = meta.results[0];
  if (new URL(request.url).searchParams.get('rev') === String(rev)) return empty();
  return json({ who, rev, events: events.results.map(toEvent) });
}

export async function addEvent(request, env, who) {
  const body = await readBody(request);
  if (typeof body.id !== 'string' || !UUID.test(body.id)) throw invalid('일정을 다시 추가해 주세요');
  const event = {
    date: checks.date(body.date),
    start: checks.start(body.start ?? null),
    min: checks.min(body.min),
    title: checks.title(body.title),
    place: checks.place(body.place ?? null),
    memo: checks.memo(body.memo ?? ''),
  };
  await env.DB.batch([
    bump(env.DB),
    env.DB.prepare(`
      INSERT INTO events (id, date, start, min, title, place, memo, gone, rev, by, at)
      SELECT ?, ?, ?, ?, ?, ?, ?, 0, rev, ?, ? FROM meta WHERE id = 1
      ON CONFLICT (id) DO NOTHING
    `).bind(body.id, event.date, event.start, event.min, event.title, event.place, event.memo, who, new Date().toISOString()),
  ]);
  return json({ event: toEvent(await find(env.DB, body.id)) }, 201);
}

export async function editEvent(request, env, who, id) {
  const body = await readBody(request);
  if (!Number.isInteger(body.rev)) throw invalid('일정을 새로 불러와 주세요');
  const fields = Object.keys(checks).filter(name => body[name] !== undefined);
  if (!fields.length) throw invalid('바꿀 내용이 없어요');
  const values = fields.map(name => checks[name](body[name]));

  const [, updated] = await env.DB.batch([
    bump(env.DB),
    env.DB.prepare(`
      UPDATE events
      SET ${fields.map(name => `${name} = ?`).join(', ')}, by = ?, at = ?, rev = (SELECT rev FROM meta WHERE id = 1)
      WHERE id = ? AND rev = ?
      RETURNING *
    `).bind(...values, who, new Date().toISOString(), id, body.rev),
  ]);
  if (updated.results.length) return json({ event: toEvent(updated.results[0]) });

  const latest = await find(env.DB, id);
  if (!latest) throw new Fail(404, 'missing', '일정을 찾지 못했어요');
  throw new Fail(409, 'conflict', '다른 사람이 먼저 고쳤어요', { event: toEvent(latest) });
}
