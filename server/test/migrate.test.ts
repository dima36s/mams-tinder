import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { SQL } from 'bun';
import { migrate } from '../src/migrate';
import { freshDb } from './helpers';

let sql: SQL;
beforeAll(async () => { sql = await freshDb('mr_test_migrate'); });
afterAll(async () => { await sql.close(); });

test('applies every migration to an empty database', async () => {
  const applied = await migrate(sql);
  expect(applied).toContain('001_places');
  expect(applied).toContain('002_accounts');
  expect(applied).toContain('003_nearby');
  expect(applied).toContain('004_walks');
  expect(applied).toContain('005_chats');
  expect(applied).toContain('006_walk_cancel');
  const tables = await sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`;
  expect(tables.map((t: { table_name: string }) => t.table_name)).toEqual(['blocks', 'chat_reads', 'chats', 'cities', 'districts', 'login_codes', 'messages', 'own_places', 'place_reports', 'reports', 'requests', 'schema_migrations', 'sessions', 'users', 'walk_going', 'walking', 'walks']);
});

test('a second run applies nothing', async () => {
  expect(await migrate(sql)).toEqual([]);
});

test('a district must belong to a known city', async () => {
  const err = await sql`insert into districts (id, city_id, name, kind) values ('x/y', 'x', 'Y', 'official')`.catch(e => e);
  expect(err.errno).toBe('23503');
});

test('a district kind is official or local only', async () => {
  await sql`insert into cities (id, name, region) values ('c', 'Город', 'Область')`;
  const err = await sql`insert into districts (id, city_id, name, kind) values ('c/d', 'c', 'Д', 'other')`.catch(e => e);
  expect(err.errno).toBe('23514');
});

test('one city cannot list the same district name twice', async () => {
  await sql`insert into districts (id, city_id, name, kind) values ('c/a', 'c', 'Центральный район', 'official')`;
  const err = await sql`insert into districts (id, city_id, name, kind) values ('c/b', 'c', 'Центральный район', 'local')`.catch(e => e);
  expect(err.errno).toBe('23505');
});
