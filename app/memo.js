import * as api from './api.js';
import { attachBox, clipCard, drawAttached, placeName } from './attach.js';
import { drawNoGroup, gate, group, groupSwitch, loadMe, me, onMe, pageHead, signedOut, person } from './me.js';
import { ago, alertLine, ask, button, dateText, el, face, fill, icon, iconButton, link, openSheet, run, segment, showToast } from './ui.js';

const root = document.getElementById('memo');
const POLL = 20_000;
let notes = null;
let posts = null;
let news = [];
let shared = null;
let writer = null;
let postsOf = null;
let problem = '';
let turn = 0;

const route = () => {
  const [, tab = '', id = ''] = /^#memo(?:\/([a-z]+))?(?:\/([\w-]+))?$/.exec(location.hash) ?? [];
  return { open: /^#memo(\/|$)/.test(location.hash), tab, id };
};
const go = hash => { location.hash = hash; };

function handle(error) {
  if (error.status === 401) {
    signedOut();
    notes = posts = null;
    draw();
  } else problem = error.message;
}

/* 체크리스트: 줄 앞에 ☐나 ☑를 붙여 글 안에 그대로 저장합니다. */
const CHECK_LINE = /^[☐☑] /;
const hasChecks = body => body.split('\n').some(line => CHECK_LINE.test(line));
const unmark = line => line.replace(CHECK_LINE, '');
function progress(body) {
  const lines = body.split('\n').filter(line => CHECK_LINE.test(line));
  return lines.length ? `${lines.filter(line => line[0] === '☑').length}/${lines.length} 완료` : '';
}
function drawChecks(body, onCheck) {
  return el('div', 'checks', ...body.split('\n').map((line, i) => {
    if (!CHECK_LINE.test(line)) return el('p', '', line);
    const box = Object.assign(el('input'), { type: 'checkbox', checked: line[0] === '☑' });
    box.addEventListener('change', async () => {
      try { await onCheck(i, unmark(line), box.checked); } catch (error) { box.checked = !box.checked; showToast(error.message); }
    });
    return el('label', 'check', box, el('span', '', unmark(line)));
  }));
}
const setLine = (body, i, on) => body.split('\n').map((line, at) => (at === i ? `${on ? '☑' : '☐'} ${unmark(line)}` : line)).join('\n');

const titleOf = ({ body, photos, places }) => unmark(body.split('\n', 1)[0]) || (places.length ? placeName(places[0]) : `사진 ${photos.length}장`);
// 지도에서 공유한 것이 있으면 새 글에 붙인 채로 시작합니다.
const blank = () => {
  const places = shared ? [shared] : [];
  shared = null;
  return { id: crypto.randomUUID(), body: '', photos: [], places, fresh: places.length > 0 };
};
const restOf = body => body.split('\n').slice(1).map(unmark).join(', ').replace(/(, )+/g, ', ').trim();

/* 글쓰기: 개인 메모와 그룹 글이 같은 화면을 씁니다. */
function drawWriter({ title, item, max, placeholder, hint, action, back, onSave, onDelete, extra, votes }) {
  const text = Object.assign(el('textarea', 'writer'), { value: item.body, maxLength: max, placeholder });
  const list = button('tool', '', () => {
    const start = text.value.lastIndexOf('\n', text.selectionStart - 1) + 1;
    const marked = CHECK_LINE.test(text.value.slice(start));
    text.setRangeText(marked ? '' : '☐ ', start, start + (marked ? 2 : 0), 'end');
    const stop = text.value.indexOf('\n', start);
    text.setSelectionRange(stop < 0 ? text.value.length : stop, stop < 0 ? text.value.length : stop);
    text.focus();
  });
  list.append(icon('check'), '체크리스트');
  // 체크 항목에서 줄을 바꾸면 다음 줄도 체크 항목이 되고, 빈 항목에서 바꾸면 목록이 끝납니다.
  text.addEventListener('input', event => {
    if (event.inputType !== 'insertLineBreak' && event.inputType !== 'insertParagraph') return;
    const at = text.selectionStart;
    const before = text.value.lastIndexOf('\n', at - 2) + 1;
    const line = text.value.slice(before, at - 1);
    if (/^[☐☑] ?$/.test(line)) text.setRangeText('', before, at, 'end');
    else if (CHECK_LINE.test(line)) text.setRangeText('☐ ', at, at, 'end');
  });
  const extras = attachBox(item, false, item.fresh);
  extras.tools.append(list);
  if (votes) {
    const vote = button('tool', '', extras.addVote);
    vote.append(icon('vote'), '투표');
    extras.tools.append(vote);
  }
  writer = { hash: location.hash, extras };
  const same = () => text.value.trim() === item.body && !extras.changed();
  const alert = alertLine();
  const save = button('btn key', action, async () => {
    if (same()) return go(back);
    if (extras.waiting()) { alert.textContent = '사진을 올리는 중이에요. 잠시만 기다려 주세요'; return; }
    await run(page, alert, () => onSave({ body: text.value, ...extras.value() }));
  });
  const page = el('div', 'write',
    el('header', 'head sub-head', iconButton('back', '돌아가기', () => {
      if (same()) go(back);
      else ask('쓰던 내용을 버릴까요?', '저장하지 않은 내용은 사라져요.', '버리기', async () => go(back));
    }), el('h1', '', title), save),
    text, extras.strip, alert, extras.tools,
    el('footer', 'write-foot', el('span', 'sub', icon(hint.icon), hint.text), extra, onDelete && button('text danger', '삭제', onDelete)));
  if (!item.body && !item.photos.length && !item.places.length) setTimeout(() => text.focus(), 50);
  return page;
}

/* 체크리스트가 있는 메모는 읽는 화면부터 엽니다. */
let saving = Promise.resolve();
function drawNoteView(note) {
  const count = el('small', 'sub', progress(note.body));
  const check = (i, line, on) => {
    note.body = setLine(note.body, i, on);
    count.textContent = progress(note.body);
    const value = { body: note.body, photos: note.photos, places: note.places };
    saving = saving.catch(() => {}).then(() => api.saveNote(note.id, value));
    return saving.catch(error => { note.body = setLine(note.body, i, !on); count.textContent = progress(note.body); throw error; });
  };
  return [el('header', 'head sub-head', iconButton('back', '목록으로', () => go('#memo')), el('h1', '', '메모'), count, link('text', `#memo/fix/${note.id}`, '고치기')),
    el('article', 'post', drawChecks(note.body, check), ...drawAttached(note))];
}

function drawNote(id) {
  const note = id === 'new' ? blank() : notes.find(item => item.id === id);
  if (!note) return drawMissing('메모를 찾지 못했어요', '#memo');
  return drawWriter({
    title: id === 'new' ? '새 메모' : '메모', item: note, max: 5000, placeholder: '첫 줄이 제목이 돼요',
    hint: { icon: 'lock', text: '나만 볼 수 있어요' }, action: '저장', back: id !== 'new' && hasChecks(note.body) ? `#memo/note/${id}` : '#memo',
    onSave: async value => {
      await api.saveNote(note.id, value);
      await loadNotes();
      go(hasChecks(value.body) ? `#memo/note/${note.id}` : '#memo');
    },
    extra: id !== 'new' && group() && button('text', '그룹에 올리기', () => ask(`${group().name}에 올릴까요?`, '그룹 사람들이 볼 수 있는 글로 하나 더 만들어요. 이 메모는 그대로 남아요.', '올리기', async () => {
      await api.savePost(group().id, crypto.randomUUID(), { body: note.body.slice(0, 2000), photos: note.photos, places: note.places });
      posts = null;
      go('#memo/group');
    })),
    onDelete: id !== 'new' && (() => ask('메모를 지울까요?', '지운 메모는 되돌릴 수 없어요.', '삭제', async () => {
      await api.deleteNote(note.id);
      notes = notes.filter(item => item !== note);
      go('#memo');
    })),
  });
}

function drawPostForm(id) {
  const post = id === 'new' ? blank() : posts.find(item => item.id === id && item.user === me.user.id);
  if (!post) return drawMissing('글을 찾지 못했어요', '#memo/group');
  const back = id === 'new' ? '#memo/group' : `#memo/post/${id}`;
  return drawWriter({
    title: id === 'new' ? '새 글' : '글 수정', item: post, max: 2000, votes: true, placeholder: '그룹 사람들과 나눌 이야기를 적어 보세요',
    hint: { icon: 'group', text: `${group().name} ${group().members.length}명이 볼 수 있어요` }, action: id === 'new' ? '올리기' : '저장', back,
    onSave: async value => {
      await api.savePost(group().id, post.id, value);
      await loadPosts();
      go(back);
    },
  });
}

const drawMissing = (text, back) => el('div', 'blank', el('h2', '', text), link('btn', back, '목록으로'));

/* 글이 여섯 개를 넘으면 위에 검색창을 붙입니다. 검색어는 화면을 다시 그려도 남습니다. */
const finding = { '': '', group: '' };
function searchable(rows, textOf, drawList) {
  const tab = route().tab === 'group' ? 'group' : '';
  if (rows.length <= 6) { finding[tab] = ''; return drawList(rows); }
  const box = Object.assign(el('input', 'input'), { type: 'search', placeholder: tab ? '글, 댓글, 일정 검색' : '메모 검색', value: finding[tab], autocomplete: 'off', enterKeyHint: 'search' });
  box.setAttribute('aria-label', box.placeholder);
  const pick = () => {
    const words = finding[tab].toLowerCase().split(/\s+/).filter(Boolean);
    const found = rows.filter(row => { const text = textOf(row).join(' ').toLowerCase(); return words.every(word => text.includes(word)); });
    return found.length ? drawList(found) : el('p', 'sub none', '검색 결과가 없어요. 다른 말로 검색해 보세요.');
  };
  let list = pick();
  box.addEventListener('input', () => { finding[tab] = box.value; const next = pick(); list.replaceWith(next); list = next; });
  return el('div', 'searchable', el('div', 'memo-find', box), list);
}

function drawNotes() {
  if (!notes) return loading();
  if (!notes.length) return el('div', 'blank', el('h2', '', '적어 둔 메모가 없어요'), el('p', 'sub', '예약 번호나 사고 싶은 물건을 적어 두세요. 다른 사람에게는 보이지 않아요.'));
  return searchable(notes, note => [note.body, ...note.places.flatMap(item => [placeName(item), item.text])], drawNoteList);
}

function drawNoteList(list) {
  return el('ul', 'notes', ...list.map(note => el('li', '', link('', `#memo/note/${note.id}`,
    el('span', '', el('b', '', titleOf(note)), restOf(note.body) && el('p', '', restOf(note.body)),
      note.places.length > 0 && note.body && el('small', 'at', icon(note.places[0].kind ? 'talk' : 'map'), el('span', '', placeName(note.places[0])), note.places.length > 1 && ` 외 ${note.places.length - 1}개`),
      el('small', '', [progress(note.body), ago(note.at)].filter(Boolean).join(', '))),
    note.photos.length > 0 && Object.assign(el('img'), { src: api.photoUrl(note.photos[0]), alt: '', loading: 'lazy' })))));
}

/* 한 사람이 쓴 글만 모아 보기. 내 메모는 내 화면에만 나옵니다. */
export function drawWritten(user) {
  const mine = user === me.user.id;
  if (!posts || (mine && !notes)) return [loading()];
  const list = posts.filter(post => post.user === user);
  if (!list.length && !(mine && notes.length)) return [el('div', 'blank', el('h2', '', mine ? '적어 둔 메모가 없어요' : '그룹에 쓴 글이 없어요'), mine && link('btn', '#memo/note/new', '새 메모 쓰기'))];
  return [
    mine && el('h2', 'part', '내 메모'), mine && (notes.length ? el('p', 'sub part-sub', '나만 볼 수 있어요.') : el('p', 'sub part-sub', '적어 둔 메모가 없어요.')), mine && notes.length > 0 && drawNoteList(notes),
    (mine || list.length > 0) && el('h2', 'part', '그룹에 쓴 글'), list.length ? drawPosts(list) : mine && el('p', 'sub part-sub', '그룹에 쓴 글이 없어요.'),
  ].filter(Boolean);
}
export async function loadWritten(user) {
  if (postsOf !== group()?.id) posts = null;
  await Promise.all([loadPosts(), user === me.user.id && loadNotes()]);
}

function likeButton(post) {
  const node = button('like', '', async () => {
    post.liked = !post.liked;
    post.likes += post.liked ? 1 : -1;
    paint();
    try {
      await api.likePost(group().id, post.id, post.liked);
    } catch (error) {
      post.liked = !post.liked;
      post.likes += post.liked ? 1 : -1;
      paint();
      showToast(error.message);
    }
  });
  const count = el('span');
  const paint = () => {
    node.setAttribute('aria-pressed', post.liked);
    node.setAttribute('aria-label', `좋아요 ${post.likes}개`);
    count.textContent = post.likes || '';
  };
  node.append(icon('heart'), count);
  paint();
  return node;
}

function drawVote(post, vote) {
  const box = el('div', 'clip vote');
  const draw = () => {
    const voters = new Set(vote.options.flatMap(one => one.users)).size;
    const top = Math.max(1, ...vote.options.map(one => one.users.length));
    box.replaceChildren(el('p', 'clip-by', icon('vote'), voters ? `투표, ${voters}명 참여` : '투표'), el('b', '', vote.title), ...vote.options.map(one => {
      const mine = one.users.includes(me.user.id);
      const node = button('vote-row', '', async () => {
        const before = one.users;
        one.users = mine ? before.filter(id => id !== me.user.id) : [...before, me.user.id];
        draw();
        try { await api.votePost(group().id, post.id, vote.id, one.text, !mine); } catch (error) { one.users = before; draw(); showToast(error.message); }
      });
      node.setAttribute('aria-pressed', mine);
      node.setAttribute('aria-label', `${one.text}, ${one.users.length}표`);
      node.style.setProperty('--part', `${(one.users.length / top) * 100}%`);
      node.append(el('span', 'vote-text', one.text), ...one.users.slice(0, 5).map(id => face(person(id), 'tiny')), el('span', 'vote-count', one.users.length ? String(one.users.length) : ''));
      return node;
    }));
  };
  draw();
  return box;
}

function drawPostBody(post, full) {
  const head = el('div', 'by', face(post), el('b', '', post.name), el('small', '', ago(post.made), post.at !== post.made && ' · 수정됨'));
  const body = hasChecks(post.body) ? drawChecks(post.body, async (i, line, on) => {
    await api.checkPost(group().id, post.id, i, line, on);
    post.body = setLine(post.body, i, on);
  }) : full ? el('p', 'post-text', post.body) : link('post-text', `#memo/post/${post.id}`, post.body);
  return [head, post.body && body, ...drawAttached(post, vote => drawVote(post, vote))];
}

/* 일정을 추가한 소식. 같은 사람이 한 시간 안에 이어서 넣은 일정은 한 줄로 묶습니다. */
const HOUR = 36e5;
function timeline() {
  const rows = [...posts.map(post => ({ made: post.made, post })), ...news.map(item => ({ made: item.made, items: [item] }))].sort((a, b) => (a.made < b.made ? 1 : -1));
  const list = [];
  for (const row of rows) {
    const last = list.at(-1);
    if (row.items && last?.items && last.items[0].user === row.items[0].user && last.items[0].type === row.items[0].type && new Date(last.items.at(-1).made) - new Date(row.made) < HOUR) last.items.push(...row.items);
    else list.push(row);
  }
  return list;
}
const DID = { add: '추가했어요', edit: '바꿨어요', gone: '지웠어요' };
function drawNews(items) {
  const [first] = items;
  const line = item => link(item.type === 'gone' ? 'spot gone' : 'spot', `#plan/${item.date}`, el('i', '', icon('calendar')),
    el('span', '', el('b', '', item.title), el('small', '', `${dateText(item.date)} ${item.start ?? '시간 미정'}`)), icon('next'));
  const days = [...items].sort((a, b) => (`${a.date}${a.start ?? '99'}` < `${b.date}${b.start ?? '99'}` ? -1 : 1));
  const rest = days.slice(3);
  const list = el('ul', 'spots', ...days.slice(0, 3).map(item => el('li', '', line(item))));
  const more = rest.length > 0 && button('text', `일정 ${rest.length}개 더 보기`, () => { list.append(...rest.map(item => el('li', '', line(item)))); more.remove(); });
  return el('li', 'news', el('div', 'by', face(first), el('p', '', el('b', '', first.name), `님이 일정${items.length > 1 ? ` ${items.length}개` : ''}을 ${DID[first.type]}`), el('small', '', ago(first.made))), list, more);
}

function drawFeed() {
  if (!posts) return loading();
  if (!posts.length && !news.length) return el('div', 'blank', el('h2', '', '첫 글을 올려 보세요'), el('p', 'sub', `${group().name} 사람들이 보고 댓글을 달 수 있어요.`));
  return searchable(timeline(), row => (row.items ? row.items.map(item => item.title) : [row.post.body, row.post.name, ...row.post.comments.map(item => item.body), ...row.post.places.flatMap(item => [placeName(item), item.text])]), list => el('ul', 'feed', ...list.map(({ post, items }) => (items ? drawNews(items) : drawRow(post)))));
}
const drawRow = post => el('li', '', ...drawPostBody(post),
  el('div', 'post-acts', likeButton(post), link('talk', `#memo/post/${post.id}`, icon('talk'), el('span', '', post.comments.length ? String(post.comments.length) : '댓글'))));
const drawPosts = list => el('ul', 'feed', ...list.map(drawRow));

function drawPost(id) {
  if (!posts) return [loading()];
  const post = posts.find(item => item.id === id);
  if (!post) return [drawMissing('지워진 글이에요', '#memo/group')];
  const alert = alertLine();
  const box = Object.assign(el('input', 'input'), { name: 'body', required: true, maxLength: 500, placeholder: '댓글 달기', autocomplete: 'off', enterKeyHint: 'send' });
  box.setAttribute('aria-label', '댓글');
  const send = el('button', 'sq send');
  send.type = 'submit';
  send.setAttribute('aria-label', '댓글 올리기');
  send.append(icon('send'));
  const form = el('form', 'reply', box, send);
  const comment = crypto.randomUUID();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    await run(form, alert, async () => {
      await api.addComment(group().id, post.id, comment, box.value);
      box.value = '';
      await loadPosts(true);
    });
  });
  const mine = post.user === me.user.id;
  return [
    el('header', 'head sub-head', iconButton('back', '목록으로', () => go('#memo/group')), el('h1', '', '글'),
      mine && link('text', `#memo/edit/${post.id}`, '수정'),
      mine && button('text danger', '삭제', () => ask('글을 지울까요?', '댓글도 함께 지워지고 되돌릴 수 없어요.', '삭제', async () => {
        await api.deletePost(group().id, post.id);
        posts = posts.filter(item => item !== post);
        go('#memo/group');
      }))),
    el('article', 'post', ...drawPostBody(post, true), el('div', 'post-acts', likeButton(post))),
    el('ul', 'replies', ...post.comments.map(item => el('li', '', face(item, 'small'),
      el('div', '', el('div', 'by', el('b', '', item.name), el('small', '', ago(item.made)),
        item.user === me.user.id && button('text', '삭제', () => ask('댓글을 지울까요?', '지운 댓글은 되돌릴 수 없어요.', '삭제', async () => {
          await api.deleteComment(group().id, post.id, item.id);
          await loadPosts(true);
        }))), el('p', '', item.body))))),
    alert, form,
  ];
}

const loading = () => el('div', 'loading', el('i'), el('i'), el('i'));

let writing = '';
function draw() {
  const { open, tab, id } = route();
  if (!open) return;
  // 쓰던 글이 있는 화면은 다시 그리지 않습니다.
  if (writing === location.hash && me.state === 'in' && root.querySelector('.writer')) return;
  writing = location.hash;
  const blocked = gate('메모를 쓰려면 로그인해 주세요.');
  if (blocked) return root.replaceChildren(...blocked);
  const note = tab === 'note' && notes?.find(item => item.id === id);
  if (note && hasChecks(note.body)) return root.replaceChildren(...drawNoteView(note));
  if ((tab === 'note' || tab === 'fix') && (notes || id === 'new')) return root.replaceChildren(drawNote(id));
  if (group() && tab === 'write') return root.replaceChildren(drawPostForm('new'));
  if (group() && tab === 'edit' && posts) return root.replaceChildren(drawPostForm(id));
  if (group() && tab === 'post') return root.replaceChildren(...drawPost(id));
  const inGroup = tab === 'group';
  const top = root.scrollTop;
  root.replaceChildren(
    pageHead('메모', inGroup && group() && groupSwitch()),
    segment('메모 종류', [['', '내 메모'], ['group', '그룹']], inGroup ? 'group' : '', key => go(key ? '#memo/group' : '#memo')),
    problem ? el('p', 'alert bar', problem) : '',
    inGroup ? (group() ? drawFeed() : drawNoGroup('그룹을 만들면 서로 글을 올리고 댓글을 달 수 있어요.')) : drawNotes(),
    inGroup && !group() ? '' : link('fab', inGroup ? '#memo/write' : '#memo/note/new', icon('pen'), inGroup ? '글쓰기' : '새 메모'));
  root.scrollTop = top;
}

async function loadNotes() {
  try {
    ({ notes } = await api.getNotes());
    problem = '';
  } catch (error) { handle(error); }
}

/* 메모 탭에 붙는 새 소식 수. 다른 사람이 올린 글, 댓글, 일정만 셉니다. */
const SEEN = 'stay-seen';
const CHECK = 180_000;
const seenAt = () => { try { return JSON.parse(localStorage.getItem(SEEN)) ?? {}; } catch { return {}; } };
function countNew() {
  const id = group()?.id;
  const tab = document.getElementById('memo-tab');
  if (!posts || !id || postsOf !== id) { delete tab.dataset.n; return; }
  const seen = seenAt();
  const rows = [...news, ...posts, ...posts.flatMap(post => post.comments)].filter(row => row.user !== me.user.id);
  const reading = ['group', 'post'].includes(route().tab) && !document.hidden;
  if (!seen[id] || reading) {
    const latest = rows.reduce((last, row) => (row.made > last ? row.made : last), seen[id] ?? '2000');
    try { localStorage.setItem(SEEN, JSON.stringify({ ...seen, [id]: latest })); } catch { /* 저장하지 못하면 다음에 다시 표시됩니다. */ }
    seen[id] = latest;
  }
  const count = rows.filter(row => row.made > seen[id]).length;
  if (count) tab.dataset.n = count > 99 ? '99+' : count; else delete tab.dataset.n;
  tab.href = count ? '#memo/group' : '#memo';
  tab.setAttribute('aria-label', count ? `메모, 새 소식 ${count}개` : '메모');
}

async function loadPosts(sent) {
  const target = group()?.id;
  if (!target) return;
  const mine = ++turn;
  try {
    const next = await api.getPosts(target);
    if (mine !== turn || target !== group()?.id) return;
    const changed = JSON.stringify([next.posts, next.news]) !== JSON.stringify([posts, news]);
    ({ posts, news } = next);
    postsOf = target;
    problem = '';
    countNew();
    // 글이나 댓글을 쓰는 중에는 다시 그리지 않습니다.
    const box = root.querySelector('.reply .input') ?? root.querySelector('.memo-find .input');
    const busy = root.querySelector('.writer') || (box && !sent && (box.value || box === document.activeElement));
    if (changed && !busy) draw();
  } catch (error) { handle(error); }
}

async function refresh(first) {
  const { open, tab } = route();
  if (!open || document.hidden || me.state !== 'in') return;
  if (['group', 'post', 'edit'].includes(tab)) {
    if (postsOf !== group()?.id) posts = null;
    await loadPosts();
  } else if (first) {
    await loadNotes();
    if (!root.querySelector('.writer')) draw();
  }
}

/* 지도에서 후기나 게시물의 공유 단추를 눌렀을 때 */
const plainText = item => (item.kind ? [item.title, item.text, item.from && `(${item.from})`] : [window.app.place(item.id)?.k, window.app.place(item.id)?.j, window.app.place(item.id)?.a]).filter(Boolean).join('\n');
const mapUrl = item => { const place = window.app.place(item.id); return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.j} ${place.a || place.g.join(',')}`)}`; };
function openShare(item) {
  for (const open of document.querySelectorAll('dialog[open]')) open.close();
  const dialog = openSheet();
  const alert = alertLine();
  const url = item.kind ? item.url : mapUrl(item);
  const row = (name, title, sub, onClick) => {
    const node = button('share-row', '', onClick);
    node.append(icon(name), el('span', '', el('b', '', title), sub && el('small', '', sub)));
    return node;
  };
  const write = hash => { dialog.close(); shared = item; writing = ''; if (location.hash === hash) draw(); else go(hash); };
  const open = writer && writing === writer.hash && root.querySelector('.writer') && !location.hash.startsWith('#memo') && writer;
  const rows = [];
  if (me.state === 'in') {
    if (open) rows.push(row('pen', '쓰던 글에 붙이기', '', () => { if (open.extras.add(item)) { dialog.close(); go(open.hash); } }));
    if (!open && group()) rows.push(row('group', '그룹에 올리기', `${group().name} ${group().members.length}명이 볼 수 있어요`, () => write('#memo/write')));
    if (!open) rows.push(row('memo', '새 메모에 적기', '나만 볼 수 있어요', () => write('#memo/note/new')));
    const recent = el('div', 'share-notes');
    rows.push(recent);
    (notes ? Promise.resolve() : loadNotes()).then(() => recent.replaceChildren(...(notes ?? []).filter(note => note.places.length < 10).slice(0, 3).map(note =>
      row('plus', titleOf(note), '이 메모에 추가', () => run(dialog, alert, async () => {
        await api.saveNote(note.id, { body: note.body, photos: note.photos, places: [...note.places, item] });
        await loadNotes();
        dialog.close();
        showToast('메모에 추가했어요', link('', `#memo/note/${note.id}`, '메모 보기'));
      })))));
  } else rows.push(row('group', '로그인하고 그룹에 올리기', '', () => { dialog.close(); go('#group'); }));
  if (navigator.share) rows.push(row('share', '다른 앱으로 보내기', '카카오톡, 문자', () => navigator.share({ text: plainText(item), url: url ?? location.origin }).then(() => dialog.close(), () => {})));
  else if (navigator.clipboard) rows.push(row('share', '내용 복사', '', async () => { await navigator.clipboard.writeText([plainText(item), url].filter(Boolean).join('\n')); dialog.close(); showToast('복사했어요'); }));
  fill(dialog, '공유', () => dialog.close(), item.kind ? clipCard(item, true) : el('div', 'clip', el('b', '', placeName(item)), el('p', 'clip-text', window.app.place(item.id).w)), el('div', 'share-rows', ...rows), alert);
}

export function start() {
  document.addEventListener('share-clip', event => openShare(event.detail));
  onMe(() => {
    if (me.state === 'out') { notes = posts = null; news = []; countNew(); }
    if (postsOf !== group()?.id) { posts = null; news = []; }
    draw();
    refresh(true);
  });
  addEventListener('hashchange', () => {
    if (!route().open) return;
    draw();
    countNew();
    root.scrollTop = 0;
    if (me.state === 'loading' || me.state === 'off') loadMe();
    refresh(true);
  });
  document.addEventListener('visibilitychange', () => refresh());
  setInterval(refresh, POLL);
  const check = () => { if (!document.hidden && me.state === 'in' && group() && !['group', 'post', 'edit'].includes(route().open ? route().tab : '')) loadPosts(); };
  setInterval(check, CHECK);
  document.addEventListener('visibilitychange', check);
  onMe(check);
  draw();
}
