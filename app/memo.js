import * as api from './api.js';
import { attachBox, drawAttached, placeName } from './attach.js';
import { drawNoGroup, gate, group, groupSwitch, loadMe, me, onMe, pageHead, signedOut } from './me.js';
import { ago, alertLine, ask, button, el, face, icon, iconButton, link, run, segment, showToast } from './ui.js';

const root = document.getElementById('memo');
const POLL = 20_000;
let notes = null;
let posts = null;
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

const titleOf = ({ body, photos, places }) => body.split('\n', 1)[0] || (places.length ? placeName(places[0]) : `사진 ${photos.length}장`);
const blank = () => ({ id: crypto.randomUUID(), body: '', photos: [], places: [] });
const restOf = body => body.split('\n').slice(1).join(' ').trim();

/* 글쓰기: 개인 메모와 그룹 글이 같은 화면을 씁니다. */
function drawWriter({ title, item, max, placeholder, hint, action, back, onSave, onDelete, extra }) {
  const text = Object.assign(el('textarea', 'writer'), { value: item.body, maxLength: max, placeholder });
  const extras = attachBox(item);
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
  if (!item.body && !extras.value().photos.length) setTimeout(() => text.focus(), 50);
  return page;
}

function drawNote(id) {
  const note = id === 'new' ? blank() : notes.find(item => item.id === id);
  if (!note) return drawMissing('메모를 찾지 못했어요', '#memo');
  return drawWriter({
    title: id === 'new' ? '새 메모' : '메모', item: note, max: 5000, placeholder: '첫 줄이 제목이 돼요',
    hint: { icon: 'lock', text: '나만 볼 수 있어요' }, action: '저장', back: '#memo',
    onSave: async value => {
      await api.saveNote(note.id, value);
      await loadNotes();
      go('#memo');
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
    title: id === 'new' ? '새 글' : '글 수정', item: post, max: 2000, placeholder: '그룹 사람들과 나눌 이야기를 적어 보세요',
    hint: { icon: 'group', text: `${group().name} ${group().members.length}명이 볼 수 있어요` }, action: id === 'new' ? '올리기' : '저장', back,
    onSave: async value => {
      await api.savePost(group().id, post.id, value);
      await loadPosts();
      go(back);
    },
  });
}

const drawMissing = (text, back) => el('div', 'blank', el('h2', '', text), link('btn', back, '목록으로'));

function drawNotes() {
  if (!notes) return loading();
  if (!notes.length) return el('div', 'blank', el('h2', '', '적어 둔 메모가 없어요'), el('p', 'sub', '예약 번호나 사고 싶은 물건을 적어 두세요. 다른 사람에게는 보이지 않아요.'));
  return el('ul', 'notes', ...notes.map(note => el('li', '', link('', `#memo/note/${note.id}`,
    el('span', '', el('b', '', titleOf(note)), restOf(note.body) && el('p', '', restOf(note.body)),
      note.places.length > 0 && note.body && el('small', 'at', icon('map'), `${placeName(note.places[0])}${note.places.length > 1 ? ` 외 ${note.places.length - 1}곳` : ''}`),
      el('small', '', ago(note.at))),
    note.photos.length > 0 && Object.assign(el('img'), { src: api.photoUrl(note.photos[0]), alt: '', loading: 'lazy' })))));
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

function drawPostBody(post, full) {
  const head = el('div', 'by', face(post), el('b', '', post.name), el('small', '', ago(post.made), post.at !== post.made && ' · 수정됨'));
  const body = full ? el('p', 'post-text', post.body) : link('post-text', `#memo/post/${post.id}`, post.body);
  return [head, post.body && body, ...drawAttached(post)];
}

function drawFeed() {
  if (!posts) return loading();
  if (!posts.length) return el('div', 'blank', el('h2', '', '첫 글을 올려 보세요'), el('p', 'sub', `${group().name} 사람들이 보고 댓글을 달 수 있어요.`));
  return el('ul', 'feed', ...posts.map(post => el('li', '', ...drawPostBody(post),
    el('div', 'post-acts', likeButton(post), link('talk', `#memo/post/${post.id}`, icon('talk'), el('span', '', post.comments.length ? String(post.comments.length) : '댓글'))))));
}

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
  if (tab === 'note' && (notes || id === 'new')) return root.replaceChildren(drawNote(id));
  if (group() && tab === 'write') return root.replaceChildren(drawPostForm('new'));
  if (group() && tab === 'edit' && posts) return root.replaceChildren(drawPostForm(id));
  if (group() && tab === 'post') return root.replaceChildren(...drawPost(id));
  const shared = tab === 'group';
  const top = root.scrollTop;
  root.replaceChildren(
    pageHead('메모', shared && group() && groupSwitch()),
    segment('메모 종류', [['', '내 메모'], ['group', '그룹']], shared ? 'group' : '', key => go(key ? '#memo/group' : '#memo')),
    problem ? el('p', 'alert bar', problem) : '',
    shared ? (group() ? drawFeed() : drawNoGroup('그룹을 만들면 서로 글을 올리고 댓글을 달 수 있어요.')) : drawNotes(),
    shared && !group() ? '' : link('fab', shared ? '#memo/write' : '#memo/note/new', icon('pen'), shared ? '글쓰기' : '새 메모'));
  root.scrollTop = top;
}

async function loadNotes() {
  try {
    ({ notes } = await api.getNotes());
    problem = '';
  } catch (error) { handle(error); }
}

async function loadPosts(sent) {
  const target = group()?.id;
  if (!target) return;
  const mine = ++turn;
  try {
    const next = await api.getPosts(target);
    if (mine !== turn || target !== group()?.id) return;
    const changed = JSON.stringify(next.posts) !== JSON.stringify(posts);
    ({ posts } = next);
    postsOf = target;
    problem = '';
    // 글이나 댓글을 쓰는 중에는 다시 그리지 않습니다.
    const box = root.querySelector('.reply .input');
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

export function start() {
  onMe(() => {
    if (me.state === 'out') notes = posts = null;
    if (postsOf !== group()?.id) posts = null;
    draw();
    refresh(true);
  });
  addEventListener('hashchange', () => {
    if (!route().open) return;
    draw();
    root.scrollTop = 0;
    if (me.state === 'loading' || me.state === 'off') loadMe();
    refresh(true);
  });
  document.addEventListener('visibilitychange', () => refresh());
  setInterval(refresh, POLL);
  draw();
}
