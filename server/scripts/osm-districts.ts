// Выгрузка микрорайонов, ЖК и кварталов города из OpenStreetMap — один раз, руками админа.
//   bun scripts/osm-districts.ts "Воронеж"
// Печатает строку для объекта `local` в js/places.js. Скрипт ничего не записывает сам: список нужно просмотреть
// глазами и вставить руками — в OpenStreetMap бывают сёла внутри городского округа и устаревшие названия.
// Данные OpenStreetMap — под лицензией ODbL: где они есть, под списком районов стоит «© участники OpenStreetMap».
// В работе приложения OpenStreetMap не вызывается.

type Element = { type: string; tags?: Record<string, string> };
type Overpass = { elements: Element[] };

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'; // адрес зашит: аргументы его не меняют
const KINDS = new Set(['suburb', 'quarter', 'neighbourhood']);
const MAX_NAME = 80;
const key = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

// Название города попадает внутрь запроса Overpass в кавычках, поэтому только буквы, пробелы и дефисы.
export function cityArg(raw: string): string {
  const city = String(raw ?? '').trim();
  if (!/^[А-ЯЁа-яёA-Za-z][А-ЯЁа-яёA-Za-z -]{0,59}$/.test(city)) {
    throw new Error('Название города — буквы, пробелы и дефисы, до 60 символов. Например: "Воронеж"');
  }
  return city;
}

export const overpassQuery = (city: string) =>
  `[out:json][timeout:60];area["boundary"="administrative"]["name"="городской округ ${cityArg(city)}"]->.a;` +
  `nwr(area.a)["place"~"^(suburb|quarter|neighbourhood)$"]["name"];out tags;`;

export function parseOverpass(text: string): Overpass {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('Overpass ответил не JSON'); }
  if (!data || !Array.isArray((data as Overpass).elements)) throw new Error('В ответе Overpass нет списка elements');
  return data as Overpass;
}

// Названия мест нужных видов: без пустых, слишком длинных и с управляющими символами, по одному разу (ё и е — одно),
// без уже известных официальных, по алфавиту.
export function placeNames(data: Overpass, known: string[] = []): string[] {
  const seen = new Set(known.map(key));
  const out: string[] = [];
  for (const el of data.elements) {
    const name = typeof el?.tags?.name === 'string' ? el.tags.name.trim() : '';
    if (!name || name.length > MAX_NAME || /[\u0000-\u001f\u007f\u2028\u2029]/.test(name)) continue;
    if (!KINDS.has(el.tags?.place ?? '')) continue;
    if (seen.has(key(name))) continue;
    seen.add(key(name));
    out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b, 'ru'));
}

// Запрос с ограничением времени и размера ответа: зависший или огромный ответ не повесит скрипт.
export async function fetchOverpass(city: string, { fetch: get = fetch, timeoutMs = 90_000, maxBytes = 10 * 1024 * 1024 } = {}): Promise<Overpass> {
  const res = await get(OVERPASS_URL, { method: 'POST', body: new URLSearchParams({ data: overpassQuery(city) }), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  if (!res.ok) throw new Error(`Overpass ответил ${res.status}`);
  if (Number(res.headers.get('content-length') ?? 0) > maxBytes) throw new Error('Ответ Overpass слишком большой');
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error('Ответ Overpass слишком большой'); }
    chunks.push(value);
  }
  return parseOverpass(new TextDecoder().decode(Buffer.concat(chunks)));
}

if (import.meta.main) {
  try {
    const city = cityArg(process.argv[2] ?? '');
    const data = await fetchOverpass(city);
    await import('../../js/places.js');
    const places = (globalThis as unknown as { MR_PLACES: { cities: { name: string; districts: { name: string }[] }[] } }).MR_PLACES;
    const known = (places.cities.find(c => c.name === city)?.districts ?? []).flatMap(d => [d.name, d.name.replace(/ район$/, '')]);
    console.log(`    ${JSON.stringify(city)}: ${JSON.stringify(placeNames(data, known))},`);
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}
