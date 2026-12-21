// Запросы к Overpass для выгрузки мест района. Названия попадают внутрь запроса, поэтому проверяются.
import { askOverpass, snippet } from '../overpass-servers';
export { OVERPASS_URLS, resetOverpassServer } from '../overpass-servers';

export type Target = { kind: 'district' | 'city'; name: string; lat: number; lon: number };
type Rel = { type: string; id: number; tags?: Record<string, string> };

// Letters, digits, spaces, hyphens and «» — nothing that could end a quoted string or a regex.
export function nameArg(raw: string): string {
  if (typeof raw !== 'string' || /[\u0000-\u001f\u007f]/.test(raw)) throw new Error('Название — без управляющих символов');
  const s = raw.trim();
  if (!/^[А-ЯЁа-яёA-Za-z0-9«»][А-ЯЁа-яёA-Za-z0-9«» -]{0,59}$/.test(s)) throw new Error(`Название — буквы, цифры, пробелы, дефисы и «», до 60 символов: ${raw}`);
  return s;
}
const coord = (v: number) => { if (!Number.isFinite(v) || Math.abs(v) > 180) throw new Error('Неверные координаты'); return v; };

// How a district's name may be written in OpenStreetMap: «район Арбат», «муниципальный округ Арбат», «Академический район»;
// a Moscow okrug is «Новомосковский административный округ».
export function districtPattern(raw: string): string {
  const base = nameArg(raw).replace(/ район$/, '').replace(/ округ$/, ' (административный )?округ');
  return `^(район |муниципальный округ |поселение )?${base}( район)?$`;
}

// A district by its name near the city centre (the same name exists in many cities); a city: every boundary around
// its centre, the name is matched in pickBoundary (it may be an adjective: «Челябинский городской округ»).
export function findQuery(t: Target): string {
  const lat = coord(t.lat), lon = coord(t.lon);
  if (t.kind === 'district') {
    return `[out:json][timeout:60];rel["boundary"="administrative"]["name"~"${districtPattern(t.name)}",i](around:40000,${lat},${lon});out tags bb;`;
  }
  nameArg(t.name);
  return `[out:json][timeout:60];is_in(${lat},${lon})->.a;rel(pivot.a)["boundary"="administrative"]["admin_level"~"^([4-9]|10)$"];out tags bb;`;
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
// A region, a republic or a rural district around the city is never the city.
const NOT_CITY = /(^|[\s-])(область|край|республика|район)($|[\s-])/;
// The city's own boundary by its name: «Воронеж», «городской округ Воронеж», «городской округ город Нижний Тагил»,
// «муниципальное образование город Энгельс».
function namedFor(relName: string, city: string): boolean {
  const n = norm(relName), c = norm(city);
  return !NOT_CITY.test(n) && (n === c || n.endsWith(` ${c}`));
}
// Only when no boundary carries the name: an adjective, «Челябинский городской округ» (the stem: «Пермь» → «перм»).
function adjectiveFor(relName: string, city: string): boolean {
  const n = norm(relName), stem = norm(city).replace(/[аеиоуыьэюяй]$/, '');
  return !NOT_CITY.test(n) && stem.length >= 3 && n.includes(stem);
}

// District: the district level first (8, then 9, 10, 7; 5 is Saint Petersburg's districts, before 6 — the districts of
// Leningrad Oblast around it). City: the widest boundary named for the city, so no part of it is left out;
// an adjective only when none is (cities exported before keep the same boundary).
export function pickBoundary<T extends Rel>(els: T[], kind: Target['kind'], city = ''): T | null {
  const rels = (els ?? []).filter(e => e?.type === 'relation' && e.tags?.name);
  const lvl = (e: T) => Number(e.tags?.admin_level ?? 99);
  if (kind === 'district') {
    const order = [8, 9, 10, 7, 5, 6];
    return rels.filter(e => order.includes(lvl(e))).sort((a, b) => order.indexOf(lvl(a)) - order.indexOf(lvl(b)))[0] ?? null;
  }
  const widest = (test: (n: string, c: string) => boolean) =>
    rels.filter(e => lvl(e) >= 4 && test(e.tags!.name, city)).sort((a, b) => lvl(a) - lvl(b))[0] ?? null;
  return widest(namedFor) ?? widest(adjectiveFor);
}

// Everything the file needs, in one query: places with their centres, named streets with their lines, green, water,
// houses with an address (street + number, for the meeting place), the outline.
export function featuresQuery(relId: number): string {
  if (!Number.isSafeInteger(relId) || relId <= 0) throw new Error('Неверный номер границы');
  const area = 3_600_000_000 + relId;
  return `[out:json][timeout:300][maxsize:1073741824];area(id:${area})->.d;` +
    '(nwr(area.d)["leisure"~"^(park|garden|stadium)$"];nwr(area.d)["leisure"="playground"]["name"];nwr(area.d)["place"="square"]["name"];' +
    'nwr(area.d)["amenity"~"^(community_centre|arts_centre)$"]["name"];nwr(area.d)["shop"="mall"]["name"];);out tags center bb;' +
    'way(area.d)["highway"~"^(trunk|primary|secondary|tertiary|residential|living_street|unclassified|pedestrian)$"]["name"];out geom;' +
    '(way(area.d)["leisure"~"^(park|garden)$"];rel(area.d)["leisure"~"^(park|garden)$"];way(area.d)["landuse"="forest"];' +
    'way(area.d)["natural"~"^(wood|water)$"];rel(area.d)["natural"="water"];way(area.d)["waterway"~"^(river|canal)$"];);out geom;' +
    'way(area.d)["addr:housenumber"]["addr:street"];out tags center;node(area.d)["addr:housenumber"]["addr:street"];out;' +
    `rel(id:${relId});out geom;`;
}

// A request with a time and size limit, so a stuck or huge answer cannot hang the export. A busy server is retried;
// a server that is down or answers nonsense is skipped for the next one in the fixed list.
export async function postOverpass(query: string, opts: Parameters<typeof askOverpass>[2] = {}) {
  return askOverpass(query, text => {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new Error(`ответил не JSON${snippet(text)}`); }
    if (!data || !Array.isArray((data as { elements?: unknown }).elements)) throw new Error('в ответе нет списка elements');
    return data as { elements: unknown[]; remark?: string };
  }, opts);
}
