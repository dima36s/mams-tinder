// Запуск: DATABASE_URL=postgres://… bun src/main.ts
// При старте применяет миграции и обновляет города и районы из js/places.js, затем отдаёт API и прототип.
// MF_DEV=1 — режим разработки: код из SMS приходит в ответе API, подтверждение — заглушка. Без него нужен MF_SECRET.
import { SQL } from 'bun';
import { createApp } from './app';
import { cleanup } from './auth';
import { migrate } from './migrate';
import { seedPlaces } from './seed';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Укажите DATABASE_URL, например postgres://postgres@127.0.0.1:5432/mama');
  process.exit(1);
}
const dev = process.env.MF_DEV === '1';
const secret = process.env.MF_SECRET;
if (!dev && (!secret || secret.length < 32)) {
  console.error('Укажите MF_SECRET (не короче 32 символов) или включите режим разработки MF_DEV=1');
  process.exit(1);
}
const sql = new SQL(url);
const applied = await migrate(sql);
const seeded = await seedPlaces(sql);
await cleanup(sql, new Date());
setInterval(() => { cleanup(sql, new Date()).catch(e => console.error('cleanup failed', e?.errno ?? e?.code ?? 'error')); }, 86_400_000);

const app = createApp({ sql, cfg: { dev, ...(secret ? { secret } : {}), origin: process.env.MF_ORIGIN, secureCookie: process.env.MF_SECURE_COOKIE === '1' } });
// За прокси (nginx, балансировщик облака) адрес мамы — первый в X-Forwarded-For. Адрес нужен только для лимитов и нигде не хранится.
const trustProxy = process.env.MF_TRUST_PROXY === '1';
const server = Bun.serve({
  port: Number(process.env.PORT ?? 8787), hostname: process.env.HOST ?? '127.0.0.1',
  fetch: (req, srv) => app.fetch(req, (trustProxy && req.headers.get('x-forwarded-for')?.split(',')[0].trim()) || srv.requestIP(req)?.address || '', srv),
  websocket: app.websocket
});
console.log(`Миграции: ${applied.length ? applied.join(', ') : 'новых нет'}. Городов: ${seeded.cities}, районов: ${seeded.districts}.${dev ? ' Режим разработки: SMS и подтверждение — заглушки.' : ''}`);
console.log(`Сервер: http://${server.hostname}:${server.port}`);
