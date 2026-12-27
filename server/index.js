import { login, logout, requireUser } from './auth.js';
import { addEvent, editEvent, listPlan } from './events.js';
import { Fail, json } from './http.js';

async function route(request, env) {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/')) throw new Fail(404, 'missing', '없는 주소예요');

  const at = `${request.method} ${pathname}`;
  if (at === 'POST /api/login') return login(request, env);

  const who = await requireUser(request, env);
  if (at === 'POST /api/logout') return logout();
  if (at === 'GET /api/plan') return listPlan(request, env, who);
  if (at === 'POST /api/events') return addEvent(request, env, who);
  const edit = /^PATCH \/api\/events\/([^/]+)$/.exec(at);
  if (edit) return editEvent(request, env, who, edit[1]);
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
