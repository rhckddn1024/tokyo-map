export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message ?? '서버에 연결하지 못했어요');
    this.status = status;
    this.error = body?.error;
    this.event = body?.event;
  }
}

// 인터넷이 끊겨도 일정과 메모를 볼 수 있게, 마지막으로 받은 내용을 이 기기에만 저장합니다. 로그아웃하면 지웁니다.
const SAVED = 'stay-offline:';
const KEEP = /^(me|notes|groups\/[\w-]+\/(plan|posts|wanted|courses))$/;
let savedAt = null;
const mark = at => { savedAt = at; document.body.toggleAttribute('data-offline', at !== null); };
export const offlineSince = () => savedAt;
export function clearSaved() {
  mark(null);
  globalThis.caches?.delete(SHOTS).catch(() => {});
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(SAVED)) localStorage.removeItem(key); } catch { /* 저장소를 쓸 수 없으면 지울 것도 없습니다. */ }
}
function savedCopy(path) {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED + path));
    if (!saved) return null;
    mark(saved.at);
    return saved.data;
  } catch { return null; }
}

async function call(method, path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: body && { 'content-type': body instanceof Blob ? body.type : 'application/json' },
      body: body instanceof Blob ? body : body && JSON.stringify(body),
      signal: AbortSignal.timeout(body instanceof Blob ? 90_000 : 15_000),
    });
  } catch {
    const copy = method === 'GET' && KEEP.test(path) && savedCopy(path);
    if (copy) return copy;
    throw new ApiError(0, { message: '인터넷 연결을 확인해 주세요' });
  }
  if (response.status < 500) mark(null);
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ApiError(response.status, data);
  const name = path.split('?')[0];
  if (method === 'GET' && KEEP.test(name)) try { localStorage.setItem(SAVED + name, JSON.stringify({ at: Date.now(), data })); } catch { /* 자리가 없으면 저장하지 않습니다. */ }
  return data;
}

// 비밀번호는 기기 밖으로 보내지 않고, 60만 번 돌린 값만 보냅니다.
async function keyOf(login, password) {
  const text = value => new TextEncoder().encode(value);
  const base = await crypto.subtle.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']);
  const salt = text(`tokyo-map:${login.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, base, 256);
  return [...new Uint8Array(bits)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const signup = async ({ login, password, name, color }) => call('POST', 'signup', { login, name, color, key: await keyOf(login, password) });
export const login = async (id, password) => call('POST', 'login', { login: id, key: await keyOf(id, password) });
export const recover = async (id, code, password) => call('POST', 'recover', { login: id, code, key: await keyOf(id, password) });
export const logout = () => call('POST', 'logout');
export const getMe = () => call('GET', 'me');
export const editMe = changes => call('PATCH', 'me', changes);
export const deleteMe = () => call('DELETE', 'me');
export const editFavs = changes => call('PATCH', 'favs', changes);

export const getGroups = () => call('GET', 'groups');
export const askGroup = group => call('POST', `groups/${group}/asks`);
export const dropAsk = (group, user) => call('DELETE', `groups/${group}/asks/${user}`);
export const acceptAsk = (group, user) => call('POST', `groups/${group}/members/${user}`);
export const addGroup = name => call('POST', 'groups', { name });
export const joinGroup = code => call('POST', 'join', { code });
export const editGroup = (group, changes) => call('PATCH', `groups/${group}`, changes);
export const editShare = (group, share) => call('PATCH', `groups/${group}/share`, { share });
export const removeMember = (group, user) => call('DELETE', `groups/${group}/members/${user}`);
export const groupFavs = group => call('GET', `groups/${group}/favs`);
export const groupVisits = (group, date) => call('GET', `groups/${group}/visits?date=${date}`);

export const getPlan = (group, rev) => call('GET', `groups/${group}/plan${rev === undefined ? '' : `?rev=${rev}`}`);
export const addEvent = (group, event) => call('POST', `groups/${group}/events`, event);
export const editEvent = (group, id, changes) => call('PATCH', `groups/${group}/events/${id}`, changes);

export const saveShots = (group, id, photos) => call('PUT', `groups/${group}/events/${id}/photos`, { photos });

export const getNotes = () => call('GET', 'notes');
export const saveNote = (id, note) => call('PUT', `notes/${id}`, note);
export const deleteNote = id => call('DELETE', `notes/${id}`);
export const getPosts = group => call('GET', `groups/${group}/posts`);
export const getWanted = group => call('GET', `groups/${group}/wanted`);
export const getCourses = group => call('GET', `groups/${group}/courses`);
export const savePost = (group, id, post) => call('PUT', `groups/${group}/posts/${id}`, post);
export const deletePost = (group, id) => call('DELETE', `groups/${group}/posts/${id}`);
export const likePost = (group, id, on) => call('PUT', `groups/${group}/posts/${id}/like`, { on });
export const checkPost = (group, id, line, text, on) => call('PUT', `groups/${group}/posts/${id}/check`, { line, text, on });
export const votePost = (group, id, vote, text, on) => call('PUT', `groups/${group}/posts/${id}/vote`, { vote, text, on });
export const addComment = (group, post, id, body) => call('POST', `groups/${group}/posts/${post}/comments`, { id, body });
export const deleteComment = (group, post, id) => call('DELETE', `groups/${group}/posts/${post}/comments/${id}`);

export const photoUrl = id => `/api/photos/${id}`;

// 일정에 붙인 사진은 인터넷이 끊겨도 볼 수 있게 이 기기에 받아 둡니다.
const SHOTS = 'stay-shots';
export async function keepShots(ids) {
  try {
    const box = await caches.open(SHOTS);
    const have = (await box.keys()).map(one => new URL(one.url).pathname);
    const want = ids.map(photoUrl);
    await Promise.all(have.filter(path => !want.includes(path)).map(path => box.delete(path)));
    for (const path of want.filter(path => !have.includes(path))) await box.add(path).catch(() => {});
  } catch { /* 저장소를 쓸 수 없으면 인터넷으로만 봅니다. */ }
}
export async function keptShot(id) {
  const found = await globalThis.caches?.match(photoUrl(id), { cacheName: SHOTS }).catch(() => null);
  return found ? URL.createObjectURL(await found.blob()) : null;
}
export const savePhoto = (id, blob) => call('PUT', `photos/${id}`, blob);

export const myLive = () => call('GET', 'live');
export const setLive = groups => call('PUT', 'live', { groups });
export const setRingMode = mode => call('PUT', 'live/ring', { mode });
export const saveHere = here => call('PUT', 'here', here);
export const groupLive = group => call('GET', `groups/${group}/live`);
export const groupTrail = (group, user, date) => call('GET', `groups/${group}/trail/${user}?date=${date}`);
export const ringMember = (group, user) => call('POST', `groups/${group}/ring/${user}`);
export const myRing = () => call('GET', 'ring');
export const heardRing = () => call('POST', 'ring/heard');
export const pushKey = () => call('GET', 'push');
export const savePush = endpoint => call('PUT', 'push', { endpoint });
export const dropPush = endpoint => call('DELETE', 'push', { endpoint });

export const openLink = url => call('GET', `link?url=${encodeURIComponent(url)}`);
export const translatePhoto = blob => call('POST', 'translate', blob);

export const getReviews = () => call('GET', 'reviews');
export const saveReview = (id, review) => call('PUT', `reviews/${id}`, review);
export const deleteReview = id => call('DELETE', `reviews/${id}`);

export const lastVisit = (lat, lng, place) => call('GET', `visits?near=${lat},${lng},${place}`);
export const myVisits = date => call('GET', `visits?date=${date}`);
export const saveVisit = (id, visit) => call('PUT', `visits/${id}`, visit);
export const editVisit = (id, changes) => call('PATCH', `visits/${id}`, changes);
export const deleteVisit = id => call('DELETE', `visits/${id}`);
export const deleteVisits = () => call('DELETE', 'visits');

export const watchCode = home => call('POST', 'watch/code', { home });
export const watchLinked = () => call('GET', 'watch/link');
export const dropWatch = () => call('DELETE', 'watch/link');
export const sendGoal = goal => call('PUT', 'watch/goal', goal);
export const sendHome = home => call('PUT', 'watch/home', home);
