import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { makeSession, readSession } from '../server/auth.js';

const PEOPLE = ['dad', 'mom', 'first', 'second', 'third'];
const CODE = 'local-test-code';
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
  await writeFile(vars, `FAMILY_CODE=${CODE}\nSESSION_KEY=${KEY}\n`);
  await promisify(execFile)(WRANGLER, ['d1', 'migrations', 'apply', 'tokyo-map', '--local', '--persist-to', dir], { env });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(WRANGLER, ['dev', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0',
    '--persist-to', dir, '--env-file', vars], { env });
  server.stdout.on('data', chunk => { log += chunk; });
  server.stderr.on('data', chunk => { log += chunk; });
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${base}/api/plan`).catch(() => null)) return;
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

async function call(method, path, body, who = 'mom') {
  const headers = who ? { cookie: `sid=${await makeSession(who, KEY)}` } : {};
  const response = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

const draft = (changes = {}) => ({
  id: crypto.randomUUID(), date: '2027-01-10', start: '11:30', min: 60, title: '점심', place: 'p001', memo: '', ...changes,
});
const add = async changes => (await call('POST', '/api/events', draft(changes))).body.event;
const plan = async () => (await call('GET', '/api/plan')).body;

test('로그인하지 않으면 일정을 보거나 고칠 수 없다', async () => {
  for (const [method, path, body] of [
    ['GET', '/api/plan'], ['POST', '/api/events', draft()], ['PATCH', '/api/events/x', { rev: 1, title: 'x' }], ['POST', '/api/logout'],
  ]) {
    const result = await call(method, path, body, null);
    assert.equal(result.status, 401, `${method} ${path}`);
    assert.equal(result.body.error, 'login');
  }
});

test('서명이 틀리거나 만료된 쿠키는 받지 않는다', async () => {
  const good = await makeSession('mom', KEY);
  assert.equal(await readSession(good, KEY), 'mom');
  assert.equal(await readSession(good.replace('mom', 'dad'), KEY), null);
  assert.equal(await readSession(good, 'other-key'), null);
  assert.equal(await readSession(await makeSession('aunt', KEY), KEY), null);
  assert.equal(await readSession(good, KEY, Date.now() + 91 * 24 * 60 * 60 * 1000), null);
});

test('가족 코드로 로그인하고, 여러 번 시도하면 막는다', async () => {
  const ok = await call('POST', '/api/login', { code: CODE, who: 'first' }, null);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { who: 'first' });
  const cookie = ok.headers.get('set-cookie');
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=7776000']) assert.ok(cookie.includes(part), part);
  const me = await fetch(`${base}/api/plan`, { headers: { cookie: cookie.split(';')[0] } });
  assert.equal((await me.json()).who, 'first');

  const wrong = await call('POST', '/api/login', { code: 'wrong', who: 'first' }, null);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.equal((await call('POST', '/api/login', { code: CODE, who: 'aunt' }, null)).status, 400);

  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await call('POST', '/api/login', { code: 'wrong', who: 'mom' }, null)).status);
  assert.ok(statuses.includes(429), statuses.join());
});

test('로그아웃하면 쿠키를 지운다', async () => {
  const result = await call('POST', '/api/logout');
  assert.equal(result.status, 204);
  assert.match(result.headers.get('set-cookie'), /^sid=; Max-Age=0;/);
});

test('추가한 일정이 보이고, 바뀐 것이 없으면 204를 준다', async () => {
  const made = await call('POST', '/api/events', draft({ title: '  온천  ', start: null, place: null, by: 'dad', rev: 999 }));
  assert.equal(made.status, 201);
  assert.equal(made.headers.get('cache-control'), 'no-store');
  const { event } = made.body;
  assert.equal(event.title, '온천');
  assert.equal(event.by, 'mom');
  assert.equal(event.gone, false);
  const now = await plan();
  assert.equal(event.rev, now.rev);
  assert.deepEqual(now.events.find(e => e.id === event.id), event);
  assert.equal((await call('GET', `/api/plan?rev=${now.rev}`)).status, 204);
  assert.equal((await call('GET', `/api/plan?rev=${now.rev - 1}`)).status, 200);
});

test('같은 추가 요청을 두 번 보내도 일정은 하나다', async () => {
  const body = draft();
  await call('POST', '/api/events', body);
  const again = await call('POST', '/api/events', { ...body, title: '다른 제목' });
  assert.equal(again.status, 201);
  assert.equal(again.body.event.title, '점심');
  assert.equal((await plan()).events.filter(e => e.id === body.id).length, 1);
});

test('50건을 동시에 추가해도 모두 남는다', async () => {
  const drafts = Array.from({ length: 50 }, () => draft());
  await Promise.all(drafts.map((body, i) => call('POST', '/api/events', body, PEOPLE[i % 5])));
  const { events } = await plan();
  const saved = events.filter(e => drafts.some(d => d.id === e.id));
  assert.equal(saved.length, 50);
  assert.equal(new Set(saved.map(e => e.rev)).size, 50);
});

test('같은 일정을 동시에 고치면 한 명만 저장된다', async () => {
  const event = await add();
  const results = await Promise.all(PEOPLE.map(who =>
    call('PATCH', `/api/events/${event.id}`, { rev: event.rev, title: `${who} 제목` }, who)));
  const winners = results.filter(r => r.status === 200);
  const losers = results.filter(r => r.status === 409);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 4);
  for (const loser of losers) {
    assert.equal(loser.body.error, 'conflict');
    assert.deepEqual(loser.body.event, winners[0].body.event);
  }
});

test('보낸 칸만 바뀌고, 지운 일정은 되돌릴 수 있다', async () => {
  const event = await add({ memo: '예약함' });
  const url = `/api/events/${event.id}`;
  const gone = (await call('PATCH', url, { rev: event.rev, gone: true }, 'dad')).body.event;
  assert.equal(gone.gone, true);
  assert.equal(gone.memo, '예약함');
  assert.equal(gone.by, 'dad');
  const back = (await call('PATCH', url, { rev: gone.rev, gone: false, start: null })).body.event;
  assert.equal(back.gone, false);
  assert.equal(back.start, null);
  assert.equal(back.title, event.title);
});

test('잘못된 값은 400으로 막는다', async () => {
  const bad = [
    { id: 'x' }, { date: '2027-01-06' }, { date: '2027-02-07' }, { date: '2027-01-32' }, { start: '24:00' }, { start: '9:00' },
    { min: 0 }, { min: 1441 }, { min: '60' }, { title: '   ' }, { title: 'a'.repeat(81) }, { place: '<b>' }, { memo: 'a'.repeat(501) },
  ];
  for (const changes of bad) {
    const result = await call('POST', '/api/events', draft(changes));
    assert.equal(result.status, 400, JSON.stringify(changes).slice(0, 60));
    assert.equal(result.body.error, 'invalid');
  }
  const event = await add();
  for (const body of [{ title: 'x' }, { rev: event.rev }, { rev: event.rev, gone: 1 }, { rev: event.rev, date: '2027-03-01' }, []]) {
    assert.equal((await call('PATCH', `/api/events/${event.id}`, body)).status, 400, JSON.stringify(body));
  }
});

test('없는 일정과 주소는 404다', async () => {
  assert.equal((await call('PATCH', `/api/events/${crypto.randomUUID()}`, { rev: 1, title: 'x' })).status, 404);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
});

test('지도는 로그인 없이 열리고 서버 파일은 공개되지 않는다', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<!doctype html>/i);
  for (const path of ['/server/auth.js', '/wrangler.jsonc', '/data/places-source.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});
