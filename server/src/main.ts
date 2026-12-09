// Запуск: DATABASE_URL=postgres://… bun src/main.ts
// При старте применяет миграции и обновляет города и районы из js/places.js, затем отдаёт API и прототип.
import { SQL } from 'bun';
import { createApp } from './app';
import { migrate } from './migrate';
import { seedPlaces } from './seed';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Укажите DATABASE_URL, например postgres://postgres@127.0.0.1:5432/mama');
  process.exit(1);
}
const sql = new SQL(url);
const applied = await migrate(sql);
const seeded = await seedPlaces(sql);
const app = createApp({ sql });
const server = Bun.serve({ port: Number(process.env.PORT ?? 8787), hostname: process.env.HOST ?? '127.0.0.1', fetch: app.fetch });
console.log(`Миграции: ${applied.length ? applied.join(', ') : 'новых нет'}. Городов: ${seeded.cities}, районов: ${seeded.districts}.`);
console.log(`Сервер: http://${server.hostname}:${server.port}`);
