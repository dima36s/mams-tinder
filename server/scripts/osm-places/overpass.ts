// Запросы к Overpass для выгрузки мест района. Названия попадают внутрь запроса, поэтому проверяются.
import { OVERPASS_URL } from '../osm-districts';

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

// A district by its name near the city centre (the same name exists in many cities); a city by the areas around its centre.
export function findQuery(t: Target): string {
  const lat = coord(t.lat), lon = coord(t.lon), name = nameArg(t.name);
  if (t.kind === 'district') {
    const base = name.replace(/ район$/, '');
    return `[out:json][timeout:60];rel["boundary"="administrative"]["name"~"^(район |муниципальный округ |поселение )?${base}( район)?$",i](around:40000,${lat},${lon});out tags bb;`;
  }
  return `[out:json][timeout:60];is_in(${lat},${lon})->.a;rel(pivot.a)["boundary"="administrative"]["name"~"^(городской округ |город |муниципальное образование )?${name}$",i];out tags bb;`;
}

// District: the district level first (8, then 9, 10, 7). City: the widest level, so no part of the city is left out.
export function pickBoundary<T extends Rel>(els: T[], kind: Target['kind']): T | null {
  const rels = (els ?? []).filter(e => e?.type === 'relation' && e.tags?.name);
  const lvl = (e: T) => Number(e.tags?.admin_level ?? 99);
  if (kind === 'district') {
    const order = [8, 9, 10, 7, 6];
    return rels.filter(e => order.includes(lvl(e))).sort((a, b) => order.indexOf(lvl(a)) - order.indexOf(lvl(b)))[0] ?? null;
  }
  return rels.filter(e => lvl(e) >= 4).sort((a, b) => lvl(a) - lvl(b))[0] ?? null;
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

// A request with a time and size limit, so a stuck or huge answer cannot hang the export. Busy server → wait and retry.
export async function postOverpass(query: string, { fetch: get = fetch, timeoutMs = 360_000, maxBytes = 400 * 1024 * 1024, retries = 3, wait = (ms: number) => Bun.sleep(ms) } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await get(OVERPASS_URL, {
      method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      headers: { 'User-Agent': 'MommyFlow places export (github.com/dima36s/mams-tinder)' }
    });
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < retries) { await wait(20_000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`Overpass ответил ${res.status}`);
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
    let data: unknown;
    try { data = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))); } catch { throw new Error('Overpass ответил не JSON'); }
    if (!data || !Array.isArray((data as { elements?: unknown }).elements)) throw new Error('В ответе Overpass нет списка elements');
    return data as { elements: unknown[]; remark?: string };
  }
}
