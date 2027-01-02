import { login, logout, recover, requireUser, signup } from './auth.js';
import { addEvent, editEvent, listPlan, saveShots } from './events.js';
import { acceptAsk, addGroup, askGroup, deleteMe, dropAsk, editFavs, editGroup, editMe, editShare, groupFavs, joinGroup, listGroups, me, removeMember } from './groups.js';
import { Fail, json } from './http.js';
import { groupLive, groupTrail, heardRing, myLive, myRing, ringMember, saveHere, setLive, setRingMode } from './live.js';
import { openLink } from './link.js';
import { dropPush, pushKey, savePush } from './push.js';
import { addComment, deleteComment, deleteNote, deletePost, checkPost, votePost, likePost, listNotes, groupCourses, groupWanted, listPosts, openWanted, saveNote, savePost } from './notes.js';
import { getPhoto, savePhoto } from './photos.js';
import { deleteReview, listReviews, saveReview } from './reviews.js';
import { translatePhoto } from './translate.js';
import { dropWatch, linkWatch, myWatch, readWatch, saveGoal, saveHome, watchCode } from './watch.js';
import { deleteVisit, deleteVisits, editVisit, groupVisits, listVisits, saveVisit } from './visits.js';

const OPEN = { 'POST /api/signup': signup, 'POST /api/login': login, 'POST /api/recover': recover, 'GET /api/wanted': openWanted,
  // 시계는 쿠키 대신 Authorization 머리말로 확인합니다. 시계 열쇠로 열리는 주소는 GET /api/watch 하나입니다.
  'POST /api/watch/link': linkWatch, 'GET /api/watch': readWatch };

// *는 id 한 칸이고, 순서대로 함수의 마지막 값으로 들어갑니다.
const ROUTES = Object.entries({
  'POST /api/logout': logout,
  'GET /api/me': me,
  'PATCH /api/me': editMe,
  'DELETE /api/me': deleteMe,
  'PATCH /api/favs': editFavs,
  'GET /api/groups': listGroups,
  'POST /api/groups': addGroup,
  'POST /api/join': joinGroup,
  'PATCH /api/groups/*': editGroup,
  'PATCH /api/groups/*/share': editShare,
  'POST /api/groups/*/asks': askGroup,
  'DELETE /api/groups/*/asks/*': dropAsk,
  'POST /api/groups/*/members/*': acceptAsk,
  'DELETE /api/groups/*/members/*': removeMember,
  'GET /api/groups/*/plan': listPlan,
  'POST /api/groups/*/events': addEvent,
  'PATCH /api/groups/*/events/*': editEvent,
  'PUT /api/groups/*/events/*/photos': saveShots,
  'GET /api/groups/*/favs': groupFavs,
  'GET /api/groups/*/visits': groupVisits,
  'GET /api/groups/*/posts': listPosts,
  'GET /api/groups/*/wanted': groupWanted,
  'GET /api/groups/*/courses': groupCourses,
  'PUT /api/groups/*/posts/*': savePost,
  'DELETE /api/groups/*/posts/*': deletePost,
  'PUT /api/groups/*/posts/*/like': likePost,
  'PUT /api/groups/*/posts/*/check': checkPost,
  'PUT /api/groups/*/posts/*/vote': votePost,
  'POST /api/groups/*/posts/*/comments': addComment,
  'DELETE /api/groups/*/posts/*/comments/*': deleteComment,
  'GET /api/notes': listNotes,
  'PUT /api/notes/*': saveNote,
  'DELETE /api/notes/*': deleteNote,
  'PUT /api/photos/*': savePhoto,
  'GET /api/photos/*': getPhoto,
  'GET /api/live': myLive,
  'PUT /api/live': setLive,
  'PUT /api/live/ring': setRingMode,
  'PUT /api/here': saveHere,
  'GET /api/groups/*/live': groupLive,
  'GET /api/groups/*/trail/*': groupTrail,
  'POST /api/groups/*/ring/*': ringMember,
  'GET /api/ring': myRing,
  'POST /api/ring/heard': heardRing,
  'GET /api/link': openLink,
  'GET /api/push': pushKey,
  'PUT /api/push': savePush,
  'DELETE /api/push': dropPush,
  'POST /api/translate': translatePhoto,
  'GET /api/reviews': listReviews,
  'PUT /api/reviews/*': saveReview,
  'DELETE /api/reviews/*': deleteReview,
  'POST /api/watch/code': watchCode,
  'GET /api/watch/link': myWatch,
  'DELETE /api/watch/link': dropWatch,
  'PUT /api/watch/goal': saveGoal,
  'PUT /api/watch/home': saveHome,
  'GET /api/visits': listVisits,
  'DELETE /api/visits': deleteVisits,
  'PUT /api/visits/*': saveVisit,
  'PATCH /api/visits/*': editVisit,
  'DELETE /api/visits/*': deleteVisit,
}).map(([path, run]) => [new RegExp(`^${path.replaceAll('*', '([\\w-]+)')}$`), run]);

async function route(request, env) {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/')) throw new Fail(404, 'missing', '없는 주소예요');
  const at = `${request.method} ${pathname}`;
  if (OPEN[at]) return OPEN[at](request, env);

  const user = await requireUser(request, env);
  for (const [pattern, run] of ROUTES) {
    const match = pattern.exec(at);
    if (match) return run(request, env, user, ...match.slice(1));
  }
  throw new Fail(404, 'missing', '없는 주소예요');
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof Fail) return json(error.body, error.status);
      console.error(error);
      return json({ error: 'server', message: '서버에 문제가 생겼어요' }, 500);
    }
  },
};
