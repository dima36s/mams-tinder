// Согласие и подтверждение: только мамы 18+, пол и дата рождения не сохраняются, при отказе — ничего.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { createApp } from '../src/app';
import { device, setup, signIn, type App } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
beforeAll(async () => { ({ sql, app, time } = await setup('mr_test_verify')); });
afterAll(async () => { await sql.close(); });

let n = 0;
const fresh = async () => { const d = device(app, { ip: `10.1.0.${++n}` }); await signIn(d, `90100000${String(n).padStart(2, '0')}`); return d; };

test('verification waits for the consent', async () => {
  const d = await fresh();
  const r = await d.post('/api/verify/sber', { case: 'ok', name: 'Аня' });
  expect(r.status).toBe(403);
  expect(r.body.error).toBe('consent_required');
  const c = await d.post('/api/me/consent', { version: '2026-12' });
  expect(c.status).toBe(200);
  expect(c.body.me.consentAt).toBe('2026-12-21');
});

test('a mom 18 or older is verified: the method, the date and the name are kept', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  const r = await d.post('/api/verify/sber', { case: 'ok', name: 'Аня' });
  expect(r.status).toBe(200);
  expect(r.body.me).toMatchObject({ name: 'Аня', verifiedBy: 'sber', verifiedAt: '2026-12-21' });
  // Gender and date of birth live only inside the check: the table has no place for them.
  const cols = (await sql`select column_name from information_schema.columns where table_name = 'users'`).map((c: { column_name: string }) => c.column_name);
  expect(cols.some((c: string) => /birth|gender|sex|age/.test(c))).toBe(false);
});

test('under 18 or not a woman: refused, and the account and the number are deleted', async () => {
  for (const [kase, reason] of [['young', 'age'], ['male', 'gender']]) {
    const d = await fresh();
    const me = (await d.get('/api/me')).body.me;
    await d.post('/api/me/consent', { version: '2026-12' });
    const r = await d.post('/api/verify/tid', { case: kase, name: 'Ирина' });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: 'refused', reason });
    expect((await d.get('/api/me')).status).toBe(401);
    expect((await sql`select 1 from users where id = ${me.id}`).length).toBe(0);
  }
});

test('a service that sends no data or does not answer leaves the account waiting', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  const a = await d.post('/api/verify/vtb', { case: 'nodata' });
  expect(a.status).toBe(422);
  expect(a.body.error).toBe('nodata');
  const b = await d.post('/api/verify/vtb', { case: 'error' });
  expect(b.status).toBe(502);
  expect(b.body.error).toBe('provider_error');
  expect((await d.get('/api/me')).body.me.verifiedBy).toBeNull();
});

test('Госуслуги suggest the city from the address, and the city is not stored', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  const r = await d.post('/api/verify/gos', { case: 'ok', name: 'Мария' });
  expect(r.body.cityHint).toBe('Воронеж');
  expect(r.body.me.city).toBeNull();
  const banks = await (await fresh());
  await banks.post('/api/me/consent', { version: '2026-12' });
  expect((await banks.post('/api/verify/sber', { case: 'ok', name: 'Мария' })).body.cityHint).toBeUndefined();
});

test('the name changes only by verifying again', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  await d.post('/api/verify/sber', { case: 'ok', name: 'Аня' });
  expect((await d.post('/api/verify/alfa', { case: 'ok', name: 'Анна' })).body.me.name).toBe('Аня');
  expect((await d.post('/api/verify/alfa', { case: 'ok', name: 'Анна', again: true })).body.me).toMatchObject({ name: 'Анна', verifiedBy: 'alfa' });
  expect((await d.patch('/api/me', { name: 'Света' })).body.error).toBe('bad_field');
});

test('a refusal when verifying again keeps the account as it was', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  await d.post('/api/verify/sber', { case: 'ok', name: 'Аня' });
  const r = await d.post('/api/verify/vtb', { case: 'male', name: 'Пётр', again: true });
  expect(r.status).toBe(403);
  expect((await d.get('/api/me')).body.me).toMatchObject({ name: 'Аня', verifiedBy: 'sber' });
});

test('an unknown service is not found; a name from the service is checked', async () => {
  const d = await fresh();
  await d.post('/api/me/consent', { version: '2026-12' });
  expect((await d.post('/api/verify/vk', { case: 'ok' })).status).toBe(404);
  expect((await d.post('/api/verify/sber', { case: 'ok', name: 'x'.repeat(61) })).status).toBe(400);
});

test('signing in through Госуслуги: verified at once; the same account next time; refusal leaves nothing', async () => {
  const d = device(app, { ip: '10.1.1.1' });
  const r = await d.post('/api/auth/gos', { consent: '2026-12', case: 'ok', name: 'Ольга', sub: 'gos-123' });
  expect(r.status).toBe(200);
  expect(r.body.me).toMatchObject({ name: 'Ольга', verifiedBy: 'gos', phone: null, consentAt: '2026-12-21' });
  const again = device(app, { ip: '10.1.1.2' });
  expect((await again.post('/api/auth/gos', { consent: '2026-12', case: 'ok', name: 'Ольга', sub: 'gos-123' })).body.me.id).toBe(r.body.me.id);
  const before = (await sql`select count(*)::int as n from users`)[0].n;
  const no = await device(app, { ip: '10.1.1.3' }).post('/api/auth/gos', { consent: '2026-12', case: 'young', name: 'Ира', sub: 'gos-9' });
  expect(no.body).toMatchObject({ error: 'refused', reason: 'age' });
  expect((await sql`select count(*)::int as n from users`)[0].n).toBe(before);
  expect((await device(app).post('/api/auth/gos', { case: 'ok', name: 'Ира', sub: 'gos-10' })).body.error).toBe('consent_required');
});

test('without development mode the services are not connected yet', async () => {
  const prod = createApp({ sql, cfg: { dev: false, secret: 'test-secret', now: time.now } });
  expect((await device(prod).post('/api/auth/gos', { consent: '2026-12', case: 'ok', name: 'Ира', sub: 'x' })).status).toBe(503);
});
