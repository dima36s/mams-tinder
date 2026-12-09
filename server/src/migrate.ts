// Применяет SQL-файлы из db/migrations по порядку имён. Каждый файл — в своей транзакции.
// Блокировка не даёт двум запущенным серверам применять миграции одновременно.
import type { SQL } from 'bun';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const MIGRATIONS_DIR = join(import.meta.dir, '..', 'db', 'migrations');
const LOCK = 7_207_001;

export async function migrate(sql: SQL, dir = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  return sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(${LOCK})`;
    await tx`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await tx`select version from schema_migrations`).map((r: { version: string }) => r.version));
    const applied: string[] = [];
    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      if (done.has(version)) continue;
      await tx.unsafe(await Bun.file(join(dir, file)).text());
      await tx`insert into schema_migrations (version) values (${version})`;
      applied.push(version);
    }
    return applied;
  });
}
