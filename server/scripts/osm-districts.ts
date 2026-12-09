// Выгрузка микрорайонов, ЖК и кварталов города из OpenStreetMap — один раз, руками админа.
//   bun scripts/osm-districts.ts "Воронеж"
// Печатает строку для объекта `local` в js/places.js. Список нужно просмотреть глазами перед добавлением:
// в OpenStreetMap бывают сёла внутри городского округа и устаревшие названия.
// Данные OpenStreetMap — под лицензией ODbL: где они есть, под списком районов стоит «© участники OpenStreetMap».
// В работе приложения OpenStreetMap не вызывается.

type Element = { type: string; tags?: Record<string, string> };
const KINDS = new Set(['suburb', 'quarter', 'neighbourhood']);
const key = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

export const overpassQuery = (city: string) =>
  `[out:json][timeout:60];area["boundary"="administrative"]["name"="городской округ ${city}"]->.a;` +
  `nwr(area.a)["place"~"^(suburb|quarter|neighbourhood)$"]["name"];out tags;`;

// Названия мест нужных видов: без пустых, по одному разу (ё и е — одно), без уже известных официальных, по алфавиту.
export function placeNames(data: { elements: Element[] }, known: string[] = []): string[] {
  const seen = new Set(known.map(key));
  const out: string[] = [];
  for (const el of data.elements) {
    const name = el.tags?.name?.trim();
    if (!name || !KINDS.has(el.tags?.place ?? '')) continue;
    if (seen.has(key(name))) continue;
    seen.add(key(name));
    out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b, 'ru'));
}

if (import.meta.main) {
  const city = process.argv[2];
  if (!city) { console.error('Укажите город: bun scripts/osm-districts.ts "Воронеж"'); process.exit(1); }
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: overpassQuery(city) }) });
  if (!res.ok) { console.error(`Overpass ответил ${res.status}`); process.exit(1); }
  await import('../../js/places.js');
  const places = (globalThis as unknown as { MR_PLACES: { cities: { name: string; districts: { name: string }[] }[] } }).MR_PLACES;
  const known = (places.cities.find(c => c.name === city)?.districts ?? []).flatMap(d => [d.name, d.name.replace(/ район$/, '')]);
  console.log(`    ${JSON.stringify(city)}: ${JSON.stringify(placeNames(await res.json(), known))},`);
}
