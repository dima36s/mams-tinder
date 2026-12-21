// «Рядом»: кого мама видит, «Гуляю сейчас», блокировки, жалобы и живые обновления.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { device, mom, setup, signIn, type App, type Device } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
const M: Record<string, { d: Device; id: string }> = {};
const MIN = 60_000;

beforeAll(async () => {
  ({ sql, app, time } = await setup('mr_test_nearby'));
  M.a = await mom(app, '9030000001', 'Аня', { district: 'voronezh/sovetskiy', interests: ['Книги'], times: ['Днём'], zone: 'w462551242', about: 'Гуляем днём.' });
  M.b = await mom(app, '9030000002', 'Мария', { district: 'voronezh/sovetskiy' });
  M.c = await mom(app, '9030000003', 'Ольга', { district: 'voronezh/tsentralnyy' });
  M.d = await mom(app, '9030000004', 'Лиза', { district: '' });
  M.e = await mom(app, '9030000005', 'Ирина', { city: { id: 'moskva' }, district: 'moskva/arbat' });
  M.g = await mom(app, '9030000007', 'Света', { district: 'voronezh/sovetskiy', visibility: 'hidden' });
  // Verified, but the profile is not finished.
  const h = device(app, { ip: '10.3.0.8' });
  await signIn(h, '9030000008'); await h.post('/api/me/consent', { version: '2026-12' }); await h.post('/api/verify/sber', { case: 'ok', name: 'Дина' });
  await h.patch('/api/me', { city: { id: 'voronezh' }, district: 'voronezh/sovetskiy' });
  M.h = { d: h, id: (await h.get('/api/me')).body.me.id };
});
afterAll(async () => { await sql.close(); });

const names = async (who: string, wide = true) => (await M[who].d.get('/api/moms')).body.moms.filter((m: any) => wide || !m.near).map((m: any) => m.name).sort();

test('a mom sees verified moms of her city with a finished profile; the neighbouring district is marked', async () => {
  const r = await M.a.d.get('/api/moms');
  expect(r.status).toBe(200);
  expect(r.body.moms.map((m: any) => m.name).sort()).toEqual(['Лиза', 'Мария', 'Ольга']);
  const near = Object.fromEntries(r.body.moms.map((m: any) => [m.name, m.near]));
  expect(near).toEqual({ Мария: false, Ольга: true, Лиза: false });
  // A mom of the whole city sees every district as hers.
  expect((await M.d.d.get('/api/moms')).body.moms.every((m: any) => !m.near)).toBe(true);
  expect(await names('e')).toEqual([]);
});

test('another mom gets the public part only: the child\'s age range, never the month, the phone or the visibility', async () => {
  const a = (await M.b.d.get('/api/moms')).body.moms.find((m: any) => m.name === 'Аня');
  expect(Object.keys(a).sort()).toEqual(['about', 'id', 'interests', 'kids', 'name', 'near', 'since', 'times', 'zone']);
  expect(a).toMatchObject({ kids: [{ range: '6–12 мес', sex: 'boy' }], interests: ['Книги'], times: ['Днём'], zone: 'w462551242', about: 'Гуляем днём.', since: '2026-12' });
});

test('a hidden mom is not listed until she walks; a mom without a finished profile never is', async () => {
  expect(await names('a')).not.toContain('Света');
  expect(await names('a')).not.toContain('Дина');
  await M.g.d.put('/api/walking', { zone: 'w462551242', minutes: 30 });
  expect(await names('a')).toContain('Света');
  await M.g.d.del('/api/walking');
  expect(await names('a')).not.toContain('Света');
  expect((await M.h.d.get('/api/moms')).status).toBe(403);
});

test('«Гуляю сейчас»: moms of the city see the place, how long ago and how long still, and the note', async () => {
  const r = await M.a.d.put('/api/walking', { zone: 'w462551242', minutes: 60, note: 'иду к горке', detail: 'у главного входа' });
  expect(r.status).toBe(200);
  expect(r.body.mine).toMatchObject({ zone: 'w462551242', pin: null, note: 'иду к горке', detail: 'у главного входа' });
  time.add(10 * MIN);
  const w = (await M.b.d.get('/api/walking')).body.walking.find((x: any) => x.mom === M.a.id);
  expect(w).toEqual({ mom: M.a.id, zone: 'w462551242', area: null, scheme: 'voronezh/sovetskiy', ago: 10, left: 50, note: 'иду к горке', detail: 'у главного входа' });
  expect((await M.e.d.get('/api/walking')).body.walking).toEqual([]);
  // A new place while walking keeps the time.
  await M.a.d.put('/api/walking', { zone: 'w1' });
  expect((await M.b.d.get('/api/walking')).body.walking.find((x: any) => x.mom === M.a.id)).toMatchObject({ zone: 'w1', left: 50 });
  time.add(51 * MIN);
  expect((await M.b.d.get('/api/walking')).body.walking.find((x: any) => x.mom === M.a.id)).toBeUndefined();
  expect((await M.a.d.get('/api/walking')).body.mine).toBeNull();
});

test('a point is seen by others only as an area of about 200 m; she sees her own point', async () => {
  const r = await M.a.d.put('/api/walking', { pin: { x: 101.4, y: 52.6 }, minutes: 30 });
  expect(r.body.mine.pin).toEqual({ x: 101.4, y: 52.6 });
  const w = (await M.b.d.get('/api/walking')).body.walking.find((x: any) => x.mom === M.a.id);
  expect(w.zone).toBeNull();
  expect(w.area).not.toEqual({ x: 101.4, y: 52.6 });
  // The district's scale is 72 m per unit: a cell of three units.
  expect(w.area.x % 3).toBe(0);
  expect(w.area.y % 3).toBe(0);
  expect(Math.abs(w.area.x - 101.4)).toBeLessThanOrEqual(1.5);
  await M.a.d.del('/api/walking');
});

test('what goes with a walk is checked: place, length, note and detail', async () => {
  const d = M.b.d;
  expect((await d.put('/api/walking', { zone: 'w1', minutes: 600 })).body.error).toBe('bad_minutes');
  expect((await d.put('/api/walking', { zone: '../x' })).body.error).toBe('bad_zone');
  expect((await d.put('/api/walking', { pin: { x: 999, y: 1 } })).body.error).toBe('bad_pin');
  expect((await d.put('/api/walking', { zone: 'w1', pin: { x: 1, y: 1 } })).body.error).toBe('bad_place');
  expect((await d.put('/api/walking', { zone: 'w1', detail: 'ул. Ленина, д. 5' })).body.error).toBe('detail_unsafe');
  expect((await d.put('/api/walking', { zone: 'w1', note: 'звоните 89123456789' })).body.error).toBe('note_unsafe');
  expect((await d.put('/api/walking', { zone: 'w1', note: 'x'.repeat(81) })).body.error).toBe('note_long');
  expect((await d.get('/api/walking')).body.mine).toBeNull();
});

test('a block works both ways at once: lists and walks; unblocking brings them back', async () => {
  await M.b.d.put('/api/walking', { zone: 'w1', minutes: 30 });
  expect((await M.a.d.post('/api/blocks', { mom: M.b.id })).status).toBe(200);
  expect(await names('a')).not.toContain('Мария');
  expect(await names('b')).not.toContain('Аня');
  expect((await M.a.d.get('/api/walking')).body.walking.some((x: any) => x.mom === M.b.id)).toBe(false);
  expect((await M.a.d.get('/api/blocks')).body.blocked).toEqual([{ id: M.b.id, name: 'Мария' }]);
  expect((await M.b.d.get('/api/blocks')).body.blocked).toEqual([]);
  expect((await M.a.d.del('/api/blocks')).status).toBe(200);
  expect(await names('a')).toContain('Мария');
  await M.b.d.del('/api/walking');
});

test('blocking: not oneself, not an unknown mom', async () => {
  expect((await M.a.d.post('/api/blocks', { mom: M.a.id })).body.error).toBe('bad_mom');
  expect((await M.a.d.post('/api/blocks', { mom: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
  expect((await M.a.d.post('/api/blocks', { mom: 'x' })).body.error).toBe('bad_mom');
});

test('a report reaches the moderator with a reason from the list; it can block at once', async () => {
  expect((await M.a.d.post('/api/reports', { kind: 'mom', target: M.c.id, reason: 'Ведёт себя грубо' })).status).toBe(200);
  expect((await M.a.d.post('/api/reports', { kind: 'mom', target: M.c.id, reason: 'просто так' })).body.error).toBe('bad_reason');
  expect((await M.a.d.post('/api/reports', { kind: 'mom', target: M.e.id, reason: 'Другое' })).status).toBe(404);
  expect((await M.a.d.post('/api/reports', { kind: 'mom', target: M.c.id, reason: 'Другое', text: 'x'.repeat(501) })).body.error).toBe('text_long');
  const r = await M.a.d.post('/api/reports', { kind: 'mom', target: M.c.id, reason: 'Просит деньги или рекламирует', block: true });
  expect(r.status).toBe(200);
  expect(await names('a')).not.toContain('Ольга');
  const rows = await sql`select kind, target, reason, status from reports where reporter = ${M.a.id} order by id`;
  expect(rows.map((x: any) => x.reason)).toEqual(['Ведёт себя грубо', 'Просит деньги или рекламирует']);
  expect(rows.every((x: any) => x.target === M.c.id && x.status === 'new')).toBe(true);
  await M.a.d.del('/api/blocks');
});

test('a deleted account disappears from every list at once, with its walk', async () => {
  const x = await mom(app, '9030000009', 'Катя', { district: 'voronezh/sovetskiy' });
  await x.d.put('/api/walking', { zone: 'w1', minutes: 30 });
  expect(await names('a')).toContain('Катя');
  await x.d.del('/api/me');
  expect(await names('a')).not.toContain('Катя');
  expect((await M.a.d.get('/api/walking')).body.walking.some((w: any) => w.mom === x.id)).toBe(false);
});

// ---------- Живые обновления ----------
test('live updates: moms of the city are told «walking changed», others are not; without a session no connection', async () => {
  const server = Bun.serve({ port: 0, fetch: (req, srv) => app.fetch(req, '10.3.9.9', srv), websocket: app.websocket });
  const url = `ws://127.0.0.1:${server.port}/api/live`;
  const open = (d: Device) => new Promise<{ ws: WebSocket; got: string[] }>((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { cookie: d.cookie, origin: `http://127.0.0.1:${server.port}` } } as any);
    const got: string[] = [];
    ws.onmessage = e => got.push(JSON.parse(String(e.data)).t);
    ws.onopen = () => resolve({ ws, got });
    ws.onerror = () => reject(new Error('ws error'));
  });
  const b = await open(M.b.d), e = await open(M.e.d);
  await M.a.d.put('/api/walking', { zone: 'w1', minutes: 30 });
  await Bun.sleep(100);
  expect(b.got).toContain('walking');
  expect(e.got).toEqual([]);
  // Blocked: no word about her walk.
  await M.b.d.post('/api/blocks', { mom: M.a.id });
  b.got.length = 0;
  await M.a.d.del('/api/walking');
  await Bun.sleep(100);
  expect(b.got).not.toContain('walking');
  await M.b.d.del('/api/blocks');
  b.ws.close(); e.ws.close();
  // No session — no connection; a foreign page cannot connect with her cookie.
  const anon = await fetch(`http://127.0.0.1:${server.port}/api/live`, { headers: { upgrade: 'websocket', connection: 'upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } });
  expect(anon.status).toBe(401);
  const evil = await fetch(`http://127.0.0.1:${server.port}/api/live`, { headers: { cookie: M.b.d.cookie, origin: 'https://evil.example', upgrade: 'websocket', connection: 'upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } });
  expect(evil.status).toBe(403);
  server.stop(true);
});
