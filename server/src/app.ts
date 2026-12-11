// HTTP-обработчик: API и файлы прототипа с одного адреса, поэтому политика страницы connect-src 'self' не меняется.
import type { SQL } from 'bun';
import { join, normalize, sep } from 'node:path';

export const SITE_DIR = join(import.meta.dir, '..', '..');
// Наружу отдаются только файлы прототипа нужных типов — не .git, не server/, не документы и заметки рядом с иконками.
const PUBLIC = /^\/(index\.html|manifest\.webmanifest|css\/[A-Za-z0-9_-]+\.css|js\/[A-Za-z0-9_-]+\.js|icons\/[A-Za-z0-9_-]+\.(svg|png)|data\/places\/[a-z0-9_-]+\.json)$/;
// style-src-attr: the templates set ~20 style attributes; style blocks and <style> injected by anyone stay blocked.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers } });

type Route = { method: 'GET'; run: (sql: SQL) => Promise<Response> };

const routes: Record<string, Route> = {
  '/api/health': { method: 'GET', run: async () => json({ ok: true }) },
  '/api/cities': {
    method: 'GET',
    // Все города с районами одним запросом: около 110 городов и пары сотен районов.
    run: async sql => {
      const cities = await sql`
        select c.id, c.name, c.region, c.lat::float8 as lat, c.lon::float8 as lon,
               coalesce(d.list, '[]'::json) as districts
        from cities c
        left join (
          select city_id, json_agg(json_build_object('id', id, 'name', name, 'kind', kind) order by kind, name) as list
          from districts group by city_id
        ) d on d.city_id = c.id
        order by c.name`;
      return json({ cities: [...cities] }, 200, { 'cache-control': 'public, max-age=300' });
    }
  }
};

async function serveFile(pathname: string, siteDir: string): Promise<Response> {
  const path = pathname === '/' ? '/index.html' : pathname;
  if (!PUBLIC.test(path)) return new Response('Not found', { status: 404 });
  const full = normalize(join(siteDir, path));
  if (!full.startsWith(siteDir + sep)) return new Response('Not found', { status: 404 });
  const file = Bun.file(full);
  if (!(await file.exists())) return new Response('Not found', { status: 404 });
  return new Response(file, { headers: { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
}

export function createApp({ sql, siteDir = SITE_DIR }: { sql: SQL; siteDir?: string }) {
  return {
    async fetch(req: Request): Promise<Response> {
      const { pathname } = new URL(req.url);
      if (!pathname.startsWith('/api/')) {
        return req.method === 'GET' || req.method === 'HEAD' ? serveFile(pathname, siteDir) : new Response(null, { status: 405, headers: { allow: 'GET' } });
      }
      const route = routes[pathname];
      if (!route) return json({ error: 'not_found' }, 404);
      if (req.method !== route.method) return json({ error: 'method_not_allowed' }, 405, { allow: route.method });
      try {
        return await route.run(sql);
      } catch (err) {
        // В лог — только путь и код ошибки, без текста запроса и данных.
        console.error(`api ${pathname} failed`, (err as { errno?: string; code?: string }).errno ?? (err as { code?: string }).code ?? 'error');
        return json({ error: 'server_error' }, 500);
      }
    }
  };
}
