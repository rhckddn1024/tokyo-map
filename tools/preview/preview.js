// 미리보기 전용. 서버 대신 이 브라우저에 저장해서 그룹, 메모, 캘린더를 눌러 볼 수 있게 한다.
// 실제 앱(app/)에는 넣지 않는다. 구성원과 글은 모두 지어낸 예시다.
(() => {
  const KEY = 'preview-3';
  const ago = min => new Date(Date.now() - min * 6e4).toISOString();
  const pad = n => String(n).padStart(2, '0');
  const dayOf = at => { const d = new Date(new Date(at).getTime() + 9 * 36e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const shown = dayOf(Date.now());
  const at = time => new Date(`${shown}T${time}:00+09:00`).toISOString();
  const uuid = () => crypto.randomUUID();
  const sample = () => {
    const users = [{ id: 'me', login: 'example', name: '나', color: 2 }, { id: 'a', name: '지우', color: 0 }, { id: 'b', name: '서준', color: 3 }, { id: 'c', name: '하린', color: 5 }];
    const visit = (user, start, end, place, more) => ({ id: uuid(), user, date: shown, start: at(start), end: at(end), lat: null, lng: null, place, name: '', hide: false, ...more });
    let turn = 0;
    const event = (date, start, min, title, place, memo = '') => ({ id: uuid(), date, start, min, title, place, memo, lat: null, lng: null, gone: false, rev: 1, owner: ['a', 'me', 'b', 'c'][turn++ % 4], by: 'a', at: ago(300) });
    return {
      in: true, users,
      favs: { me: ['p001', 'p003'], a: ['p001', 'p012', 'p030'], b: ['p030', 'p045'], c: ['p003', 'p060', 'p001'] },
      groups: [{ id: 'g1', name: '예시 그룹', code: 'EXMP2027', owner: 'me', rev: 1, members: [['me', false], ['a', true], ['b', true], ['c', false]], events: [
        event('2027-01-08', '18:00', 60, '고노카미 제작소', 'p003'), event('2027-01-08', '12:00', 60, '우동 신', 'p001', '11시 반까지 가서 번호표 받기'),
        event('2027-01-10', '09:30', 120, '도초지', null), event('2027-01-10', null, 60, '슈퍼에서 장보기', null),
        event('2027-01-14', '18:00', 120, '저녁 약속', null)] }],
      visits: [visit('me', '11:40', '12:35', 'p002'), visit('me', '14:10', '15:00', 'p003'),
        visit('a', '10:05', '11:20', 'p012'), visit('a', '12:00', '12:50', 'p030'), visit('a', '15:30', '17:10', 'p045'),
        visit('b', '13:20', '14:40', 'p060')],
      notes: [{ id: uuid(), body: '살 것\n콘택트렌즈, 곤약젤리, 선물용 과자', photos: [], places: [{ id: 'p003' }], at: ago(130) }],
      posts: [
        { id: uuid(), grp: 'g1', user: 'a', body: '금요일 저녁에 이자카야 갈 사람?\n7시로 예약하려고 하는데 5명 넘으면 자리를 나눠 앉아야 한대요.', photos: [], places: [], made: ago(50), at: ago(50), likes: ['b', 'c'], comments: [{ id: uuid(), user: 'b', body: '나 갈래', made: ago(41) }, { id: uuid(), user: 'c', body: '나는 8시부터 돼', made: ago(22) }] },
        { id: uuid(), grp: 'g1', user: 'b', body: '우동 신은 오픈 30분 전에 가도 줄이 있었어요. 번호표 뽑고 근처 카페에서 기다리는 게 나아요.', photos: [], places: [{ id: 'p001' }], made: ago(1500), at: ago(1500), likes: ['me', 'a'], comments: [] }],
    };
  };
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)) ?? sample(); } catch { db = sample(); }
  for (const visit of db.visits) if (visit.user !== 'me') visit.date = shown; // 언제 열어도 오늘 기록처럼 보이게
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* 저장이 막힌 곳에서는 새로 열 때 처음으로 돌아간다. */ } };
  const user = id => db.users.find(item => item.id === id) ?? { id, name: '나간 사람', color: 7 };
  const who = id => { const { name, color, photo } = user(id); return { user: id, name, color, photo }; };
  const group = id => db.groups.find(item => item.id === id);
  const showGroup = ({ events, rev, members, ...rest }) => ({ ...rest, members: members.map(([id, share]) => { const { name, color, photo } = user(id); return { id, name, color, photo, share }; }) });
  const inGroup = (item, id) => item.members.some(([member]) => member === id);
  const fail = (status, message, more) => { throw { status, body: { error: 'preview', message, ...more } }; };
  const code = () => Array.from({ length: 8 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
  const early = (a, b) => a.start < b.start ? -1 : 1;
  const post = (g, id) => db.posts.find(item => item.id === id && item.grp === g) ?? fail(404, '지워진 글이에요');

  const routes = {
    'POST signup': body => { db = { ...sample(), groups: [], visits: [], notes: [], posts: [], favs: { me: [] } }; Object.assign(user('me'), { login: body.login, name: body.name, color: body.color }); return { recovery: 'EXAM-PLE2-2027' }; },
    'POST login': () => { db.in = true; return { ok: true }; },
    'POST recover': () => { db.in = true; return { recovery: 'EXAM-PLE2-2027' }; },
    'POST logout': () => { db.in = false; },
    'GET me': () => ({ user: user('me'), favs: db.favs.me, groups: db.groups.filter(item => inGroup(item, 'me')).map(showGroup) }),
    'PATCH me': body => { Object.assign(user('me'), body); },
    'DELETE me': () => { db = { ...sample(), in: false }; },
    'PATCH favs': body => { db.favs.me = [...new Set([...db.favs.me, ...(body.add ?? [])])].filter(id => !body.remove?.includes(id)); },
    'POST groups': body => { const id = uuid(); db.groups.push({ id, name: body.name.trim(), code: code(), owner: 'me', rev: 0, members: [['me', false]], events: [] }); return { id }; },
    'POST join': body => { const found = db.groups.find(item => item.code === body.code.replace(/[^a-z0-9]/gi, '').toUpperCase()) ?? fail(404, '미리보기에서는 예시 그룹에만 들어갈 수 있어요'); if (!inGroup(found, 'me')) found.members.push(['me', false]); return { id: found.id }; },
    'PATCH groups/*': (body, g) => { if (body.name) group(g).name = body.name.trim(); else group(g).code = code(); return {}; },
    'PATCH groups/*/share': (body, g) => { group(g).members.find(([id]) => id === 'me')[1] = body.share; },
    'DELETE groups/*/members/*': (body, g, id) => { const item = group(g); item.members = item.members.filter(([member]) => member !== id); if (id === item.owner) item.owner = item.members[0]?.[0]; },
    'GET groups/*/favs': (body, g) => ({ favs: group(g).members.flatMap(([id]) => (db.favs[id] ?? []).map(place => ({ user: id, place }))) }),
    'GET groups/*/visits': (body, g, _, query) => ({ visits: db.visits.filter(v => v.date === query.get('date') && (v.user === 'me' || (!v.hide && group(g).members.some(([id, share]) => id === v.user && share)))).sort(early) }),
    'GET groups/*/plan': (body, g, _, query) => query.get('rev') === String(group(g).rev) ? undefined : { rev: group(g).rev, events: group(g).events },
    'POST groups/*/events': (body, g) => { const event = { place: null, lat: null, lng: null, start: null, memo: '', gone: false, ...body, owner: 'me', by: 'me', at: ago(0), rev: ++group(g).rev }; group(g).events.push(event); return { event }; },
    'PATCH groups/*/events/*': ({ rev, ...body }, g, id) => {
      const event = group(g).events.find(item => item.id === id) ?? fail(404, '일정을 찾지 못했어요');
      if (event.rev !== rev) fail(409, '다른 사람이 먼저 고쳤어요', { event });
      return { event: Object.assign(event, body, { by: 'me', at: ago(0), rev: ++group(g).rev }) };
    },
    'GET groups/*/posts': (body, g) => ({ posts: db.posts.filter(item => item.grp === g).map(({ grp, ...item }) => ({ ...item, ...who(item.user), likes: item.likes.length, liked: item.likes.includes('me'), comments: item.comments.map(line => ({ ...line, ...who(line.user) })) })) }),
    'PUT groups/*/posts/*': (body, g, id) => { const old = db.posts.find(item => item.id === id); if (old) Object.assign(old, { ...body, body: body.body.trim(), at: ago(0) }); else { const now = ago(0); db.posts.unshift({ id, grp: g, user: 'me', ...body, body: body.body.trim(), made: now, at: now, likes: [], comments: [] }); } },
    'DELETE groups/*/posts/*': (body, g, id) => { db.posts = db.posts.filter(item => item.id !== id); },
    'PUT groups/*/posts/*/like': (body, g, id) => { const item = post(g, id); item.likes = item.likes.filter(like => like !== 'me').concat(body.on ? 'me' : []); },
    'POST groups/*/posts/*/comments': (body, g, id) => { post(g, id).comments.push({ id: body.id, user: 'me', body: body.body.trim(), made: ago(0) }); },
    'DELETE groups/*/posts/*/comments/*': (body, g, id, query, line) => { const item = post(g, id); item.comments = item.comments.filter(c => c.id !== line); },
    'GET notes': () => ({ notes: db.notes }),
    'PUT notes/*': (body, id) => { db.notes = [{ id, ...body, body: body.body.trim(), at: ago(0) }, ...db.notes.filter(note => note.id !== id)]; },
    'DELETE notes/*': (body, id) => { db.notes = db.notes.filter(note => note.id !== id); },
    'PUT photos/*': (body, id) => { (db.photos ??= {})[id] = body; },
    'GET visits': (body, a, b, query) => ({ visits: db.visits.filter(v => v.user === 'me' && v.date === query.get('date')).sort(early) }),
    'DELETE visits': () => { db.visits = db.visits.filter(v => v.user !== 'me'); },
    'PUT visits/*': (body, id) => { const old = db.visits.find(v => v.id === id); if (old) old.end = body.end; else db.visits.push({ id, user: 'me', date: dayOf(body.start), lat: null, lng: null, place: null, name: '', hide: false, ...body }); },
    'PATCH visits/*': (body, id) => { Object.assign(db.visits.find(v => v.id === id) ?? {}, body); },
    'DELETE visits/*': (body, id) => { db.visits = db.visits.filter(v => v.id !== id); },
  };
  const table = Object.entries(routes).map(([key, run]) => { const [method, path] = key.split(' '); return { method, run, test: new RegExp(`^${path.replaceAll('*', '([^/]+)')}$`) }; });
  const free = new Set(['signup', 'login', 'recover', 'logout']);

  window.previewPhoto = id => db.photos?.[id] ?? '';
  const readFile = file => new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(file); });

  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return real(input, init);
    const [path, query] = url.slice(5).split('?');
    const reply = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (!db.in && !free.has(path)) return reply(401, { error: 'login', message: '로그인이 필요해요' });
    const sent = init.body instanceof Blob ? await readFile(init.body) : init.body ? JSON.parse(init.body) : {};
    for (const { method, run, test } of table) {
      const found = method === (init.method ?? 'GET') && test.exec(path);
      if (!found) continue;
      try {
        const body = run(sent, found[1], found[2], new URLSearchParams(query), found[3]);
        if (method !== 'GET') save();
        return reply(body === undefined ? 204 : 200, body);
      } catch (error) {
        if (error.status) return reply(error.status, error.body);
        throw error;
      }
    }
    return reply(404, { error: 'missing', message: '미리보기에서는 쓸 수 없어요' });
  };
})();
