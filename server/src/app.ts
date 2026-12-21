// HTTP-обработчик: API и файлы прототипа с одного адреса, поэтому политика страницы connect-src 'self' не меняется.
// Маршруты — таблицы в модулях (auth, verify, profile…); здесь общий порядок: источник запроса, вход, права, ошибки.
import type { SQL } from 'bun';
import { join, normalize, sep } from 'node:path';
import { cookieOf, HttpError, json, readJson } from './http';
import { Limits } from './limits';
import { devSms, noSms, type Sms } from './sms';
import { authRoutes, COOKIE, currentUser } from './auth';
import { verifyRoutes } from './verify';
import { profileRoutes } from './profile';
import { nearbyRoutes, tell } from './nearby';
import { walkRoutes } from './walks';
import { placeRoutes } from './own-places';
import { chatRoutes } from './chats';
import { Live, type LiveData } from './live';
import type { Server } from 'bun';

export const SITE_DIR = join(import.meta.dir, '..', '..');
// Наружу отдаются только файлы прототипа нужных типов — не .git, не server/, не документы и заметки рядом с иконками.
const PUBLIC = /^\/(index\.html|manifest\.webmanifest|css\/[A-Za-z0-9_-]+\.css|js\/[A-Za-z0-9_-]+\.js|icons\/[A-Za-z0-9_-]+\.(svg|png)|fonts\/[a-z0-9-]+\.woff|data\/places\/[a-z0-9_-]+\.json)$/;
// style-src-attr: the templates set ~20 style attributes; style blocks and <style> injected by anyone stay blocked.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export type Config = {
  dev: boolean;            // MF_DEV=1: заглушки SMS и подтверждения, код в ответе API
  secret: string;          // MF_SECRET: ключ для хеша кодов из SMS
  now: () => Date;         // часы; тесты подставляют свои
  sms: Sms;
  origin?: string;         // MF_ORIGIN: публичный адрес сайта, если сервер стоит за прокси
  secureCookie?: boolean;  // cookie только по HTTPS, даже если до сервера доходит HTTP от прокси
};

export type User = Record<string, any> & { id: string };

export type Ctx = {
  req: Request; url: URL; params: Record<string, string>; sql: SQL; cfg: Config; ip: string; limits: Limits; siteDir: string; live?: Live;
  user: User | null; tokenHash?: Buffer;
  body(): Promise<Record<string, unknown>>;
  changed?: (user: User) => void; // профиль изменился или удалён: мамы её города перезапрашивают список
};

// [method, path with :params, who may call, handler]. none — все; user — вошла; verified — согласие и подтверждение;
// member — анкета заполнена.
export type Access = 'none' | 'user' | 'verified' | 'member';
export type RouteDef = [string, string, Access, (ctx: Ctx) => Promise<Response>];

type Route = { method: string; re: RegExp; keys: string[]; access: Access; run: (ctx: Ctx) => Promise<Response> };
const compile = ([method, path, access, run]: RouteDef): Route => {
  const keys: string[] = [];
  const re = new RegExp('^' + path.replace(/:([a-z]+)/g, (_, k) => { keys.push(k); return '([A-Za-z0-9_-]+)'; }) + '$');
  return { method, re, keys, access, run };
};

const baseRoutes: RouteDef[] = [
  // dev: true — the prototype shows the development code and the name field of the made-up services.
  ['GET', '/api/health', 'none', async ctx => json(ctx.cfg.dev ? { ok: true, dev: true } : { ok: true })],
  // Все города с районами одним запросом: около 110 городов и пары сотен районов.
  ['GET', '/api/cities', 'none', async ctx => {
    const cities = await ctx.sql`
      select c.id, c.name, c.region, c.lat::float8 as lat, c.lon::float8 as lon,
             coalesce(d.list, '[]'::json) as districts
      from cities c
      left join (
        select city_id, json_agg(json_build_object('id', id, 'name', name, 'kind', kind) order by kind, name) as list
        from districts group by city_id
      ) d on d.city_id = c.id
      order by c.name`;
    return json({ cities: [...cities] }, 200, { 'cache-control': 'public, max-age=300' });
  }]
];

async function serveFile(pathname: string, siteDir: string): Promise<Response> {
  const path = pathname === '/' ? '/index.html' : pathname;
  if (!PUBLIC.test(path)) return new Response('Not found', { status: 404 });
  const full = normalize(join(siteDir, path));
  if (!full.startsWith(siteDir + sep)) return new Response('Not found', { status: 404 });
  const file = Bun.file(full);
  if (!(await file.exists())) return new Response('Not found', { status: 404 });
  return new Response(file, { headers: { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
}

const randomSecret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

export function createApp({ sql, siteDir = SITE_DIR, cfg = {}, routes: extra = [] }: { sql: SQL; siteDir?: string; cfg?: Partial<Config>; routes?: RouteDef[] }) {
  const config: Config = { dev: false, secret: randomSecret(), now: () => new Date(), ...cfg, sms: cfg.sms ?? (cfg.dev ? devSms : noSms) };
  const limits = new Limits(config.now);
  const routes = [...baseRoutes, ...authRoutes, ...verifyRoutes, ...profileRoutes, ...nearbyRoutes, ...walkRoutes, ...placeRoutes, ...chatRoutes, ...extra].map(compile);
  const live = new Live();

  async function api(req: Request, url: URL, ip: string): Promise<Response> {
    const matching = routes.filter(r => r.re.test(url.pathname));
    if (!matching.length) return json({ error: 'not_found' }, 404);
    const route = matching.find(r => r.method === req.method);
    if (!route) return json({ error: 'method_not_allowed' }, 405, { allow: [...new Set(matching.map(r => r.method))].join(', ') });
    const m = url.pathname.match(route.re)!;
    let parsed: Promise<Record<string, unknown>> | null = null;
    const ctx: Ctx = {
      req, url, sql, cfg: config, ip, limits, siteDir, live, user: null,
      params: Object.fromEntries(route.keys.map((k, i) => [k, m[i + 1]])),
      body: () => (parsed ??= readJson(req))
    };
    ctx.changed = u => { tell(ctx, u, 'moms').catch(() => {}); };
    // A change sent by a browser must come from our own page: another site cannot use the mom's cookie.
    // Browsers always send Origin with such requests; the mobile app sends none and carries no cookie.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const own = config.origin ?? `${url.protocol}//${req.headers.get('host') ?? url.host}`;
      const origin = req.headers.get('origin');
      if (origin !== null ? origin !== own : !!cookieOf(req, COOKIE)) return json({ error: 'bad_origin' }, 403);
      const type = req.headers.get('content-type') ?? '';
      if (type && !/^application\/json\b/i.test(type)) return json({ error: 'json_only' }, 415);
    }
    try {
      ctx.user = await currentUser(ctx);
      if (route.access !== 'none') {
        if (!ctx.user) return json({ error: 'signin' }, 401);
        if (route.access !== 'user' && (!ctx.user.consent_at || !ctx.user.verified_at)) return json({ error: 'not_verified' }, 403);
        if (route.access === 'member' && !ctx.user.onboarded) return json({ error: 'not_onboarded' }, 403);
      }
      return await route.run(ctx);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.code, ...err.extra }, err.status);
      // В журнал — только метод, путь (без id) и код ошибки: ни телефонов, ни имён, ни текстов.
      const path = url.pathname.replace(/[0-9a-f-]{36}/g, ':id');
      console.error(`api ${req.method} ${path} failed`, (err as { errno?: string; code?: string }).errno ?? (err as { code?: string }).code ?? (err as Error).name ?? 'error');
      return json({ error: 'server_error' }, 500);
    }
  }

  // WebSocket /api/live: only for a signed-in mom with a finished profile, only from our own page.
  async function upgrade(req: Request, url: URL, ip: string, server: Server<LiveData>): Promise<Response | undefined> {
    const own = config.origin ?? `${url.protocol}//${req.headers.get('host') ?? url.host}`;
    const origin = req.headers.get('origin');
    if (origin !== null && origin !== own) return json({ error: 'bad_origin' }, 403);
    const ctx = { req, url, sql, cfg: config, ip, limits, siteDir, live, user: null, params: {}, body: async () => ({}) } as Ctx;
    const user = await currentUser(ctx);
    if (!user) return json({ error: 'signin' }, 401);
    if (!user.onboarded) return json({ error: 'not_onboarded' }, 403);
    if (server.upgrade(req, { data: { user: user.id } })) return undefined;
    return json({ error: 'upgrade_failed' }, 400);
  }

  return {
    cfg: config, limits, live, websocket: live.handlers,
    async fetch(req: Request, ip = '', server?: Server<LiveData>): Promise<Response | undefined> {
      const url = new URL(req.url);
      if (url.pathname === '/api/live' && server && req.headers.get('upgrade')?.toLowerCase() === 'websocket') return upgrade(req, url, ip, server);
      if (!url.pathname.startsWith('/api/')) {
        return req.method === 'GET' || req.method === 'HEAD' ? serveFile(url.pathname, siteDir) : new Response(null, { status: 405, headers: { allow: 'GET' } });
      }
      return api(req, url, ip);
    }
  };
}
