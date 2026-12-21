// Выгрузка мест районов из OpenStreetMap в data/places/ — заранее, руками админа. В работе приложения OpenStreetMap не вызывается.
//   bun scripts/osm-places.ts                              — все города и районы из js/places.js
//   bun scripts/osm-places.ts ekaterinburg voronezh        — только эти города, со всеми их районами
//   bun scripts/osm-places.ts ekaterinburg/akademicheskiy  — один район (файл всего города не пересобирается)
// На каждый район — файл с местами (парки, скверы, набережные, стадионы, площадки, ДК, ТЦ), улицами для поиска и схемой.
// У города с районами файл «Весь город» собирается из файлов районов, без новых запросов.
// Данные OpenStreetMap — под лицензией ODbL; источник записан в каждом файле и подписан на схеме.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { collect, fileName, mergeFeatures, toFile, type Features } from './osm-places/build';
import { featuresQuery, findQuery, pickBoundary, postOverpass, type Target } from './osm-places/overpass';

type District = { id: string; name: string; kind: string };
type City = { id: string; name: string; lat: number; lon: number; districts: District[] };

const OUT = join(import.meta.dir, '..', '..', 'data', 'places');
const PAUSE_MS = 2_000; // between requests, to be polite to the public Overpass server
const date = new Date().toISOString().slice(0, 10);

async function features(t: Target): Promise<Features | null> {
  const found = await postOverpass(findQuery(t)); await Bun.sleep(PAUSE_MS);
  const rel = pickBoundary(found.elements as { type: string; id: number; tags?: Record<string, string> }[], t.kind, t.name);
  if (!rel) return null;
  const data = await postOverpass(featuresQuery(rel.id)); await Bun.sleep(PAUSE_MS);
  if (data.remark) console.warn(`  ${t.name}: ${data.remark}`);
  return collect(data.elements as Parameters<typeof collect>[0]);
}

async function write(f: Features, meta: Parameters<typeof toFile>[1]) {
  const file = toFile(f, meta);
  const text = JSON.stringify(file);
  await Bun.write(join(OUT, fileName(meta.id)), text);
  console.log(`  ${meta.id}: ${file.places.length} мест, ${file.streets.length} улиц, ${Math.round(text.length / 1024)} КБ`);
}

if (import.meta.main) {
  await import('../../js/places.js');
  const cities = (globalThis as unknown as { MR_PLACES: { cities: City[] } }).MR_PLACES.cities;
  const args = process.argv.slice(2);
  const wanted = (id: string) => !args.length || args.includes(id);
  await mkdir(OUT, { recursive: true });
  const failed: string[] = [];

  for (const c of cities) {
    const official = c.districts.filter(d => d.kind === 'official');
    const picked = official.filter(d => wanted(c.id) || wanted(d.id));
    if (!picked.length && !wanted(c.id)) continue;
    console.log(c.name);
    if (!official.length) {
      try {
        const f = await features({ kind: 'city', name: c.name, lat: c.lat, lon: c.lon });
        if (f) await write(f, { id: c.id, name: 'Весь город', city: c.name, date, maxPlaces: 200 });
        else { failed.push(c.id); console.warn(`  ${c.id}: граница города не найдена`); }
      } catch (err) { failed.push(c.id); console.warn(`  ${c.id}: ${(err as Error).message}`); }
      continue;
    }
    const done: Features[] = [];
    for (const d of picked) {
      try {
        const f = await features({ kind: 'district', name: d.name, lat: c.lat, lon: c.lon });
        if (!f) { failed.push(d.id); console.warn(`  ${d.id}: граница района не найдена`); continue; }
        await write(f, { id: d.id, name: d.name, city: c.name, date });
        done.push(f);
      } catch (err) { failed.push(d.id); console.warn(`  ${d.id}: ${(err as Error).message}`); }
    }
    // «Весь город» only when every district was exported, so it never misses one (or carries a wrong one).
    if (wanted(c.id) && done.length && done.length === picked.length) await write(mergeFeatures(done), { id: c.id, name: 'Весь город', city: c.name, date, maxPlaces: 200 });
  }
  if (failed.length) { console.error(`Не выгружены (${failed.length}): ${failed.join(', ')}`); process.exit(1); }
}
