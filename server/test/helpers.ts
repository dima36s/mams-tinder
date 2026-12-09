// Каждый файл тестов получает свою чистую базу на локальном PostgreSQL.
import { SQL } from 'bun';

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
