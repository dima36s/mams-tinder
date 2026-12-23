// Прогулки и свои места района: кто видит, номер дома и точка — только записавшимся, проверки места встречи.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { mom, setup, type App, type Device } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
const M: Record<string, { d: Device; id: string }> = {};
const H = 3_600_000;
const at = (hours: number) => new Date(time.now().getTime() + hours * H).toISOString();
// A real house of Советский район from data/places/voronezh__sovetskiy.json.
const HOUSE = { s: 'улица Ворошилова', n: '5' };

beforeAll(async () => {
  ({ sql, app, time } = await setup('mr_test_walks'));
  M.a = await mom(app, '9040000001', 'Аня', { district: 'voronezh/sovetskiy' });
  M.b = await mom(app, '9040000002', 'Мария', { district: 'voronezh/sovetskiy' });
  M.c = await mom(app, '9040000003', 'Ольга', { district: 'voronezh/tsentralnyy' });
  M.e = await mom(app, '9040000005', 'Ирина', { city: { id: 'moskva' }, district: 'moskva/arbat' });
});
afterAll(async () => { await sql.close(); });

const walk = (extra: Record<string, unknown> = {}) => ({ at: at(25), title: 'Коляски и кофе', zone: 'w462551242', age: '6–12 мес', ...extra });
const list = async (who: string) => (await M[who].d.get('/api/walks')).body.walks;

test('a walk at a place of the district: moms of the city see it, other cities do not', async () => {
  const r = await M.a.d.post('/api/walks', walk({ detail: 'у главного входа', indoor: false }));
  expect(r.status).toBe(200);
  const w = (await list('b')).find((x: any) => x.id === r.body.walk.id);
  expect(w).toMatchObject({ host: M.a.id, title: 'Коляски и кофе', zone: 'w462551242', place: 'Лесопарк Оптимистов', pin: null, addr: null, detail: 'у главного входа', age: '6–12 мес', indoor: false, going: [M.a.id] });
  expect(w.at).toBe(at(25));
  expect((await list('c')).some((x: any) => x.id === r.body.walk.id)).toBe(true);
  expect((await list('e')).some((x: any) => x.id === r.body.walk.id)).toBe(false);
});

test('an address: every mom sees the street; the house and its point only the host and those who signed up', async () => {
  const r = await M.a.d.post('/api/walks', walk({ zone: undefined, addr: HOUSE }));
  expect(r.status).toBe(200);
  const id = r.body.walk.id;
  expect(r.body.walk.addr).toMatchObject({ s: 'улица Ворошилова', n: '5' });
  expect(typeof r.body.walk.addr.x).toBe('number');
  const seen = (await list('b')).find((x: any) => x.id === id);
  expect(seen.addr).toEqual({ s: 'улица Ворошилова' });
  expect((await M.b.d.put(`/api/walks/${id}/going`)).status).toBe(200);
  const joined = (await list('b')).find((x: any) => x.id === id);
  expect(joined.addr).toMatchObject({ s: 'улица Ворошилова', n: '5' });
  expect(joined.going.sort()).toEqual([M.a.id, M.b.id].sort());
  expect((await list('c')).find((x: any) => x.id === id).addr).toEqual({ s: 'улица Ворошилова' });
  await M.b.d.del(`/api/walks/${id}/going`);
  expect((await list('b')).find((x: any) => x.id === id).addr).toEqual({ s: 'улица Ворошилова' });
});

test('an address is chosen only from the district\'s houses', async () => {
  expect((await M.a.d.post('/api/walks', walk({ zone: undefined, addr: { s: 'улица Ворошилова', n: '9999' } }))).body.error).toBe('bad_addr');
  expect((await M.a.d.post('/api/walks', walk({ zone: undefined, addr: { s: 'Несуществующая улица', n: '1' } }))).body.error).toBe('bad_addr');
  // Another spelling of the same street is the same street.
  expect((await M.a.d.post('/api/walks', walk({ zone: undefined, addr: { s: 'Ворошилова', n: '5' } }))).status).toBe(200);
});

test('a point on the map needs a subscription; others see an area until they sign up', async () => {
  const pin = { x: 120.4, y: 88.8 };
  const no = await M.a.d.post('/api/walks', walk({ zone: undefined, pin }));
  expect(no.status).toBe(403);
  expect(no.body.error).toBe('sub_required');
  await M.a.d.post('/api/dev/sub', { on: true });
  const r = await M.a.d.post('/api/walks', walk({ zone: undefined, pin }));
  expect(r.body.walk.pin).toEqual(pin);
  const seen = (await list('b')).find((x: any) => x.id === r.body.walk.id);
  expect(seen.pin).toBeNull();
  expect(seen.area).toBeTruthy();
  expect(seen.area).not.toEqual(pin);
  await M.b.d.put(`/api/walks/${r.body.walk.id}/going`);
  expect((await list('b')).find((x: any) => x.id === r.body.walk.id).pin).toEqual(pin);
  await M.a.d.post('/api/dev/sub', { on: false });
});

test('what a walk carries is checked', async () => {
  const d = M.a.d;
  expect((await d.post('/api/walks', walk({ at: at(-2) }))).body.error).toBe('bad_at');
  expect((await d.post('/api/walks', walk({ at: at(24 * 9) }))).body.error).toBe('bad_at');
  expect((await d.post('/api/walks', walk({ at: 'завтра' }))).body.error).toBe('bad_at');
  expect((await d.post('/api/walks', walk({ title: 'x'.repeat(61) }))).body.error).toBe('title_long');
  expect((await d.post('/api/walks', walk({ title: 'Пишите в t.me/mama' }))).body.error).toBe('title_unsafe');
  expect((await d.post('/api/walks', walk({ age: '5 лет' }))).body.error).toBe('bad_age');
  expect((await d.post('/api/walks', walk({ detail: 'кв. 12' }))).body.error).toBe('detail_unsafe');
  expect((await d.post('/api/walks', walk({ zone: undefined }))).body.error).toBe('bad_place');
  expect((await d.post('/api/walks', walk({ zone: 'w1' }))).body.error).toBe('bad_zone');
  expect((await d.post('/api/walks', walk({ addr: HOUSE }))).body.error).toBe('bad_place');
  // An empty title becomes the usual one.
  expect((await d.post('/api/walks', walk({ title: '' }))).body.walk.title).toBe('Прогулка с колясками');
});

test('signing up: once; not to a walk of another city; the host cannot leave her own', async () => {
  const { body } = await M.a.d.post('/api/walks', walk());
  const id = body.walk.id;
  expect((await M.b.d.put(`/api/walks/${id}/going`)).status).toBe(200);
  expect((await M.b.d.put(`/api/walks/${id}/going`)).status).toBe(200);
  expect((await list('b')).find((x: any) => x.id === id).going.filter((g: string) => g === M.b.id)).toHaveLength(1);
  expect((await M.e.d.put(`/api/walks/${id}/going`)).status).toBe(404);
  expect((await M.a.d.del(`/api/walks/${id}/going`)).body.error).toBe('host');
  expect((await M.b.d.put('/api/walks/not-a-walk/going')).status).toBe(404);
});

test('a block hides walks both ways', async () => {
  const { body } = await M.a.d.post('/api/walks', walk());
  await M.b.d.post('/api/blocks', { mom: M.a.id });
  expect((await list('b')).some((x: any) => x.host === M.a.id)).toBe(false);
  expect((await M.b.d.put(`/api/walks/${body.walk.id}/going`)).status).toBe(404);
  await M.b.d.del('/api/blocks');
});

test('only the host cancels a walk; a past walk leaves the list three hours after its start', async () => {
  const { body } = await M.a.d.post('/api/walks', walk({ at: at(1) }));
  expect((await M.b.d.del(`/api/walks/${body.walk.id}`)).status).toBe(404);
  time.add(4.5 * H);
  expect((await list('b')).some((x: any) => x.id === body.walk.id)).toBe(false);
  const next = await M.a.d.post('/api/walks', walk({ at: at(2) }));
  expect((await M.a.d.del(`/api/walks/${next.body.walk.id}`)).status).toBe(200);
  expect((await list('b')).some((x: any) => x.id === next.body.walk.id)).toBe(false);
});

test('a cancelled walk stays, marked, for the host and those who signed up, with its chat', async () => {
  const id = (await M.a.d.post('/api/walks', walk({ at: at(5), title: 'Отменим' }))).body.walk.id;
  await M.b.d.put(`/api/walks/${id}/going`);
  expect((await M.a.d.del(`/api/walks/${id}`)).status).toBe(200);
  expect((await list('a')).find((x: any) => x.id === id)).toMatchObject({ cancelled: true });
  expect((await list('b')).find((x: any) => x.id === id)).toMatchObject({ cancelled: true, going: [M.a.id, M.b.id] });
  // Moms who did not sign up no longer see it, and cannot sign up.
  expect((await list('c')).some((x: any) => x.id === id)).toBe(false);
  expect((await M.c.d.put(`/api/walks/${id}/going`)).status).toBe(404);
  // The chat stays: they can agree on another day.
  const chat = (await M.b.d.get('/api/chats')).body.chats.find((c: any) => c.walk === id);
  expect((await M.b.d.post(`/api/chats/${chat.id}/messages`, { text: 'Давайте в пятницу?' })).status).toBe(200);
  expect((await M.a.d.del(`/api/walks/${id}`)).status).toBe(200);
  // Leaving a cancelled walk takes it off her list.
  expect((await M.b.d.del(`/api/walks/${id}/going`)).status).toBe(200);
  expect((await list('b')).some((x: any) => x.id === id)).toBe(false);
});

// ---------- Свои места района ----------
test('an own place is seen by the moms of the same district, with who named it', async () => {
  const r = await M.a.d.post('/api/places', { name: 'сквер у ДК', x: 100, y: 120 });
  expect(r.status).toBe(200);
  expect(r.body.place).toMatchObject({ name: 'Сквер у ДК', x: 100, y: 120, mine: true });
  const seen = (await M.b.d.get('/api/places')).body.places.find((p: any) => p.id === r.body.place.id);
  expect(seen).toEqual({ id: r.body.place.id, name: 'Сквер у ДК', x: 100, y: 120, by: M.a.id, byName: 'Аня', mine: false });
  expect((await M.c.d.get('/api/places')).body.places.some((p: any) => p.id === r.body.place.id)).toBe(false);
  expect((await M.e.d.get('/api/places')).body.places).toEqual([]);
  // The same name in the district is the same place.
  const same = await M.b.d.post('/api/places', { name: 'Сквер у дк', x: 10, y: 10 });
  expect(same.body).toMatchObject({ existing: true, place: { id: r.body.place.id } });
});

test('own places: no addresses or phones, three at most, deleted only by her', async () => {
  const d = M.b.d;
  expect((await d.post('/api/places', { name: 'ул. Ленина, д. 5', x: 1, y: 1 })).body.error).toBe('place_unsafe');
  expect((await d.post('/api/places', { name: 'x'.repeat(41), x: 1, y: 1 })).body.error).toBe('place_long');
  expect((await d.post('/api/places', { name: 'Горка', x: 999, y: 1 })).body.error).toBe('bad_pin');
  for (const n of ['Горка', 'Фонтан', 'Лавочки у пруда']) expect((await d.post('/api/places', { name: n, x: 50, y: 50 })).status).toBe(200);
  expect((await d.post('/api/places', { name: 'Ещё одно', x: 50, y: 50 })).body.error).toBe('places_max');
  const mine = (await d.get('/api/places')).body.places.filter((p: any) => p.mine);
  const a = (await M.a.d.get('/api/places')).body.places.find((p: any) => p.mine);
  expect((await d.del(`/api/places/${a.id}`)).status).toBe(404);
  expect((await d.del(`/api/places/${mine[0].id}`)).status).toBe(200);
  expect((await d.get('/api/places')).body.places.filter((p: any) => p.mine)).toHaveLength(2);
});

test('a report hides the place for the mom who reported it and reaches the moderator', async () => {
  const p = (await M.a.d.get('/api/places')).body.places.find((x: any) => x.mine);
  expect((await M.b.d.post(`/api/places/${p.id}/report`)).status).toBe(200);
  expect((await M.b.d.get('/api/places')).body.places.some((x: any) => x.id === p.id)).toBe(false);
  expect((await M.a.d.get('/api/places')).body.places.some((x: any) => x.id === p.id)).toBe(true);
  expect((await sql`select kind, target from reports where kind = 'place'`)[0]).toEqual({ kind: 'place', target: p.id });
});

test('a deleted account takes her walks, places and sign-ups with it', async () => {
  const x = await mom(app, '9040000009', 'Катя', { district: 'voronezh/sovetskiy' });
  const w = await x.d.post('/api/walks', walk());
  await x.d.post('/api/places', { name: 'Песочница', x: 1, y: 1 });
  const a = await M.a.d.post('/api/walks', walk());
  await x.d.put(`/api/walks/${a.body.walk.id}/going`);
  await x.d.del('/api/me');
  expect((await list('b')).some((v: any) => v.id === w.body.walk.id)).toBe(false);
  expect((await M.b.d.get('/api/places')).body.places.some((p: any) => p.name === 'Песочница')).toBe(false);
  expect((await list('a')).find((v: any) => v.id === a.body.walk.id).going).toEqual([M.a.id]);
});

test('a walk at an own place of the district keeps its name, even for moms of other districts', async () => {
  const p = (await M.a.d.get('/api/places')).body.places.find((x: any) => x.mine);
  const r = await M.a.d.post('/api/walks', walk({ zone: p.id }));
  expect(r.status).toBe(200);
  expect(r.body.walk.place).toBe(p.name);
  // An own place of another district is not a place of hers.
  const other = await M.c.d.post('/api/places', { name: 'Беседка у школы', x: 10, y: 10 });
  expect((await M.a.d.post('/api/walks', walk({ zone: other.body.place.id }))).body.error).toBe('bad_zone');
  expect((await list('c')).find((x: any) => x.id === r.body.walk.id)).toMatchObject({ place: p.name, near: true });
});

test('ten upcoming walks per mom at most', async () => {
  const x = await mom(app, '9040000010', 'Лена', { district: 'voronezh/sovetskiy' });
  for (let i = 0; i < 10; i++) expect((await x.d.post('/api/walks', walk({ at: at(2 + i) }))).status).toBe(200);
  const r = await x.d.post('/api/walks', walk({ at: at(20) }));
  expect(r.status).toBe(409);
  expect(r.body.error).toBe('walks_max');
  // A cancelled walk does not count.
  await x.d.del(`/api/walks/${(await x.d.get('/api/walks')).body.walks.find((w: any) => w.host === x.id).id}`);
  expect((await x.d.post('/api/walks', walk({ at: at(20) }))).status).toBe(200);
});
