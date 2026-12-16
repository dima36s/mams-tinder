import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { createApp } from '../src/app';
import { migrate } from '../src/migrate';
import { seedPlaces } from '../src/seed';
import { freshDb } from './helpers';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';

let sql: SQL;
let app: ReturnType<typeof createApp>;
const get = (path: string, init?: RequestInit) => app.fetch(new Request(`http://localhost${path}`, init));

beforeAll(async () => {
  sql = await freshDb('mr_test_api');
  await migrate(sql);
  await seedPlaces(sql);
  app = createApp({ sql });
});
afterAll(async () => { await sql.close(); });

describe('API', () => {
  test('health answers ok', async () => {
    const res = await get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test('cities come with their districts in one answer', async () => {
    const res = await get('/api/cities');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const { cities } = await res.json();
    expect(cities).toHaveLength(110);
    const voronezh = cities.find((c: { id: string }) => c.id === 'voronezh');
    expect(voronezh).toMatchObject({ name: 'Воронеж', region: 'Воронежская область', lat: 51.67, lon: 39.18 });
    expect(voronezh.districts).toHaveLength(6);
    expect(voronezh.districts).toContainEqual({ id: 'voronezh/sovetskiy', name: 'Советский район', kind: 'official' });
    expect(cities.find((c: { id: string }) => c.id === 'tula').districts).toEqual([]);
    expect(cities.find((c: { id: string }) => c.id === 'moskva').districts).toHaveLength(127);
  });

  test('unknown API path is a JSON 404', async () => {
    const res = await get('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  test('writing to the city list is not allowed', async () => {
    const res = await get('/api/cities', { method: 'POST', body: '{}' });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
  });

  test('a database failure answers 500 without details', async () => {
    const broken = createApp({ sql: (() => { throw new Error('connection refused to db.internal:5432'); }) as unknown as SQL });
    const res = await broken.fetch(new Request('http://localhost/api/cities'));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"server_error"}');
  });
});

describe('prototype files', () => {
  test('the prototype page is served with its security policy', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("font-src 'self';");
    expect(csp).not.toContain('google');
    expect(csp).toContain("style-src-attr 'unsafe-inline';");
    expect(csp).not.toContain("style-src 'self' 'unsafe-inline'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toContain('js/places.js');
  });

  test('scripts, styles and icons are served', async () => {
    expect((await get('/js/places.js')).status).toBe(200);
    expect((await get('/icons/logo.svg')).status).toBe(200);
    expect((await get('/icons/icon-192.png')).status).toBe(200);
    expect((await get('/css/styles.css')).headers.get('content-type')).toContain('text/css');
  });

  test('the self-hosted fonts are served', async () => {
    const res = await get('/fonts/inter-400.woff');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('font/woff');
    expect((await get('/fonts/inter-display-600.woff')).status).toBe(200);
  });

  test('district place files are served as JSON', async () => {
    const path = join(import.meta.dir, '..', '..', 'data', 'places', 'zz-test.json');
    await Bun.write(path, '{"v":1}');
    try {
      const res = await get('/data/places/zz-test.json');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    } finally { await unlink(path); }
  });

  for (const path of ['/.git/config', '/server/src/app.ts', '/js/../server/src/app.ts', '/js/%2e%2e/.git/config', '/js/..%2f.git/config', '/README.md', '/js/missing.js', '/css/',
    '/js/%252e%252e/.git/config', '/js\\..\\.git\\config', '/js/..%5c.git%5cconfig', '/js/places.js%00.html', '/icons/logo.brief.md', '/server/db/migrations/001_places.sql', '/.env',
    '/data/places/README.md', '/data/places/../../.env', '/data/places/%2e%2e/%2e%2e/.env', '/data/places/a.json.bak', '/data/places/sub/a.json', '/data/places/A B.json',
    '/fonts/OFL.txt', '/fonts/../.env', '/fonts/a.woff2.bak', '/fonts/sub/a.woff']) {
    test(`does not serve ${path}`, async () => {
      expect((await get(path)).status).toBe(404);
    });
  }
});
