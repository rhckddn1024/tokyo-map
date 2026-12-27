const headers = { 'cache-control': 'no-store' };

export const json = (body, status = 200, extra = {}) =>
  Response.json(body, { status, headers: { ...headers, ...extra } });

export const empty = (extra = {}) => new Response(null, { status: 204, headers: { ...headers, ...extra } });

export class Fail extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.body = { error, message, ...extra };
  }
}

export const invalid = message => new Fail(400, 'invalid', message);

export async function readBody(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('보낸 내용을 읽지 못했어요');
  return body;
}
