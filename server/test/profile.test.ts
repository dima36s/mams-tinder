// Профиль: сервер повторяет все проверки прототипа; смена номера; удаление аккаунта; уборка неподтверждённых.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { cleanup } from '../src/auth';
import { device, mom, setup, signIn, type App } from './helpers';

let sql: SQL, app: App, time: { now: () => Date; add: (ms: number) => void };
beforeAll(async () => { ({ sql, app, time } = await setup('mr_test_profile')); });
afterAll(async () => { await sql.close(); });

let n = 0;
const verified = async () => {
  const d = device(app, { ip: `10.2.0.${++n}` });
  await signIn(d, `90200000${String(n).padStart(2, '0')}`);
  await d.post('/api/me/consent', { version: '2026-12' });
  await d.post('/api/verify/sber', { case: 'ok', name: 'Аня' });
  return d;
};

test('the profile is closed until the mom is verified', async () => {
  const d = device(app, { ip: '10.2.1.1' });
  await signIn(d, '9020001001');
  expect((await d.patch('/api/me', { about: 'Привет' })).body.error).toBe('not_verified');
});

test('a city from the list, a district of that city or the whole city', async () => {
  const d = await verified();
  const a = await d.patch('/api/me', { city: { id: 'voronezh' } });
  expect(a.body.me.city).toMatchObject({ id: 'voronezh', name: 'Воронеж' });
  expect(a.body.me.district).toBeNull();
  expect((await d.patch('/api/me', { district: 'moskva/arbat' })).body.error).toBe('bad_district');
  expect((await d.patch('/api/me', { district: 'voronezh/sovetskiy' })).body.me).toMatchObject({ district: 'voronezh/sovetskiy', area: 'Советский район' });
  expect((await d.patch('/api/me', { district: '' })).body.me).toMatchObject({ district: '', area: 'Весь город' });
  expect((await d.patch('/api/me', { city: { id: 'atlantida' } })).body.error).toBe('bad_city');
  // A city that is not on the list: the whole city, by its name.
  const c = await d.patch('/api/me', { city: { name: 'Борисоглебск', custom: true } });
  expect(c.body.me).toMatchObject({ city: { name: 'Борисоглебск', custom: true }, district: '', area: 'Весь город' });
  expect((await d.patch('/api/me', { city: { name: 'Город t.me/x', custom: true } })).body.error).toBe('bad_city');
});

test('children: month and year of birth, up to three years old, sex if given', async () => {
  const d = await verified();
  expect((await d.patch('/api/me', { children: [{ m: 4, y: 2026, sex: 'girl' }, { m: 1, y: 2025 }] })).body.me.children).toEqual([{ m: 4, y: 2026, sex: 'girl' }, { m: 1, y: 2025 }]);
  for (const bad of [[], [{ m: 13, y: 2026 }], [{ m: 1, y: 2030 }], [{ m: 1, y: 2019 }], [{ m: 1, y: 2026, sex: 'x' }], [{}, {}, {}, {}, {}]]) {
    expect((await d.patch('/api/me', { children: bad })).body.error).toBe('bad_children');
  }
});

test('interests: from the list, plus up to five own ones, short, without links or phones', async () => {
  const d = await verified();
  const ok = await d.patch('/api/me', { interests: ['Книги', 'Слинг', 'Вязание', 'вязание'] });
  expect(ok.body.me.interests).toEqual(['Книги', 'Слинг', 'Вязание']);
  expect((await d.patch('/api/me', { interests: ['мой канал t.me/mama'] })).body.error).toBe('interest_unsafe');
  expect((await d.patch('/api/me', { interests: ['x'.repeat(51)] })).body.error).toBe('interest_long');
  expect((await d.patch('/api/me', { interests: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map(x => 'Хобби ' + x) })).body.error).toBe('interest_many');
  expect((await d.patch('/api/me', { interests: [''] })).body.error).toBe('bad_interests');
});

test('times, about, status, settings and the usual place are checked', async () => {
  const d = await verified();
  const r = await d.patch('/api/me', { times: ['Утром', 'Вечером'], about: 'Гуляем в парке после сна.', visibility: 'hidden', settings: { invites: false, walkers: true }, zone: 'w12345' });
  expect(r.body.me).toMatchObject({ times: ['Утром', 'Вечером'], about: 'Гуляем в парке после сна.', visibility: 'hidden', settings: { invites: false, walkers: true }, zone: 'w12345' });
  expect((await d.patch('/api/me', { times: ['Ночью'] })).body.error).toBe('bad_times');
  expect((await d.patch('/api/me', { about: 'Пишите +7 912 345 67 89' })).body.error).toBe('about_unsafe');
  expect((await d.patch('/api/me', { about: 'x'.repeat(301) })).body.error).toBe('about_long');
  expect((await d.patch('/api/me', { visibility: 'now' })).body.error).toBe('bad_visibility');
  expect((await d.patch('/api/me', { zone: '../x' })).body.error).toBe('bad_zone');
  expect((await d.patch('/api/me', { phone: '9999999999' })).body.error).toBe('bad_field');
});

test('the profile is finished only with a city, a district, a child and a name', async () => {
  const d = await verified();
  expect((await d.patch('/api/me', { onboarded: true })).body.error).toBe('incomplete');
  await d.patch('/api/me', { city: { id: 'voronezh' }, district: 'voronezh/sovetskiy' });
  expect((await d.patch('/api/me', { onboarded: true })).body.error).toBe('incomplete');
  const r = await d.patch('/api/me', { children: [{ m: 4, y: 2026 }], onboarded: true });
  expect(r.body.me.onboarded).toBe(true);
  // The profile survives signing in on another phone.
  const phone = (await d.get('/api/me')).body.me.phone;
  time.add(61_000);
  const other = device(app, { ip: '10.2.9.9' });
  await signIn(other, phone);
  expect((await other.get('/api/me')).body.me).toMatchObject({ onboarded: true, district: 'voronezh/sovetskiy', children: [{ m: 4, y: 2026 }] });
});

test('a new number is checked with a code; a number of another account is not taken', async () => {
  const d = await verified();
  const sent = await d.post('/api/me/phone', { phone: '9029999901' });
  expect(sent.status).toBe(200);
  expect((await d.post('/api/me/phone/confirm', { code: sent.body.dev === '0000' ? '1111' : '0000' })).body.error).toBe('code_wrong');
  const ok = await d.post('/api/me/phone/confirm', { code: sent.body.dev });
  expect(ok.body.me.phone).toBe('9029999901');
  const other = await verified();
  time.add(61_000);
  const s2 = await other.post('/api/me/phone', { phone: '9029999901' });
  expect((await other.post('/api/me/phone/confirm', { code: s2.body.dev })).body.error).toBe('phone_taken');
});

test('deleting the account removes it and every session; the same number later is a new account', async () => {
  const { d, id } = await mom(app, '9020002001', 'Аня');
  const second = device(app, { ip: '10.2.3.1' });
  time.add(61_000);
  await signIn(second, '9020002001');
  expect((await d.del('/api/me')).status).toBe(200);
  expect((await d.get('/api/me')).status).toBe(401);
  expect((await second.get('/api/me')).status).toBe(401);
  expect((await sql`select 1 from users where id = ${id}`).length).toBe(0);
  time.add(61_000);
  const again = device(app, { ip: '10.2.3.2' });
  const r = await signIn(again, '9020002001');
  expect(r.me.id).not.toBe(id);
  expect(r.me.verifiedBy).toBeNull();
});

test('development: a subscription can be switched on and off for checks', async () => {
  const d = await verified();
  expect((await d.post('/api/dev/sub', { on: true })).body.me.sub).toEqual({ active: true });
  expect((await d.post('/api/dev/sub', { on: false })).body.me.sub).toEqual({ active: false });
});

test('unverified accounts and old codes are cleared after 30 days', async () => {
  const d = device(app, { ip: '10.2.4.1' });
  const r = await signIn(d, '9020003001');
  await cleanup(sql, new Date(time.now().getTime() + 29 * 86_400_000));
  expect((await sql`select 1 from users where id = ${r.me.id}`).length).toBe(1);
  await cleanup(sql, new Date(time.now().getTime() + 31 * 86_400_000));
  expect((await sql`select 1 from users where id = ${r.me.id}`).length).toBe(0);
  expect((await sql`select count(*)::int as n from login_codes where created_at < ${new Date(time.now().getTime() + 31 * 86_400_000 - 86_400_000)}`)[0].n).toBe(0);
});
