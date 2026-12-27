export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message ?? '서버에 연결하지 못했어요');
    this.status = status;
    this.error = body?.error;
    this.event = body?.event;
  }
}

async function call(method, path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: body && { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(0, { message: '인터넷 연결을 확인해 주세요' });
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ApiError(response.status, data);
  return data;
}

export const login = (code, who) => call('POST', 'login', { code, who });
export const logout = () => call('POST', 'logout');
export const getPlan = rev => call('GET', rev === undefined ? 'plan' : `plan?rev=${rev}`);
export const addEvent = event => call('POST', 'events', event);
export const editEvent = (id, changes) => call('PATCH', `events/${id}`, changes);
