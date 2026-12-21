// Каждый файл тестов получает свою чистую базу на локальном PostgreSQL.
import { SQL } from 'bun';
import { createApp, type Config } from '../src/app';
import { migrate } from '../src/migrate';
import { seedPlaces } from '../src/seed';

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5433/postgres';

export async function freshDb(name: string): Promise<SQL> {
  const admin = new SQL(ADMIN_URL);
  await admin.unsafe(`drop database if exists ${name} with (force)`);
  await admin.unsafe(`create database ${name}`);
  await admin.close();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return new SQL(url.toString());
}

// A test clock: the server reads time only through cfg.now, so tests can move it.
export function clock(start = new Date('2026-12-21T09:00:00Z')) {
  let t = start.getTime();
  return { now: () => new Date(t), add: (ms: number) => { t += ms; } };
}

export type App = ReturnType<typeof createApp>;

export async function setup(name: string, cfg: Partial<Config> = {}) {
  const sql = await freshDb(name);
  await migrate(sql);
  await seedPlaces(sql);
  const time = clock();
  const app = createApp({ sql, cfg: { dev: true, secret: 'test-secret', now: time.now, ...cfg } });
  return { sql, app, time };
}

export type Res = { status: number; body: any; headers: Headers };

// One device: keeps its own session cookie, like a phone with the app open.
export function device(app: App, opts: { ip?: string; origin?: string | null; bearer?: boolean } = {}) {
  let cookie = '', token = '';
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
    const h: Record<string, string> = { ...headers };
    if (opts.origin !== null && !('origin' in h)) h.origin = opts.origin ?? 'http://localhost';
    if (body !== undefined) h['content-type'] = 'application/json';
    if (opts.bearer) { h['x-mf-client'] = 'app'; if (token) h.authorization = `Bearer ${token}`; } else if (cookie) h.cookie = cookie;
    const res = await app.fetch(new Request(`http://localhost${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), opts.ip ?? '10.0.0.1');
    const set = res.headers.get('set-cookie');
    if (set) { const m = set.match(/mf_session=([^;]*)/); cookie = m && m[1] ? `mf_session=${m[1]}` : ''; }
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed.token === 'string') token = parsed.token;
    return { status: res.status, body: parsed, headers: res.headers };
  };
  return {
    call,
    get: (p: string) => call('GET', p),
    post: (p: string, b: unknown = {}) => call('POST', p, b),
    put: (p: string, b: unknown = {}) => call('PUT', p, b),
    patch: (p: string, b: unknown = {}) => call('PATCH', p, b),
    del: (p: string) => call('DELETE', p),
    get cookie() { return cookie; },
    get token() { return token; }
  };
}
export type Device = ReturnType<typeof device>;

// Sign in with a phone: ask for a code (development answer carries it), then check it.
export async function signIn(d: Device, phone: string) {
  const sent = await d.post('/api/auth/code', { phone });
  if (sent.status !== 200) throw new Error(`code ${sent.status} ${JSON.stringify(sent.body)}`);
  const ok = await d.post('/api/auth/check', { phone, code: sent.body.dev });
  if (ok.status !== 200) throw new Error(`check ${ok.status} ${JSON.stringify(ok.body)}`);
  return ok.body;
}

// A mom with a finished profile: sign in, consent, verify, fill the profile.
let moms = 0;
export async function mom(app: App, phone: string, name: string, profile: Record<string, unknown> = {}) {
  const d = device(app, { ip: `10.250.${Math.floor(++moms / 250)}.${moms % 250}` });
  await signIn(d, phone);
  await d.post('/api/me/consent', { version: '2026-12' });
  const v = await d.post('/api/verify/sber', { case: 'ok', name });
  if (v.status !== 200) throw new Error(`verify ${v.status} ${JSON.stringify(v.body)}`);
  const p = await d.patch('/api/me', { city: { id: 'voronezh' }, district: 'voronezh/sovetskiy', children: [{ m: 4, y: 2026, sex: 'boy' }], onboarded: true, ...profile });
  if (p.status !== 200) throw new Error(`profile ${p.status} ${JSON.stringify(p.body)}`);
  return { d, id: p.body.me.id as string, me: p.body.me };
}
