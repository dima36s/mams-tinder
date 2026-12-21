// Запросы на знакомство и чаты: личный чат после принятого запроса, чат прогулки для записавшихся,
// писать и читать — только участницам, блокировка закрывает чат, адрес помечается модератору, лимиты новичкам.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { cleanup } from '../src/auth';
import { mom, setup, type App, type Device } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
const M: Record<string, { d: Device; id: string }> = {};
const H = 3_600_000, DAY = 24 * H;
const at = (hours: number) => new Date(time.now().getTime() + hours * H).toISOString();

beforeAll(async () => {
  ({ sql, app, time } = await setup('mr_test_chats'));
  M.a = await mom(app, '9050000001', 'Аня', { district: 'voronezh/sovetskiy' });
  M.b = await mom(app, '9050000002', 'Мария', { district: 'voronezh/sovetskiy' });
  M.c = await mom(app, '9050000003', 'Ольга', { district: 'voronezh/tsentralnyy' });
  M.e = await mom(app, '9050000005', 'Ирина', { city: { id: 'moskva' }, district: 'moskva/arbat' });
});
afterAll(async () => { await sql.close(); });

const reqs = async (who: string) => (await M[who].d.get('/api/requests')).body;
const chats = async (who: string) => (await M[who].d.get('/api/chats')).body.chats;
const pairWith = async (who: string, other: string) => (await chats(who)).find((c: any) => c.kind === 'pair' && c.with === M[other].id);
const say = (who: string, chat: string, text: string) => M[who].d.post(`/api/chats/${chat}/messages`, { text });
const read = async (who: string, chat: string) => (await M[who].d.get(`/api/chats/${chat}/messages`)).body.messages;

test('a request reaches her; accepting opens a chat that starts with the request', async () => {
  const r = await M.a.d.post('/api/requests', { to: M.b.id, text: 'Привет! Погуляем?' });
  expect(r.status).toBe(200);
  expect((await reqs('b')).in).toEqual([{ id: r.body.request.id, from: M.a.id, text: 'Привет! Погуляем?', at: time.now().toISOString(), join: false }]);
  expect((await reqs('a')).out).toEqual([{ id: r.body.request.id, to: M.b.id, text: 'Привет! Погуляем?', at: time.now().toISOString(), join: false }]);
  const ok = await M.b.d.post(`/api/requests/${r.body.request.id}/accept`);
  expect(ok.status).toBe(200);
  expect((await reqs('a')).out).toEqual([]);
  expect((await reqs('b')).in).toEqual([]);
  const chat = await pairWith('a', 'b');
  expect(chat).toMatchObject({ id: ok.body.chat.id, kind: 'pair', with: M.b.id, unread: 0, last: { from: M.a.id, text: 'Привет! Погуляем?' } });
  expect(await pairWith('b', 'a')).toMatchObject({ id: ok.body.chat.id, unread: 0 });
  expect((await read('b', chat.id)).map((m: any) => [m.from, m.text])).toEqual([[M.a.id, 'Привет! Погуляем?']]);
});

test('a declined request still looks sent to her, and she cannot send another', async () => {
  const r = await M.c.d.post('/api/requests', { to: M.a.id, text: 'Здравствуйте!', join: true });
  expect((await reqs('a')).in.map((x: any) => x.from)).toEqual([M.c.id]);
  expect((await M.a.d.post(`/api/requests/${r.body.request.id}/decline`)).status).toBe(200);
  expect((await reqs('a')).in).toEqual([]);
  expect((await reqs('c')).out).toMatchObject([{ id: r.body.request.id, to: M.a.id, join: true }]);
  expect((await M.c.d.post('/api/requests', { to: M.a.id })).body.error).toBe('request_exists');
  expect(await pairWith('c', 'a')).toBeUndefined();
});

test('who may ask whom', async () => {
  expect((await M.a.d.post('/api/requests', { to: M.a.id })).status).toBe(404);
  expect((await M.a.d.post('/api/requests', { to: M.e.id })).status).toBe(404);
  expect((await M.a.d.post('/api/requests', { to: 'nobody' })).status).toBe(404);
  expect((await M.a.d.post('/api/requests', { to: M.b.id })).body.error).toBe('contact');
  expect((await M.a.d.post('/api/requests', { to: M.c.id, text: 'x'.repeat(301) })).body.error).toBe('text_long');
  // She asked you before, even if you declined then: asking her back opens the chat at once.
  const back = await M.a.d.post('/api/requests', { to: M.c.id, text: 'Давайте!' });
  expect(back.status).toBe(200);
  expect((await read('c', back.body.chat.id)).map((m: any) => m.text)).toEqual(['Здравствуйте!', 'Давайте!']);
  expect((await reqs('c')).out).toEqual([]);
  // Your own request can be taken back; it disappears for both.
  const x = await mom(app, '9050000006', 'Лена', { district: 'voronezh/sovetskiy' });
  const q = await x.d.post('/api/requests', { to: M.b.id });
  expect((await reqs('b')).in.map((i: any) => i.from)).toContain(x.id);
  expect((await x.d.del(`/api/requests/${q.body.request.id}`)).status).toBe(200);
  expect((await reqs('b')).in.map((i: any) => i.from)).not.toContain(x.id);
  expect((await M.b.d.post(`/api/requests/${q.body.request.id}/accept`)).status).toBe(404);
});

test('twenty requests a day at most', async () => {
  const x = await mom(app, '9050000009', 'Зоя', { district: 'voronezh/sovetskiy' });
  const others = [];
  for (let i = 0; i < 21; i++) others.push(await mom(app, `90510000${String(i).padStart(2, '0')}`, 'Мама', { district: 'voronezh/sovetskiy' }));
  for (let i = 0; i < 20; i++) expect((await x.d.post('/api/requests', { to: others[i].id })).status).toBe(200);
  const no = await x.d.post('/api/requests', { to: others[20].id });
  expect(no.status).toBe(429);
  expect(no.body.error).toBe('too_often');
});

test('only the two moms read and write their chat; unread counts until she reads', async () => {
  const chat = (await pairWith('a', 'b')).id;
  expect((await say('a', chat, 'Завтра в 11 у пруда?')).status).toBe(200);
  expect((await pairWith('b', 'a')).unread).toBe(1);
  expect((await pairWith('b', 'a')).last).toMatchObject({ from: M.a.id, text: 'Завтра в 11 у пруда?' });
  expect((await M.b.d.post(`/api/chats/${chat}/read`)).status).toBe(200);
  expect((await pairWith('b', 'a')).unread).toBe(0);
  expect((await M.c.d.get(`/api/chats/${chat}/messages`)).status).toBe(404);
  expect((await say('c', chat, 'Привет')).status).toBe(404);
  expect((await say('e', chat, 'Привет')).status).toBe(404);
  expect((await say('a', chat, '   ')).body.error).toBe('empty');
  expect((await say('a', chat, 'x'.repeat(1001))).body.error).toBe('text_long');
  expect((await M.a.d.get('/api/chats/not-a-chat/messages')).status).toBe(404);
});

test('an address in a message is delivered and flagged for the moderator', async () => {
  const chat = (await pairWith('a', 'b')).id;
  const r = await say('a', chat, 'Заходи, кв. 12, второй подъезд');
  expect(r.status).toBe(200);
  expect(r.body.message.flagged).toBe(true);
  expect((await read('b', chat)).at(-1).text).toBe('Заходи, кв. 12, второй подъезд');
  expect(await sql`select reporter, kind, target from reports where kind = 'message'`).toEqual([{ reporter: null, kind: 'message', target: r.body.message.id }]);
  expect((await say('a', chat, 'У пруда в 11')).body.message.flagged).toBe(false);
});

test('a block closes the chat both ways at once; unblocking brings it back', async () => {
  const chat = (await pairWith('a', 'b')).id;
  await M.a.d.post('/api/blocks', { mom: M.b.id });
  expect(await pairWith('a', 'b')).toBeUndefined();
  expect(await pairWith('b', 'a')).toBeUndefined();
  expect((await say('b', chat, 'Ты где?')).status).toBe(404);
  expect((await M.b.d.post('/api/requests', { to: M.a.id })).status).toBe(404);
  await M.a.d.del('/api/blocks');
  expect((await pairWith('b', 'a')).id).toBe(chat);
});

test('a walk chat: the host and those who signed up; leaving the walk leaves the chat', async () => {
  const w = (await M.a.d.post('/api/walks', { at: at(25), title: 'Коляски', zone: 'w462551242', age: '6–12 мес' })).body.walk;
  const wc = async (who: string) => (await chats(who)).find((c: any) => c.kind === 'walk' && c.walk === w.id);
  expect(await wc('a')).toMatchObject({ kind: 'walk', walk: w.id, title: 'Коляски', last: null, unread: 0 });
  expect(await wc('b')).toBeUndefined();
  await M.b.d.put(`/api/walks/${w.id}/going`);
  await M.c.d.put(`/api/walks/${w.id}/going`);
  const id = (await wc('b')).id;
  expect((await say('b', id, 'Я приду!')).status).toBe(200);
  expect((await wc('a')).unread).toBe(1);
  expect((await say('c', id, 'И я')).status).toBe(200);
  // A block between two moms hides their messages from each other, not from the others.
  await M.b.d.post('/api/blocks', { mom: M.c.id });
  expect((await read('b', id)).map((m: any) => m.text)).toEqual(['Я приду!']);
  expect((await read('c', id)).map((m: any) => m.text)).toEqual(['И я']);
  expect((await read('a', id)).map((m: any) => [m.name, m.text])).toEqual([['Мария', 'Я приду!'], ['Ольга', 'И я']]);
  await M.b.d.del('/api/blocks');
  await M.c.d.del(`/api/walks/${w.id}/going`);
  expect(await wc('c')).toBeUndefined();
  expect((await say('c', id, 'Ещё тут?')).status).toBe(404);
  expect((await M.e.d.get(`/api/chats/${id}/messages`)).status).toBe(404);
});

test('a «Скрытая» mom stays visible to the moms she chats with and to the mom she asked', async () => {
  const x = await mom(app, '9050000010', 'Нина', { district: 'voronezh/sovetskiy' });
  const r = await x.d.post('/api/requests', { to: M.a.id, text: 'Привет' });
  await M.b.d.post('/api/requests', { to: x.id });
  await x.d.patch('/api/me', { visibility: 'hidden' });
  const sees = async (who: string) => (await M[who].d.get('/api/moms')).body.moms.some((m: any) => m.id === x.id);
  expect(await sees('a')).toBe(true);   // she asked Аня
  expect(await sees('c')).toBe(false);
  expect(await sees('b')).toBe(false);  // Мария asked her, not the other way round
  await M.a.d.post(`/api/requests/${r.body.request.id}/accept`);
  expect(await sees('a')).toBe(true);   // now they chat
});

test('a deleted account takes her messages and chats with it', async () => {
  const x = await mom(app, '9050000007', 'Катя', { district: 'voronezh/sovetskiy' });
  const r = await x.d.post('/api/requests', { to: M.b.id, text: 'Привет' });
  const chat = (await M.b.d.post(`/api/requests/${r.body.request.id}/accept`)).body.chat.id;
  await say('b', chat, 'Привет, Катя');
  await x.d.del('/api/me');
  expect((await chats('b')).some((c: any) => c.id === chat)).toBe(false);
  expect((await sql`select count(*)::int as n from messages where chat = ${chat}`)[0].n).toBe(0);
});

test('a new account writes up to 20 messages an hour, after the first day up to 120', async () => {
  const x = await mom(app, '9050000008', 'Вера', { district: 'voronezh/sovetskiy' });
  const r = await x.d.post('/api/requests', { to: M.b.id });
  const chat = (await M.b.d.post(`/api/requests/${r.body.request.id}/accept`)).body.chat.id;
  for (let i = 0; i < 20; i++) expect((await x.d.post(`/api/chats/${chat}/messages`, { text: `№${i}` })).status).toBe(200);
  const no = await x.d.post(`/api/chats/${chat}/messages`, { text: 'ещё' });
  expect(no.status).toBe(429);
  expect(no.body.error).toBe('too_often');
  time.add(DAY + H);
  for (let i = 0; i < 25; i++) expect((await x.d.post(`/api/chats/${chat}/messages`, { text: `№${i}` })).status).toBe(200);
});

test('old walks and their chats are cleaned up a week after the walk', async () => {
  const w = (await M.a.d.post('/api/walks', { at: at(2), title: 'Скоро', zone: 'w462551242', age: '6–12 мес' })).body.walk;
  const id = (await chats('a')).find((c: any) => c.walk === w.id).id;
  await say('a', id, 'Жду всех');
  time.add(8 * DAY);
  await cleanup(sql, time.now());
  expect((await sql`select count(*)::int as n from walks where id = ${w.id}`)[0].n).toBe(0);
  expect((await sql`select count(*)::int as n from chats where id = ${id}`)[0].n).toBe(0);
});
