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

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const uuid = value => {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid('화면을 새로고침한 뒤 다시 해 주세요');
  return value;
};
export const coordinate = (value, max) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !(Math.abs(value) <= max)) throw invalid('위치를 확인해 주세요');
  return Math.round(value * 1e5) / 1e5;
};
export const placeId = value => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^p\d{3,6}$/.test(value)) throw invalid('장소를 다시 골라 주세요');
  return value;
};

export async function readBody(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('보낸 내용을 읽지 못했어요');
  return body;
}
