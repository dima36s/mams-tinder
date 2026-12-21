// Общие правила ответа API: JSON, ошибки с кодом, разбор тела, cookie и проверка источника запроса.

export class HttpError extends Error {
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) { super(code); }
}
// A rule broken: the code tells the app which of its own texts to show.
export const fail = (status: number, code: string, extra: Record<string, unknown> = {}): never => { throw new HttpError(status, code, extra); };

const BASE = { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...BASE, ...headers } });

export const MAX_BODY = 16 * 1024;

// A JSON object body, at most 16 KB. Forms from other sites (urlencoded, multipart) never get here.
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get('content-type') ?? '';
  const text = await req.text();
  if (!text) return {};
  if (!/^application\/json\b/i.test(type)) fail(415, 'json_only');
  if (text.length > MAX_BODY) fail(413, 'too_big');
  let body: unknown;
  try { body = JSON.parse(text); } catch { fail(400, 'bad_json'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'bad_json');
  return body as Record<string, unknown>;
}

export const cookieOf = (req: Request, name: string): string => {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
};

// Strings from the request: trimmed, single spaces, or '' if not a string.
export const str = (v: unknown): string => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const day = (d: Date | null | undefined) => d ? new Date(d).toISOString().slice(0, 10) : null;
