// Вход по номеру и коду, сессии, выход, защита от перебора и от запросов с чужих сайтов.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { createApp } from '../src/app';
import { device, setup, signIn, type App } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
beforeAll(async () => { ({ sql, app, time } = await setup('mr_test_auth')); });
afterAll(async () => { await sql.close(); });

const MIN = 60_000;

test('a phone that is not a Russian mobile is refused', async () => {
  const d = device(app);
  expect((await d.post('/api/auth/code', { phone: '+7 495 123 45 67' })).body.error).toBe('bad_phone');
  expect((await d.post('/api/auth/code', {})).status).toBe(400);
});

test('a code is sent the same way to any number; in development the answer carries it', async () => {
  const d = device(app);
  const r = await d.post('/api/auth/code', { phone: '+7 900 000-00-01' });
  expect(r.status).toBe(200);
  expect(r.body.sent).toBe(true);
  expect(r.body.dev).toMatch(/^\d{4}$/);
  // Nothing is said about whether the number has an account.
  expect(Object.keys(r.body).sort()).toEqual(['dev', 'sent']);
});

test('a code is not sent more often than once a minute, and not more than five an hour', async () => {
  const d = device(app, { ip: '10.0.1.1' });
  const phone = '9000000002';
  expect((await d.post('/api/auth/code', { phone })).status).toBe(200);
  const again = await d.post('/api/auth/code', { phone });
  expect(again.status).toBe(429);
  expect(again.body.retryAfter).toBeGreaterThan(0);
  for (let i = 0; i < 4; i++) { time.add(61_000); expect((await d.post('/api/auth/code', { phone })).status).toBe(200); }
  time.add(61_000);
  expect((await d.post('/api/auth/code', { phone })).status).toBe(429);
  time.add(60 * MIN);
  expect((await d.post('/api/auth/code', { phone })).status).toBe(200);
});

test('one address cannot ask for codes for many numbers', async () => {
  const d = device(app, { ip: '10.0.2.2' });
  let last = 0;
  for (let i = 0; i < 31; i++) last = (await d.post('/api/auth/code', { phone: `95000000${String(i).padStart(2, '0')}` })).status;
  expect(last).toBe(429);
  // Another address is not affected.
  expect((await device(app, { ip: '10.0.2.3' }).post('/api/auth/code', { phone: '9500000099' })).status).toBe(200);
});

test('a wrong code is refused; after five wrong tries the code is spent', async () => {
  const d = device(app, { ip: '10.0.3.1' });
  const phone = '9000000003';
  const { body } = await d.post('/api/auth/code', { phone });
  const wrong = body.dev === '0000' ? '1111' : '0000';
  expect((await d.post('/api/auth/check', { phone, code: wrong })).body.error).toBe('code_wrong');
  for (let i = 0; i < 4; i++) await d.post('/api/auth/check', { phone, code: wrong });
  expect((await d.post('/api/auth/check', { phone, code: body.dev })).body.error).toBe('code_expired');
});

test('a code works only for its own number and only for five minutes', async () => {
  const d = device(app, { ip: '10.0.4.1' });
  const a = await d.post('/api/auth/code', { phone: '9000000004' });
  expect((await d.post('/api/auth/check', { phone: '9000000005', code: a.body.dev })).body.error).toBe('code_expired');
  time.add(5 * MIN + 1000);
  expect((await d.post('/api/auth/check', { phone: '9000000004', code: a.body.dev })).body.error).toBe('code_expired');
});

test('the right code opens a session in a cookie the page cannot read', async () => {
  const d = device(app, { ip: '10.0.5.1' });
  const r = await signIn(d, '+7 900 000 00 06');
  expect(r.me.phone).toBe('9000000006');
  expect(r.me.verifiedBy).toBeNull();
  expect(r.me.consentAt).toBeNull();
  expect(r.token).toBeUndefined();
  const me = await d.get('/api/me');
  expect(me.status).toBe(200);
  expect(me.body.me.id).toBe(r.me.id);
  const [{ n }] = await sql`select count(*)::int as n from sessions`;
  expect(n).toBeGreaterThan(0);
  // Only a hash of the token is in the database.
  const [{ len }] = await sql`select octet_length(token_hash) as len from sessions limit 1`;
  expect(len).toBe(32);
  expect(d.cookie).toMatch(/^mf_session=[A-Za-z0-9_-]{43}$/);
});

test('the session cookie is HttpOnly and SameSite=Strict', async () => {
  const d = device(app, { ip: '10.0.5.2' });
  const sent = await d.post('/api/auth/code', { phone: '9000000016' });
  const ok = await d.post('/api/auth/check', { phone: '9000000016', code: sent.body.dev });
  const c = ok.headers.get('set-cookie')!;
  expect(c).toContain('HttpOnly');
  expect(c).toContain('SameSite=Strict');
  expect(c).toContain('Path=/');
});

test('the same number on another phone opens the same account', async () => {
  const a = device(app, { ip: '10.0.6.1' }), b = device(app, { ip: '10.0.6.2' });
  const ra = await signIn(a, '9000000007');
  time.add(61_000);
  const rb = await signIn(b, '9000000007');
  expect(rb.me.id).toBe(ra.me.id);
});

test('signing out ends this session; signing out everywhere ends all of them', async () => {
  const a = device(app, { ip: '10.0.7.1' }), b = device(app, { ip: '10.0.7.2' }), c = device(app, { ip: '10.0.7.3' });
  await signIn(a, '9000000008'); time.add(61_000); await signIn(b, '9000000008'); time.add(61_000); await signIn(c, '9000000008');
  expect((await a.post('/api/auth/logout')).status).toBe(200);
  expect((await a.get('/api/me')).status).toBe(401);
  expect((await b.get('/api/me')).status).toBe(200);
  expect((await b.post('/api/auth/logout-all')).status).toBe(200);
  expect((await b.get('/api/me')).status).toBe(401);
  expect((await c.get('/api/me')).status).toBe(401);
});

test('a session ends after 90 days without use', async () => {
  const d = device(app, { ip: '10.0.8.1' });
  await signIn(d, '9000000009');
  time.add(89 * 24 * 60 * MIN);
  expect((await d.get('/api/me')).status).toBe(200);
  time.add(91 * 24 * 60 * MIN);
  expect((await d.get('/api/me')).status).toBe(401);
});

test('the mobile app gets a token and sends it as Bearer, without a cookie', async () => {
  const d = device(app, { ip: '10.0.9.1', bearer: true, origin: null });
  const r = await signIn(d, '9000000010');
  expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(d.cookie).toBe('');
  expect((await d.get('/api/me')).status).toBe(200);
  expect((await d.post('/api/auth/logout')).status).toBe(200);
  expect((await d.get('/api/me')).status).toBe(401);
});

test('a change sent with the cookie from another site is refused', async () => {
  const d = device(app, { ip: '10.0.10.1' });
  await signIn(d, '9000000011');
  const evil = await d.call('POST', '/api/auth/logout-all', {}, { origin: 'https://evil.example' });
  expect(evil.status).toBe(403);
  expect(evil.body.error).toBe('bad_origin');
  const form = await d.call('POST', '/api/auth/logout-all', undefined, { 'content-type': 'application/x-www-form-urlencoded' });
  expect(form.status).toBe(415);
  expect((await d.get('/api/me')).status).toBe(200);
});

test('a request body over 16 KB is refused', async () => {
  const d = device(app, { ip: '10.0.11.1' });
  expect((await d.post('/api/auth/code', { phone: '9000000012', pad: 'x'.repeat(17_000) })).status).toBe(413);
});

test('without development mode and without an SMS service the code cannot be sent', async () => {
  const prod = createApp({ sql, cfg: { dev: false, secret: 's', now: time.now } });
  const d = device(prod, { ip: '10.0.12.1' });
  const r = await d.post('/api/auth/code', { phone: '9000000013' });
  expect(r.status).toBe(503);
  expect(r.body.error).toBe('sms_unavailable');
});

test('an unknown path and a wrong method are told apart', async () => {
  const d = device(app);
  expect((await d.get('/api/nope')).status).toBe(404);
  expect((await d.get('/api/auth/check')).status).toBe(405);
});
