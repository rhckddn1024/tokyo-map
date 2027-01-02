import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';

const KEY = 'local-test-session-key';
const WRANGLER = join(import.meta.dirname, '../node_modules/.bin/wrangler');
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };

let dir, server, base;
let log = '';

const freePort = () => new Promise(resolve => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tokyo-map-'));
  const vars = join(dir, 'vars');
  await writeFile(vars, `SESSION_KEY=${KEY}\n`);
  await promisify(execFile)(WRANGLER, ['d1', 'migrations', 'apply', 'tokyo-map', '--local', '--persist-to', dir], { env });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(WRANGLER, ['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0',
    '--persist-to', dir, '--env-file', vars], { env });
  server.stdout.on('data', chunk => { log += chunk; });
  server.stderr.on('data', chunk => { log += chunk; });
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${base}/api/me`).catch(() => null)) return people();
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`서버가 켜지지 않았습니다\n${log}`);
}, { timeout: 60_000 });

after(async () => {
  if (server && server.exitCode === null) {
    const closed = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await closed;
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});

const key = text => createHash('sha256').update(text).digest('hex');

async function call(method, path, body, cookie) {
  const response = await fetch(`${base}/api/${path}`, { method, headers: cookie ? { cookie } : {}, body: body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

// 가입 횟수 제한에 걸리지 않게 시험 계정은 IP를 바꿔 만듭니다.
let ip = 0;
async function person(name) {
  const login = `${name}_${randomUUID().slice(0, 8)}`;
  const response = await fetch(`${base}/api/signup`, {
    method: 'POST', headers: { 'cf-connecting-ip': `10.0.0.${++ip}` },
    body: JSON.stringify({ login, key: key(login), name, color: 1 }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const { user } = (await call('GET', 'me', null, cookie)).body;
  return { ...user, cookie, ...(await response.json()) };
}

let ann, bob, eve, grp, other;
async function people() {
  [ann, bob, eve] = [await person('ann'), await person('bob'), await person('eve')];
  grp = (await call('POST', 'groups', { name: '도쿄' }, ann.cookie)).body.id;
  other = (await call('POST', 'groups', { name: '다른 그룹' }, eve.cookie)).body.id;
  const { code } = (await call('GET', 'me', null, ann.cookie)).body.groups[0];
  assert.equal((await call('POST', 'join', { code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}` }, bob.cookie)).status, 200);
}

const draft = (changes = {}) => ({
  id: randomUUID(), date: '2027-01-10', start: '11:30', min: 60, title: '점심', place: 'p001', memo: '', ...changes,
});
const add = async changes => (await call('POST', `groups/${grp}/events`, draft(changes), ann.cookie)).body.event;
const plan = async () => (await call('GET', `groups/${grp}/plan`, null, bob.cookie)).body;

test('로그인하지 않으면 아무것도 볼 수 없다', async () => {
  for (const [method, path] of [['GET', 'me'], ['GET', `groups/${grp}/plan`], ['GET', 'notes'], ['GET', 'visits'], ['POST', 'logout'], ['DELETE', 'me']]) {
    assert.equal((await call(method, path)).status, 401, path);
    assert.equal((await call(method, path, null, `sid=${'0'.repeat(64)}`)).status, 401, path);
  }
});

test('아이디는 겹칠 수 없고, 비밀번호가 다르면 못 들어간다', async () => {
  const { login } = ann;
  const taken = await call('POST', 'signup', { login: login.toUpperCase(), key: key('x'), name: '남', color: 0 });
  assert.equal(taken.status, 409);
  const ok = await call('POST', 'login', { login, key: key(login) });
  assert.equal(ok.status, 200);
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(ok.headers.get('set-cookie').includes(part), part);
  const wrong = await call('POST', 'login', { login, key: key('wrong') });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.equal((await call('POST', 'login', { login: 'nobody_here', key: key('x') })).body.message, wrong.body.message);
  const statuses = [];
  for (let i = 0; i < 8; i++) statuses.push((await call('POST', 'login', { login, key: key('wrong') })).status);
  assert.ok(statuses.includes(429), statuses.join());
});

test('복구 코드로 비밀번호를 바꾸면 다른 기기는 로그아웃된다', async () => {
  const who = await person('dan');
  assert.equal((await call('POST', 'recover', { login: who.login, code: 'WRONGCODE123', key: key('new') })).status, 401);
  const done = await call('POST', 'recover', { login: who.login, code: who.recovery.toLowerCase(), key: key('new') });
  assert.equal(done.status, 200);
  assert.notEqual(done.body.recovery, who.recovery);
  assert.equal((await call('GET', 'me', null, who.cookie)).status, 401);
  assert.equal((await call('POST', 'login', { login: who.login, key: key('new') })).status, 200);
});

test('로그아웃하면 그 쿠키는 다시 쓸 수 없다', async () => {
  const who = await person('kim');
  assert.equal((await call('POST', 'logout', null, who.cookie)).status, 204);
  assert.equal((await call('GET', 'me', null, who.cookie)).status, 401);
});

test('초대 코드로 들어온 사람만 그룹이 보이고, 남의 그룹은 전부 404다', async () => {
  const { groups } = (await call('GET', 'me', null, bob.cookie)).body;
  assert.deepEqual(groups.map(group => group.id), [grp]);
  assert.deepEqual(groups[0].members.map(member => member.name), ['ann', 'bob']);
  assert.equal(JSON.stringify(groups).includes('login'), false);
  const id = randomUUID();
  for (const [method, path, body] of [
    ['GET', 'plan'], ['POST', 'events', draft()], ['PATCH', `events/${id}`, { rev: 1, title: 'x' }], ['GET', 'favs'], ['GET', 'visits?date=2027-01-10'],
    ['GET', 'posts'], ['PUT', `posts/${id}`, { body: 'x' }], ['DELETE', `posts/${id}`], ['PUT', `posts/${id}/like`, { on: true }],
    ['POST', `posts/${id}/comments`, { id, body: 'x' }], ['PATCH', 'share', { share: true }], ['DELETE', `members/${ann.id}`],
  ]) assert.equal((await call(method, `groups/${grp}/${path}`, body, eve.cookie)).status, 404, path);
  assert.equal((await call('POST', 'join', { code: 'ZZZZZZZZ' }, eve.cookie)).status, 404);
});

test('그룹 이름, 초대 코드, 내보내기는 만든 사람만 할 수 있다', async () => {
  const before = (await call('GET', 'me', null, ann.cookie)).body.groups[0].code;
  assert.equal((await call('PATCH', `groups/${grp}`, { name: 'x' }, bob.cookie)).status, 403);
  assert.equal((await call('DELETE', `groups/${grp}/members/${ann.id}`, null, bob.cookie)).status, 403);
  assert.equal((await call('PATCH', `groups/${grp}`, { name: '도쿄 여행', newCode: true }, ann.cookie)).status, 204);
  const group = (await call('GET', 'me', null, bob.cookie)).body.groups[0];
  assert.equal(group.name, '도쿄 여행');
  assert.notEqual(group.code, before);
  assert.equal((await call('POST', 'join', { code: before }, eve.cookie)).status, 404);
});

test('만든 사람이 나가면 다음 사람이 이어받고, 모두 나가면 사라진다', async () => {
  const [a, b] = [await person('a'), await person('b')];
  const { id } = (await call('POST', 'groups', { name: '둘' }, a.cookie)).body;
  const { code } = (await call('GET', 'me', null, a.cookie)).body.groups[0];
  await call('POST', 'join', { code }, b.cookie);
  assert.equal((await call('DELETE', 'me', null, a.cookie)).status, 204);
  assert.equal((await call('GET', 'me', null, a.cookie)).status, 401);
  assert.equal((await call('GET', 'me', null, b.cookie)).body.groups[0].owner, b.id);
  assert.equal((await call('DELETE', `groups/${id}/members/${b.id}`, null, b.cookie)).status, 204);
  assert.equal((await call('POST', 'join', { code }, eve.cookie)).status, 404);
});

test('찜은 같은 그룹 사람끼리 보인다', async () => {
  await call('PATCH', 'favs', { add: ['p001', 'p002', 'p001'] }, ann.cookie);
  await call('PATCH', 'favs', { add: ['p002', 'p003'], remove: ['p003'] }, bob.cookie);
  const { favs } = (await call('GET', `groups/${grp}/favs`, null, bob.cookie)).body;
  assert.deepEqual(favs.map(f => `${f.user === ann.id ? 'ann' : 'bob'} ${f.place}`).sort(), ['ann p001', 'ann p002', 'bob p002']);
  assert.deepEqual((await call('GET', 'me', null, bob.cookie)).body.favs, ['p002']);
  assert.equal((await call('PATCH', 'favs', { add: ['<b>'] }, ann.cookie)).status, 400);
});

test('개인 메모는 나만 보고 고칠 수 있다', async () => {
  const id = randomUUID();
  assert.equal((await call('PUT', `notes/${id}`, { body: '비밀' }, ann.cookie)).status, 204);
  assert.equal((await call('PUT', `notes/${id}`, { body: '비밀 2' }, ann.cookie)).status, 204);
  assert.deepEqual((await call('GET', 'notes', null, ann.cookie)).body.notes.map(note => note.body), ['비밀 2']);
  assert.deepEqual((await call('GET', 'notes', null, bob.cookie)).body.notes, []);
  assert.equal((await call('PUT', `notes/${id}`, { body: '바꿈' }, bob.cookie)).status, 404);
  assert.equal((await call('DELETE', `notes/${id}`, null, bob.cookie)).status, 404);
  assert.equal((await call('DELETE', `notes/${id}`, null, ann.cookie)).status, 204);
});

test('그룹 글은 모두 보고 댓글과 좋아요를 달지만, 쓴 사람만 고친다', async () => {
  const [id, comment] = [randomUUID(), randomUUID()];
  const path = `groups/${grp}/posts/${id}`;
  await call('PUT', path, { body: '우동 먹자' }, ann.cookie);
  assert.equal((await call('PUT', path, { body: '내가 고침' }, bob.cookie)).status, 404);
  assert.equal((await call('DELETE', path, null, bob.cookie)).status, 404);
  await call('PUT', `${path}/like`, { on: true }, bob.cookie);
  await call('PUT', `${path}/like`, { on: true }, bob.cookie);
  await call('POST', `${path}/comments`, { id: comment, body: '좋아' }, bob.cookie);
  const [post] = (await call('GET', `groups/${grp}/posts`, null, ann.cookie)).body.posts;
  assert.deepEqual([post.body, post.likes, post.liked, post.comments[0].body, post.comments[0].name], ['우동 먹자', 1, false, '좋아', 'bob']);
  assert.equal((await call('DELETE', `${path}/comments/${comment}`, null, ann.cookie)).status, 404);
  assert.equal((await call('PUT', `groups/${other}/posts/${id}/like`, { on: true }, eve.cookie)).status, 404);
  assert.equal((await call('DELETE', path, null, ann.cookie)).status, 204);
});

test('갔던 곳은 공개한 사람 것만, 숨긴 곳은 빼고 보인다', async () => {
  const [a, b] = [randomUUID(), randomUUID()];
  const start = '2026-12-30T15:30:00Z';
  const visit = { start, end: '2026-12-30T16:00:00Z', lat: 35.68481234, lng: 139.6976 };
  assert.equal((await call('PUT', `visits/${a}`, visit, ann.cookie)).status, 204);
  assert.equal((await call('PUT', `visits/${a}`, { ...visit, end: '2026-12-30T16:30:00Z' }, ann.cookie)).status, 204);
  await call('PUT', `visits/${a}`, visit, ann.cookie);
  await call('PUT', `visits/${b}`, { start, end: start, place: 'p001' }, ann.cookie);
  const mine = (await call('GET', 'visits?date=2026-12-31', null, ann.cookie)).body.visits;
  assert.equal(mine.length, 2);
  assert.equal(mine.find(v => v.id === a).end, '2026-12-30T16:30:00.000Z');
  assert.equal(mine.find(v => v.id === a).lat, 35.68481);

  const seen = async who => (await call('GET', `groups/${grp}/visits?date=2026-12-31`, null, who.cookie)).body.visits.map(v => v.id).sort();
  assert.deepEqual(await seen(bob), []);
  assert.deepEqual(await seen(ann), [a, b].sort());
  await call('PATCH', `groups/${grp}/share`, { share: true }, ann.cookie);
  assert.deepEqual(await seen(bob), [a, b].sort());
  await call('PATCH', `visits/${b}`, { hide: true }, ann.cookie);
  assert.deepEqual(await seen(bob), [a]);
  await call('PATCH', `groups/${grp}/share`, { share: false }, ann.cookie);
  assert.deepEqual(await seen(bob), []);

  assert.equal((await call('PATCH', `visits/${a}`, { hide: false }, bob.cookie)).status, 404);
  assert.equal((await call('PUT', `visits/${a}`, visit, bob.cookie)).status, 404);
  assert.equal((await call('PUT', `visits/${randomUUID()}`, { start: 'x', end: start }, ann.cookie)).status, 400);
  await call('DELETE', 'visits', null, ann.cookie);
  assert.deepEqual((await call('GET', 'visits?date=2026-12-31', null, ann.cookie)).body.visits, []);
});

test('추가한 일정이 그룹에 보이고, 바뀐 것이 없으면 204를 준다', async () => {
  const made = await call('POST', `groups/${grp}/events`, draft({ title: '  온천  ', start: null, place: null, by: 'x', rev: 999 }), ann.cookie);
  assert.equal(made.status, 201);
  assert.equal(made.headers.get('cache-control'), 'no-store');
  const { event } = made.body;
  assert.equal(event.title, '온천');
  assert.equal(event.by, ann.id);
  assert.equal(event.gone, false);
  const now = await plan();
  assert.equal(event.rev, now.rev);
  assert.deepEqual(now.events.find(e => e.id === event.id), event);
  assert.equal((await call('GET', `groups/${grp}/plan?rev=${now.rev}`, null, bob.cookie)).status, 204);
  assert.deepEqual((await call('GET', `groups/${other}/plan`, null, eve.cookie)).body.events, []);
  assert.equal((await call('PATCH', `groups/${other}/events/${event.id}`, { rev: event.rev, title: 'x' }, eve.cookie)).status, 404);
  assert.equal((await call('POST', `groups/${other}/events`, draft({ id: event.id }), eve.cookie)).status, 400);
});

test('같은 추가 요청을 두 번 보내도 일정은 하나다', async () => {
  const body = draft();
  await call('POST', `groups/${grp}/events`, body, ann.cookie);
  const again = await call('POST', `groups/${grp}/events`, { ...body, title: '다른 제목' }, ann.cookie);
  assert.equal(again.body.event.title, '점심');
  assert.equal((await plan()).events.filter(e => e.id === body.id).length, 1);
});

test('50건을 동시에 추가해도 모두 남는다', async () => {
  const drafts = Array.from({ length: 50 }, () => draft());
  await Promise.all(drafts.map((body, i) => call('POST', `groups/${grp}/events`, body, [ann, bob][i % 2].cookie)));
  const saved = (await plan()).events.filter(e => drafts.some(d => d.id === e.id));
  assert.equal(saved.length, 50);
  assert.equal(new Set(saved.map(e => e.rev)).size, 50);
});

test('같은 일정을 동시에 고치면 한 명만 저장된다', async () => {
  const event = await add();
  const results = await Promise.all([ann, bob, ann, bob, ann].map((who, i) =>
    call('PATCH', `groups/${grp}/events/${event.id}`, { rev: event.rev, title: `${i} 제목` }, who.cookie)));
  const winner = results.find(r => r.status === 200);
  assert.equal(results.filter(r => r.status === 409).length, 4);
  for (const loser of results.filter(r => r !== winner)) assert.deepEqual(loser.body.event, winner.body.event);
});

test('잘못된 값은 400으로 막는다', async () => {
  const bad = [
    { id: 'x' }, { date: '2027-01-06' }, { date: '2027-02-07' }, { date: '2027-01-32' }, { start: '24:00' }, { start: '9:00' },
    { min: 0 }, { min: 1441 }, { min: '60' }, { title: '   ' }, { title: 'a'.repeat(81) }, { place: '<b>' }, { memo: 'a'.repeat(501) },
  ];
  for (const changes of bad) {
    assert.equal((await call('POST', `groups/${grp}/events`, draft(changes), ann.cookie)).status, 400, JSON.stringify(changes).slice(0, 60));
  }
  const event = await add();
  for (const body of [{ title: 'x' }, { rev: event.rev }, { rev: event.rev, gone: 1 }, { rev: event.rev, date: '2027-03-01' }, []]) {
    assert.equal((await call('PATCH', `groups/${grp}/events/${event.id}`, body, ann.cookie)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('GET', 'nothing', null, ann.cookie)).status, 404);
});

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, ...Array(500).keys()].map(n => n & 255));
const upload = async (who, data = JPEG) => {
  const id = randomUUID();
  const response = await fetch(`${base}/api/photos/${id}`, { method: 'PUT', headers: { cookie: who.cookie }, body: data });
  return { id, status: response.status };
};
const see = async (who, id) => (await fetch(`${base}/api/photos/${id}`, { headers: who ? { cookie: who.cookie } : {} })).status;

test('내 메모 사진은 나만, 프로필과 글 사진은 같은 그룹만 본다', async () => {
  const [mine, face, shared] = [await upload(ann), await upload(ann), await upload(ann)];
  assert.equal(mine.status, 204);
  const place = { name: '육교 위', lat: 35.681234567, lng: 139.7 };
  const note = randomUUID();
  assert.equal((await call('PUT', `notes/${note}`, { body: '', photos: [mine.id], places: [place, { id: 'p001' }] }, ann.cookie)).status, 204);
  const saved = (await call('GET', 'notes', null, ann.cookie)).body.notes.find(item => item.id === note);
  assert.deepEqual([saved.photos, saved.places], [[mine.id], [{ ...place, lat: 35.68123 }, { id: 'p001' }]]);
  assert.equal((await call('PATCH', 'me', { photo: face.id }, ann.cookie)).status, 204);
  assert.equal((await call('PUT', `groups/${grp}/posts/${randomUUID()}`, { body: '사진', photos: [shared.id] }, ann.cookie)).status, 204);

  const response = await fetch(`${base}/api/photos/${mine.id}`, { headers: { cookie: ann.cookie } });
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), JPEG);
  assert.deepEqual([await see(bob, mine.id), await see(bob, face.id), await see(bob, shared.id)], [404, 200, 200]);
  assert.deepEqual([await see(eve, mine.id), await see(eve, face.id), await see(eve, shared.id), await see(null, face.id)], [404, 404, 404, 401]);
  const { groups } = (await call('GET', 'me', null, bob.cookie)).body;
  assert.equal(groups[0].members.find(member => member.id === ann.id).photo, face.id);
});

test('사진이 아닌 파일과 남의 사진은 붙일 수 없다', async () => {
  assert.equal((await upload(ann, new TextEncoder().encode('<svg onload=alert(1)>'))).status, 400);
  assert.equal((await upload(ann, new Uint8Array(900_001).fill(0xff))).status, 400);
  const { id } = await upload(ann);
  for (const path of [`notes/${randomUUID()}`, `groups/${grp}/posts/${randomUUID()}`]) {
    assert.equal((await call('PUT', path, { body: 'x', photos: [id] }, bob.cookie)).status, 400, path);
    assert.equal((await call('PUT', path, { body: ' ', photos: [], places: [] }, bob.cookie)).status, 400, path);
    assert.equal((await call('PUT', path, { body: 'x', places: [{ name: 'x', lat: 999, lng: 1 }] }, bob.cookie)).status, 400, path);
  }
  assert.equal((await call('PATCH', 'me', { photo: id }, bob.cookie)).status, 400);
});

test('후기와 게시물을 메모에 붙이고, 이상한 주소는 받지 않는다', async () => {
  const note = randomUUID();
  const clip = { kind: 'review', title: '상등카레', text: '맛있어요', from: '한국어 후기', url: 'https://example.com/a', place: 'p001' };
  assert.equal((await call('PUT', `notes/${note}`, { body: '', places: [{ ...clip, extra: 1 }] }, ann.cookie)).status, 204);
  assert.deepEqual((await call('GET', 'notes', null, ann.cookie)).body.notes.find(item => item.id === note).places, [clip]);
  for (const bad of [{ kind: 'x' }, { url: 'javascript:alert(1)' }, { url: 'http://example.com' }, { title: '', text: '' }, { place: 'x' }]) {
    assert.equal((await call('PUT', `notes/${note}`, { body: 'x', places: [{ ...clip, ...bad }] }, ann.cookie)).status, 400, JSON.stringify(bad));
  }
});

test('체크리스트는 그룹 사람 누구나 체크하고, 그룹 밖에서는 못 한다', async () => {
  const id = randomUUID();
  await call('PUT', `groups/${grp}/posts/${id}`, { body: '장보기\n☐ 우유\n☐ 푸딩' }, ann.cookie);
  const check = (who, body) => call('PUT', `groups/${grp}/posts/${id}/check`, body, who.cookie);
  const results = await Promise.all([check(bob, { line: 1, text: '우유', on: true }), check(ann, { line: 2, text: '푸딩', on: true })]);
  assert.deepEqual(results.map(result => result.status), [204, 204]);
  const body = async () => (await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body.posts.find(post => post.id === id).body;
  assert.equal(await body(), '장보기\n☑ 우유\n☑ 푸딩');
  assert.equal((await check(bob, { line: 1, text: '우유', on: false })).status, 204);
  assert.equal(await body(), '장보기\n☐ 우유\n☑ 푸딩');
  assert.equal((await check(bob, { line: 1, text: '없는 것', on: true })).status, 409);
  assert.equal((await check(eve, { line: 1, text: '우유', on: true })).status, 404);
});

test('조사 요청은 글 목록에 섞이지 않고, 밖에서는 요청한 사람을 알 수 없다', async () => {
  const id = randomUUID();
  const save = item => call('PUT', `groups/${grp}/posts/${id}`, { body: '', places: [{ kind: 'wanted', ...item }] }, ann.cookie);
  assert.equal((await save({ name: ' ' })).status, 400);
  assert.equal((await save({ name: '이치란 시부야점', hint: '시부야' })).status, 204);
  assert.ok(!(await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body.posts.some(post => post.id === id));
  const mine = (await call('GET', `groups/${grp}/wanted`, null, bob.cookie)).body.wanted.find(item => item.id === id);
  assert.deepEqual([mine.name, mine.hint, mine.user], ['이치란 시부야점', '시부야', ann.id]);
  assert.equal((await call('GET', `groups/${grp}/wanted`, null, eve.cookie)).status, 404);
  const open = (await call('GET', 'wanted')).body.wanted.find(item => item.id === id);
  assert.deepEqual(Object.keys(open).sort(), ['hint', 'id', 'made', 'name']);
});

test('투표는 그룹 사람만 하고, 글쓴이도 남의 표를 바꾸지 못한다', async () => {
  const [id, vote] = [randomUUID(), randomUUID()];
  const place = options => ({ kind: 'vote', id: vote, title: '점심', options });
  const save = places => call('PUT', `groups/${grp}/posts/${id}`, { body: '', places }, ann.cookie);
  assert.equal((await save([place([{ text: '라멘' }, { text: '초밥', users: [bob.id] }])])).status, 204);
  const options = async () => (await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body.posts.find(post => post.id === id).places[0].options;
  assert.deepEqual(await options(), [{ text: '라멘', users: [] }, { text: '초밥', users: [] }]);
  const pick = (who, text, on) => call('PUT', `groups/${grp}/posts/${id}/vote`, { vote, text, on }, who.cookie);
  await Promise.all([pick(ann, '라멘', true), pick(bob, '라멘', true), pick(bob, '초밥', true)]);
  await pick(bob, '초밥', false);
  assert.deepEqual((await options()).map(one => one.users.length), [2, 0]);
  assert.equal((await pick(eve, '라멘', true)).status, 404);
  assert.equal((await pick(bob, '피자', true)).status, 409);
  await save([place([{ text: '라멘', users: [] }, { text: '초밥', users: [ann.id] }, { text: '카레' }])]);
  assert.deepEqual((await options()).map(one => one.users.length), [2, 0, 0]);
  assert.equal((await save([place([{ text: '라멘' }])])).status, 400);
});

test('일정을 추가하면 그룹 글 목록에 소식이 뜨고, 지우면 빠진다', async () => {
  const event = await add({ title: '디즈니' });
  const list = async () => (await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body;
  const first = await list();
  const row = first.news.find(item => item.id === event.id);
  assert.deepEqual([row.user, row.title, row.date], [ann.id, '디즈니', event.date]);
  assert.ok(!first.posts.some(post => post.id === event.id));
  const { event: edited } = (await call('PATCH', `groups/${grp}/events/${event.id}`, { rev: event.rev, title: '디즈니시' }, bob.cookie)).body;
  const second = (await list()).news.find(item => item.id === event.id);
  assert.deepEqual([second.user, second.title, second.made], [ann.id, '디즈니시', row.made]);
  const changed = (await list()).news.filter(item => item.id === event.id).map(item => [item.type, item.user]);
  assert.deepEqual(changed, [['add', ann.id], ['edit', bob.id]]);
  await call('PATCH', `groups/${grp}/events/${event.id}`, { rev: edited.rev, gone: true }, bob.cookie);
  assert.deepEqual((await list()).news.filter(item => item.id === event.id).map(item => [item.type, item.user]), [['gone', bob.id]]);
  const quick = await add({ title: '오타' });
  await call('PATCH', `groups/${grp}/events/${quick.id}`, { rev: quick.rev, title: '고침' }, ann.cookie);
  assert.deepEqual((await list()).news.filter(item => item.id === quick.id).map(item => item.type), ['add']);
});

test('일정을 추가한 사람은 다른 사람이 고쳐도 그대로다', async () => {
  const event = await add({ place: null, lat: 35.68, lng: 139.7 });
  assert.deepEqual([event.owner, event.lat, event.lng], [ann.id, 35.68, 139.7]);
  const { event: edited } = (await call('PATCH', `groups/${grp}/events/${event.id}`, { rev: event.rev, place: 'p001', lat: null, lng: null }, bob.cookie)).body;
  assert.deepEqual([edited.owner, edited.by, edited.place, edited.lat], [ann.id, bob.id, 'p001', null]);
});

test('지도는 로그인 없이 열리고 서버 파일은 공개되지 않는다', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<!doctype html>/i);
  for (const path of ['/server/auth.js', '/wrangler.jsonc', '/data/places-source.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test('그룹 목록에서 신청하면 그룹 사람이 수락해야 들어온다', async () => {
  const [a, b, c] = [await person('host'), await person('guest'), await person('else')];
  const { id } = (await call('POST', 'groups', { name: '목록 시험' }, a.cookie)).body;
  const seen = (await call('GET', 'groups', null, b.cookie)).body.groups.find(group => group.id === id);
  assert.deepEqual([seen.name, seen.count, seen.asked, seen.code, seen.door], ['목록 시험', 1, false, undefined, 'ask']);
  assert.equal((await call('GET', 'groups', null, a.cookie)).body.groups.some(group => group.id === id), false);

  assert.equal((await call('POST', `groups/${id}/asks`, null, b.cookie)).body.joined, false);
  assert.equal((await call('GET', 'me', null, b.cookie)).body.groups.length, 0);
  assert.equal((await call('GET', `groups/${id}/posts`, null, b.cookie)).status, 404);
  assert.equal((await call('POST', `groups/${id}/members/${b.id}`, null, b.cookie)).status, 404);
  assert.equal((await call('POST', `groups/${id}/members/${b.id}`, null, c.cookie)).status, 404);
  assert.equal((await call('GET', 'me', null, a.cookie)).body.groups[0].asks[0].id, b.id);
  assert.equal((await call('POST', `groups/${id}/members/${c.id}`, null, a.cookie)).status, 404);
  assert.equal((await call('POST', `groups/${id}/members/${b.id}`, null, a.cookie)).status, 204);
  assert.equal((await call('GET', 'me', null, b.cookie)).body.groups[0].asks.length, 0);

  await call('POST', `groups/${id}/asks`, null, c.cookie);
  assert.equal((await call('DELETE', `groups/${id}/asks/${c.id}`, null, a.cookie)).status, 204);
  assert.equal((await call('GET', 'groups', null, c.cookie)).body.groups.find(group => group.id === id).asked, false);
  assert.equal((await call('PATCH', `groups/${id}`, { door: 'open' }, b.cookie)).status, 403);
  assert.equal((await call('PATCH', `groups/${id}`, { door: 'open' }, a.cookie)).status, 204);
  assert.equal((await call('POST', `groups/${id}/asks`, null, c.cookie)).body.joined, true);
  assert.equal((await call('GET', 'me', null, c.cookie)).body.groups.length, 1);
});

test('후기는 한 장소에 하나이고 같은 그룹 사람에게만 보인다', async () => {
  const [a, b, c] = [await person('ga'), await person('na'), await person('da')];
  const { id } = (await call('POST', 'groups', { name: '후기 시험' }, a.cookie)).body;
  await call('PATCH', `groups/${id}`, { door: 'open' }, a.cookie);
  await call('POST', `groups/${id}/asks`, null, b.cookie);
  const visit = randomUUID();
  await call('PUT', `visits/${visit}`, { start: '2026-12-31T03:00:00Z', end: '2026-12-31T04:00:00Z', lat: 35.68, lng: 139.7 }, a.cookie);
  assert.equal((await call('GET', 'visits?near=35.6803,139.7003,p001', null, a.cookie)).body.visits[0].id, visit);
  assert.equal((await call('GET', 'visits?near=35.69,139.7,p001', null, a.cookie)).body.visits.length, 0);

  const mine = randomUUID();
  assert.equal((await call('PUT', `reviews/${mine}`, { place: 'p001', stars: 4, body: '맛있다', visit }, a.cookie)).status, 204);
  assert.equal((await call('PUT', `reviews/${randomUUID()}`, { place: 'p001', stars: 5, body: '또 왔다' }, a.cookie)).status, 204);
  const { reviews } = (await call('GET', 'reviews', null, b.cookie)).body;
  assert.deepEqual(reviews.map(row => [row.stars, row.body, row.been, row.by.name]), [[5, '또 왔다', '2026-12-31', 'ga']]);
  assert.equal((await call('GET', 'reviews', null, c.cookie)).body.reviews.length, 0);
  assert.equal((await call('PUT', `reviews/${randomUUID()}`, { place: 'p001', stars: 4, visit }, b.cookie)).status, 404);
  for (const bad of [{ place: 'p001', stars: 0 }, { place: 'p001', stars: 4.5 }, { stars: 4 }, { place: 'x', stars: 4 }]) {
    assert.equal((await call('PUT', `reviews/${randomUUID()}`, bad, a.cookie)).status, 400);
  }
  await call('DELETE', `reviews/${reviews[0].id}`, null, b.cookie);
  assert.equal((await call('GET', 'reviews', null, a.cookie)).body.reviews.length, 1);
  await call('DELETE', `reviews/${reviews[0].id}`, null, a.cookie);
  assert.equal((await call('GET', 'reviews', null, a.cookie)).body.reviews.length, 0);
});

test('지금 위치는 켠 그룹에만 보이고, 끄면 바로 지워진다', async () => {
  const here = { lat: 35.69, lng: 139.7, acc: 20, battery: 55 };
  await call('PUT', 'here', here, bob.cookie);
  assert.deepEqual((await call('GET', `groups/${grp}/live`, null, ann.cookie)).body.people, []);
  assert.equal((await call('POST', `groups/${grp}/ring/${bob.id}`, null, ann.cookie)).status, 409);
  assert.equal((await call('PUT', 'live', { groups: [grp] }, bob.cookie)).status, 204);
  assert.equal((await call('PUT', 'live', { groups: [other] }, bob.cookie)).status, 404);
  await call('PUT', 'here', here, bob.cookie);
  const [seen] = (await call('GET', `groups/${grp}/live`, null, ann.cookie)).body.people;
  assert.equal(seen.user, bob.id);
  assert.equal(seen.lat, 35.69);
  assert.equal(seen.battery, 55);
  assert.equal((await call('GET', `groups/${grp}/live`, null, eve.cookie)).status, 404);

  assert.equal((await call('POST', `groups/${grp}/ring/${bob.id}`, null, eve.cookie)).status, 404);
  assert.equal((await call('POST', `groups/${grp}/ring/${bob.id}`, null, ann.cookie)).status, 200);
  assert.equal((await call('GET', 'ring', null, bob.cookie)).body.ring.by, ann.id);
  assert.equal((await call('PUT', 'here', here, bob.cookie)).body.ring.by, ann.id);
  await call('POST', 'ring/heard', null, bob.cookie);
  assert.equal((await call('GET', 'ring', null, bob.cookie)).body.ring, null);
  assert.ok((await call('GET', `groups/${grp}/live`, null, ann.cookie)).body.people[0].ring.heard);

  // 알람을 받는 방법은 받는 사람이 정합니다.
  assert.equal((await call('PUT', 'live/ring', { mode: 'loud' }, bob.cookie)).status, 400);
  await call('PUT', 'live/ring', { mode: 'shake' }, bob.cookie);
  await call('POST', `groups/${grp}/ring/${bob.id}`, null, ann.cookie);
  assert.equal((await call('GET', 'ring', null, bob.cookie)).body.ring.mode, 'shake');
  await call('PUT', 'live/ring', { mode: 'off' }, bob.cookie);
  assert.equal((await call('GET', 'ring', null, bob.cookie)).body.ring, null);
  assert.equal((await call('POST', `groups/${grp}/ring/${bob.id}`, null, ann.cookie)).body.error, 'mute');
  assert.equal((await call('GET', `groups/${grp}/live`, null, ann.cookie)).body.people[0].mute, true);
  assert.equal((await call('GET', 'live', null, bob.cookie)).body.mode, 'off');

  await call('PUT', 'live', { groups: [] }, bob.cookie);
  assert.deepEqual((await call('GET', `groups/${grp}/live`, null, ann.cookie)).body.people, []);
  assert.ok((await call('GET', 'notes', null, bob.cookie)).body.notes.every(note => !note.id.includes(':')));
});

test('다닌 길은 공개한 사람 것만 보이고 숨긴 곳 근처는 빠진다', async () => {
  const now = Math.floor(Date.now() / 1000);
  const date = new Date(now * 1000 + 9 * 36e5).toISOString().slice(0, 10);
  const from = Math.max(now - 3000, Math.floor(Date.parse(`${date}T00:00:00+09:00`) / 1000));
  const line = [[from, 35.69, 139.7], [from + 1, 35.70, 139.71], [from + 2, 35.71, 139.72]];
  const path = `groups/${grp}/trail/${bob.id}?date=${date}`;
  await call('PUT', 'here', { line }, bob.cookie);
  await call('PUT', 'here', { line: [...line, [now + 9e6, 1, 1], 'x'] }, bob.cookie);
  assert.equal((await call('GET', path, null, bob.cookie)).body.line.length, 3);
  await call('PATCH', `groups/${grp}/share`, { share: false }, bob.cookie);
  assert.equal((await call('GET', path, null, ann.cookie)).body.line.length, 0);
  await call('PATCH', `groups/${grp}/share`, { share: true }, bob.cookie);
  assert.equal((await call('GET', path, null, ann.cookie)).body.line.length, 3);
  const id = randomUUID();
  await call('PUT', `visits/${id}`, { start: new Date(from * 1000).toISOString(), end: new Date(from * 1000).toISOString(), lat: 35.70, lng: 139.71 }, bob.cookie);
  await call('PATCH', `visits/${id}`, { hide: true }, bob.cookie);
  assert.deepEqual((await call('GET', path, null, ann.cookie)).body.line.map(point => point[1]), [35.71]);
  assert.equal((await call('GET', path, null, bob.cookie)).body.line.length, 3);
  assert.equal((await call('GET', path, null, eve.cookie)).status, 404);
  await call('DELETE', 'visits', null, bob.cookie);
  assert.equal((await call('GET', path, null, bob.cookie)).body.line.length, 0);
});

test('알림 열쇠는 늘 같고, 모르는 주소로는 알림을 보내지 않는다', async () => {
  const { key } = (await call('GET', 'push', null, ann.cookie)).body;
  assert.equal(key.length, 87);
  assert.equal((await call('GET', 'push', null, bob.cookie)).body.key, key);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://example.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://fcm.googleapis.com:8443/x']) assert.equal((await call('PUT', 'push', { endpoint }, ann.cookie)).status, 400, endpoint);
  assert.equal((await call('PUT', 'push', { endpoint: 'https://web.push.apple.com/abc' }, ann.cookie)).status, 204);
  assert.equal((await call('DELETE', 'push', { endpoint: 'https://web.push.apple.com/abc' }, ann.cookie)).status, 204);
});

test('여행 코스는 글 목록과 섞이지 않고, 만든 사람만 고친다', async () => {
  const id = randomUUID();
  const course = { kind: 'course', title: '시모키타자와 산책', start: '10:00', stops: [{ id: 'p001', min: 60 }, { name: '공원', lat: 35.66, lng: 139.66, min: 30, at: '13:00', note: '돗자리' }] };
  const save = (item, who = ann) => call('PUT', `groups/${grp}/posts/${id}`, { body: '', places: [item] }, who.cookie);
  for (const bad of [{ title: '' }, { start: '25:00' }, { stops: [] }, { stops: [{ id: 'p001', min: 0 }] }, { stops: [{ name: '공원', min: 30 }] }]) assert.equal((await save({ ...course, ...bad })).status, 400);
  assert.equal((await save(course)).status, 204);
  assert.ok(!(await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body.posts.some(post => post.id === id));
  const seen = (await call('GET', `groups/${grp}/courses`, null, bob.cookie)).body.courses.find(item => item.id === id);
  assert.deepEqual([seen.title, seen.user, seen.stops.length, seen.stops[1].at], ['시모키타자와 산책', ann.id, 2, '13:00']);
  assert.equal((await save({ ...course, title: '바꾸기' }, bob)).status, 404);
  assert.equal((await call('GET', `groups/${grp}/courses`, null, eve.cookie)).status, 404);
});

test('짧은 주소는 구글 것만 열어 준다', async () => {
  assert.equal((await call('GET', `link?url=${encodeURIComponent('https://maps.app.goo.gl/x')}`)).status, 401);
  for (const url of ['https://example.com/', 'http://maps.app.goo.gl/x', 'https://maps.app.goo.gl.evil.com/x', 'https://maps.app.goo.gl:444/x', 'x']) assert.equal((await call('GET', `link?url=${encodeURIComponent(url)}`, null, ann.cookie)).status, 400, url);
});

test('일정 사진은 그룹 사람만 보고, 각자 자기 사진만 바꾼다', async () => {
  const event = await add();
  const [mine, other] = [(await upload(ann)).id, (await upload(bob)).id];
  const put = (who, photos, id = event.id) => call('PUT', `groups/${grp}/events/${id}/photos`, { photos }, who.cookie);
  assert.equal(await see(bob, mine), 404);
  assert.equal((await put(ann, [mine])).status, 204);
  assert.equal((await put(bob, [mine])).status, 400);
  assert.equal((await put(eve, [])).status, 404);
  assert.equal((await put(ann, [mine], randomUUID())).status, 404);
  assert.equal((await put(bob, [other])).status, 204);
  assert.equal(await see(bob, mine), 200);
  assert.equal(await see(eve, mine), 404);
  const now = await plan();
  assert.deepEqual(now.shots[event.id], [{ id: mine, user: ann.id }, { id: other, user: bob.id }]);
  assert.equal(now.events.find(one => one.id === event.id).rev, event.rev);
  assert.ok(!(await call('GET', `groups/${grp}/posts`, null, bob.cookie)).body.posts.some(post => post.photos.includes(mine)));
  assert.equal((await put(ann, [])).status, 204);
  assert.deepEqual((await plan()).shots[event.id], [{ id: other, user: bob.id }]);
  assert.equal(await see(bob, mine), 404);
});

test('시계는 한 번 쓰는 코드로 연결하고, 시계 열쇠로는 시계용 주소만 읽는다', async () => {
  const kim = await person('kim');
  const team = (await call('POST', 'groups', { name: '시계' }, kim.cookie)).body.id;
  const watch = (token, path = 'watch', method = 'GET') => fetch(`${base}/api/${path}`, { method, headers: { authorization: `Bearer ${token}` } });
  const link = async (code, from = '10.9.0.1') => {
    const response = await fetch(`${base}/api/watch/link`, { method: 'POST', headers: { 'cf-connecting-ip': from }, body: JSON.stringify({ code }) });
    return { status: response.status, body: await response.json() };
  };
  const home = { lat: 35.1, lng: 139.1 };
  assert.equal((await call('POST', 'watch/code', { home })).status, 401);
  assert.equal((await call('POST', 'watch/code', {}, kim.cookie)).status, 400);
  assert.equal((await call('PUT', 'watch/goal', { name: '우동 신', ...home }, kim.cookie)).body.error, 'unlinked');
  const { code } = (await call('POST', 'watch/code', { home }, kim.cookie)).body;
  assert.match(code, /^\d{8}$/);
  assert.equal((await link('12')).body.error, 'invalid');
  assert.deepEqual([(await link(code === '00000000' ? '00000001' : '00000000')).status], [404]);
  const linked = await link(`${code.slice(0, 4)} ${code.slice(4)}`);
  assert.equal(linked.status, 201);
  assert.equal((await link(code)).body.error, 'code');
  assert.equal((await call('GET', 'me', null, kim.cookie)).body.watch, true);

  const { token } = linked.body;
  for (const [method, path] of [['GET', 'me'], ['GET', 'notes'], ['DELETE', 'watch/link'], ['PUT', 'watch/goal'], ['GET', `groups/${team}/plan`]]) assert.equal((await watch(token, path, method)).status, 401, path);
  assert.equal((await fetch(`${base}/api/watch`, { headers: { cookie: kim.cookie } })).status, 401);

  await call('PATCH', 'favs', { add: ['p001', 'p999999'] }, kim.cookie);
  for (const changes of [{ start: '18:00', title: '직접 적은 일정', place: null }, { start: null, title: '지도에서 고른 곳', place: null, lat: 35.7, lng: 139.7 }, { title: '점심' }]) await call('POST', `groups/${team}/events`, draft(changes), kim.cookie);
  assert.equal((await call('PUT', 'watch/goal', { name: '우동 신', lat: 35.68648, lng: 139.697 }, kim.cookie)).status, 204);
  assert.equal((await call('PUT', 'watch/home', { lat: 35.2, lng: 139.2 }, kim.cookie)).status, 204);
  const seen = await (await watch(token, 'watch?date=2027-01-10')).json();
  const udon = [35.68648, 139.697];
  assert.ok(Math.abs(seen.goal.sent - Date.now()) < 6e4);
  delete seen.goal.sent;
  assert.deepEqual(seen, {
    date: '2027-01-10', home: [35.2, 139.2], goal: { name: '우동 신', at: udon },
    plan: [{ name: '점심', at: udon, start: '11:30' }, { name: '직접 적은 일정', at: null, start: '18:00' }, { name: '지도에서 고른 곳', at: [35.7, 139.7], start: null }],
    favs: [['p001', '우동 신', udon, 'food']],
  });
  assert.equal((await (await watch(token)).json()).date, new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
  assert.deepEqual((await call('GET', 'notes', null, kim.cookie)).body.notes, []);

  assert.equal((await call('DELETE', 'watch/link', null, kim.cookie)).status, 204);
  const cut = await watch(token);
  assert.deepEqual([cut.status, (await cut.json()).error], [401, 'unlinked']);
  assert.equal((await call('PUT', 'watch/home', home, kim.cookie)).status, 409);

  const late = (await call('POST', 'watch/code', { home }, kim.cookie)).body.code;
  await promisify(execFile)(WRANGLER, ['d1', 'execute', 'tokyo-map', '--local', '--persist-to', dir, '--command', "UPDATE notes SET at = '2026-01-01' WHERE id LIKE 'watchcode:%'"], { env });
  const expired = await link(late, '10.9.0.2');
  assert.deepEqual([expired.status, expired.body.error], [410, 'expired']);

  // 비밀번호를 바꾸면 시계 연결도 끊깁니다.
  const again = (await link((await call('POST', 'watch/code', { home }, kim.cookie)).body.code, '10.9.0.3')).body.token;
  assert.equal((await watch(again)).status, 200);
  assert.equal((await call('POST', 'recover', { login: kim.login, code: kim.recovery, key: key('new') })).status, 200);
  assert.equal((await watch(again)).status, 401);
});
