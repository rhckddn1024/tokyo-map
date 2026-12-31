// 미리보기 전용. 서버 대신 이 브라우저에 일정을 저장해서 캘린더를 눌러 볼 수 있게 한다.
// 실제 앱(app/)에는 넣지 않는다.
(() => {
  const KEY = 'preview-plan';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
  let db = { who: null, rev: 0, events: [], ...load() };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
  const reply = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const path = typeof input === 'string' ? input : input.url;
    if (!path.startsWith('/api/')) return real(input, init);
    const [name, query] = path.slice(5).split('?');
    const body = init.body ? JSON.parse(init.body) : {};
    if (name === 'login') { db.who = body.who; save(); return reply(200, { who: db.who }); }
    if (name === 'logout') { db.who = null; save(); return reply(204); }
    if (!db.who) return reply(401, { error: 'login', message: '로그인이 필요해요' });
    if (name === 'plan') return new URLSearchParams(query).get('rev') === String(db.rev) ? reply(204) : reply(200, db);
    const stamp = { by: db.who, at: new Date().toISOString(), rev: db.rev + 1 };
    if (name === 'events') {
      const event = { place: null, memo: '', gone: false, ...body, ...stamp };
      db.events.push(event); db.rev = event.rev; save();
      return reply(201, { event });
    }
    const event = db.events.find(e => e.id === name.split('/')[1]);
    if (!event) return reply(404, { error: 'missing', message: '일정을 찾지 못했어요' });
    if (body.rev !== event.rev) return reply(409, { error: 'conflict', message: '다른 사람이 먼저 고쳤어요', event });
    Object.assign(event, body, stamp); db.rev = event.rev; save();
    return reply(200, { event });
  };
})();
