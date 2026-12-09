import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { migrate } from '../src/migrate';
import { loadPlaces, seedPlaces } from '../src/seed';
import { freshDb } from './helpers';

let sql: SQL;
beforeAll(async () => { sql = await freshDb('mr_test_seed'); await migrate(sql); });
afterAll(async () => { await sql.close(); });

const count = async (table: 'cities' | 'districts') => Number((await sql.unsafe(`select count(*)::int as n from ${table}`))[0].n);

test('fills the base with every city and district from js/places.js', async () => {
  const places = await loadPlaces();
  const districts = places.cities.reduce((n, c) => n + c.districts.length, 0);
  expect(await seedPlaces(sql, places)).toEqual({ cities: places.cities.length, districts });
  expect(await count('cities')).toBe(110);
  expect(await count('districts')).toBe(districts);
  const [v] = await sql`select name, kind, city_id from districts where id = 'voronezh/sovetskiy'`;
  expect(v).toEqual({ name: 'Советский район', kind: 'official', city_id: 'voronezh' });
});

test('seeding again changes nothing and picks up renamed districts', async () => {
  const places = await loadPlaces();
  const before = await count('districts');
  const voronezh = places.cities.find(c => c.id === 'voronezh')!;
  const renamed = { ...places, cities: places.cities.map(c => c === voronezh ? { ...c, districts: c.districts.map(d => d.id === 'voronezh/sovetskiy' ? { ...d, name: 'Советский р-н' } : d) } : c) };
  await seedPlaces(sql, renamed);
  expect(await count('districts')).toBe(before);
  const [v] = await sql`select name from districts where id = 'voronezh/sovetskiy'`;
  expect(v.name).toBe('Советский р-н');
});
