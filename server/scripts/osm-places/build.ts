// Места, улицы и схема района из ответа Overpass. Только вычисления, без сети: всё проверяется на тестовом ответе.
// Данные OpenStreetMap — под лицензией ODbL: в файле есть строка источника, в приложении — подпись «© участники OpenStreetMap».

type LL = { lat: number; lon: number };
type Bounds = { minlat: number; minlon: number; maxlat: number; maxlon: number };
export type Element = {
  type: string; id: number; tags?: Record<string, string>;
  lat?: number; lon?: number; center?: LL; bounds?: Bounds; geometry?: LL[];
  members?: { type: string; role?: string; geometry?: LL[] }[];
};
const LAYERS = ['edge', 'green', 'water', 'river', 'major', 'roads'] as const;
type Layer = typeof LAYERS[number];
type RawPlace = { id: string; n: string; t: string; lat: number; lon: number; a: number; g?: 1 };
type RawStreet = { n: string; lines: LL[][] };
type RawHouse = { s: string; n: string; lat: number; lon: number };
export type Features = { places: RawPlace[]; streets: RawStreet[]; houses: RawHouse[]; shapes: Record<Layer, { pts: LL[]; closed: boolean }[]>; box: Bounds | null };
export type PlaceOut = { id: string; n: string; t: string; x: number; y: number; a: number; g?: 1 };
export type FileOut = {
  v: 1; id: string; name: string; city: string; date: string; source: string;
  box: [number, number]; k: number; places: PlaceOut[]; streets: { n: string; p: [number, number][] }[];
  houses: Record<string, [string, number, number][]>; shape: Record<Layer, string>;
};

const M_PER_DEG = 111_195;
const W = 360, H = 290, PAD = 10;
const MAX_NAME = 80;
const NEAR_STREET_M = 250; // a place without a name is named by a street at most this far away
const MAX_STREET_POINTS = 10;
const MAX_HOUSES = 30_000; // per file; a district has a few thousand
// A house number as people write it: «20», «2а», «22к1», «20/1», «5 корпус 2». It must start with a digit.
const HOUSE_NO = /^[0-9][0-9А-Яа-яЁёA-Za-z\/ .-]{0,15}$/;
const houseCmp = (a: string, b: string) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b, 'ru');
const STREETS = /^(trunk|primary|secondary|tertiary|residential|living_street|unclassified|pedestrian)$/;
const MAJOR = /^(trunk|primary|secondary)$/;
const KIND_WEIGHT: Record<string, number> = { Парк: 6, Набережная: 5, Сквер: 4, Бульвар: 4, Сад: 3, Площадь: 3, Стадион: 3, Площадка: 2, ДК: 1, ТЦ: 1 };
// Words that already say what the place is: «Зелёная роща» is clearly a park, «Берёзки» is not.
// «парк» may sit inside a word (Дендропарк, Лесопарк); the others start a word, and «сад», «лес», «бор» are whole words
// («Шелест», «Борисоглебский», «Посадки» are not). A mall's own words are its own: a mall named «Парк» is still a ТЦ.
const word = (words: string) => new RegExp(`(^|[\\s«"(-])(${words})`, 'i');
const OUTDOOR = (s: string) => /парк|сквер|бульвар|пкио/i.test(s)
  || word('рощ|аллея|площад|набережн|стадион|усадьба|остров|пляж|(сад|лес|бор)(?=$|[\\s»",.])').test(s);
const KIND_WORDS: Record<string, (s: string) => boolean> = {
  Парк: OUTDOOR, Сквер: OUTDOOR, Сад: OUTDOOR, Бульвар: OUTDOOR, Площадь: OUTDOOR,
  Стадион: s => OUTDOOR(s) || /арена|спорт/i.test(s), Площадка: s => OUTDOOR(s) || /площадк/i.test(s), ДК: () => true,
  ТЦ: s => word('тц|трц|трк|тк|тд|тдц|ток|тоц|торгов|универмаг|пассаж|рынок|гостин').test(s) || /mall|молл|plaza|плаза/i.test(s)
};

const key = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const cleanName = (raw: unknown) => {
  if (typeof raw !== 'string') return '';
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(raw)) return '';
  const s = raw.trim().replace(/\s+/g, ' ');
  return s.length <= MAX_NAME ? s : '';
};
const CYR = /[А-Яа-яЁё]/;
// A place's name as OpenStreetMap has it, made readable: "…", „…“, `…` → «…» (an apostrophe inside a word stays),
// quotes balanced, a name wholly in quotes unwrapped, a stray full stop after a word dropped (initials and «гг.» kept).
export function tidyName(raw: string): string {
  let s = raw.replace(/(\p{L})`(\p{L})/gu, '$1’$2').replace(/[“”„`]/g, '"');
  s = s.replace(/"/g, (_m, i: number) => (i === 0 || /[\s(«\-–—]/.test(s[i - 1]) ? '«' : '»'));
  let depth = 0, out = '';
  for (const ch of s) {
    if (ch === '«') depth++;
    else if (ch === '»') { if (!depth) continue; depth--; }
    out += ch;
  }
  s = (out + '»'.repeat(depth)).trim();
  if (/^«[^«»]*»$/.test(s)) s = s.slice(1, -1).trim();
  return s.replace(/(\s[А-Яа-яЁёA-Za-z]{3,})\.$/, '$1');
}
// The name to show: the Russian one when the main one has no Russian letters, then tidied.
const placeName = (tags: Record<string, string>) => {
  const main = cleanName(tags.name), ru = cleanName(tags['name:ru']);
  const n = main && !CYR.test(main) && CYR.test(ru) ? ru : main;
  return n && tidyName(n);
};
const boundsArea = (b?: Bounds) => !b ? 0
  : (b.maxlat - b.minlat) * M_PER_DEG * (b.maxlon - b.minlon) * M_PER_DEG * Math.cos((b.minlat + b.maxlat) / 2 * Math.PI / 180);
const boundsOf = (pts: LL[]): Bounds => ({
  minlat: Math.min(...pts.map(p => p.lat)), maxlat: Math.max(...pts.map(p => p.lat)),
  minlon: Math.min(...pts.map(p => p.lon)), maxlon: Math.max(...pts.map(p => p.lon))
});

// ---------- Streets: «на улице Павла Шаманова», «на Академической улице», «в Тихом переулке» ----------
const TYPES: Record<string, [string, string]> = {
  улица: ['улице', 'на'], проспект: ['проспекте', 'на'], бульвар: ['бульваре', 'на'], переулок: ['переулке', 'в'],
  набережная: ['набережной', 'на'], площадь: ['площади', 'на'], шоссе: ['шоссе', 'на'], проезд: ['проезде', 'в'],
  тупик: ['тупике', 'в'], аллея: ['аллее', 'на'], тракт: ['тракте', 'на'], линия: ['линии', 'на'], дорога: ['дороге', 'на']
};
// An adjective before the street type, in the prepositional case: Академическая → Академической, Тихий → Тихом.
const adjOn = (w: string) => {
  if (/^\d+-я$/.test(w)) return w.replace(/-я$/, '-й');
  if (/^\d+-[йе]$/.test(w)) return w.replace(/-[йе]$/, '-м');
  if (/яя$/.test(w)) return w.slice(0, -2) + 'ей';
  if (/ая$/.test(w)) return w.slice(0, -2) + 'ой';
  if (/ее$/.test(w)) return w.slice(0, -2) + 'ем';
  if (/ое$/.test(w)) return w.slice(0, -2) + 'ом';
  if (/[ыо]й$/.test(w)) return w.slice(0, -2) + 'ом';
  if (/ий$/.test(w)) return w.slice(0, -2) + (/[гкхжшчщц]ий$/.test(w) ? 'ом' : 'ем');
  return w;
};
export function streetOn(name: string): string | null {
  const words = name.trim().split(/\s+/);
  const i = words.findIndex(w => Object.hasOwn(TYPES, w.toLowerCase()));
  if (i < 0) return null;
  const [form, prep] = TYPES[words[i].toLowerCase()];
  const type = words[i][0] === words[i][0].toUpperCase() ? cap(form) : form;
  return `${prep} ${[...words.slice(0, i).map(adjOn), type, ...words.slice(i + 1)].join(' ')}`;
}

// ---------- What a place is ----------
function classify(tags: Record<string, string>, name: string, area: number): string | null {
  if (tags.leisure === 'park') {
    if (name) return /сквер/i.test(name) ? 'Сквер' : /бульвар/i.test(name) ? 'Бульвар' : /(^|\s)сад(\s|$)/i.test(name) ? 'Сад' : 'Парк';
    return area < 1500 ? null : area < 30_000 ? 'Сквер' : 'Парк';
  }
  if (tags.leisure === 'garden') return name ? 'Сад' : null; // unnamed gardens are mostly private
  if (tags.leisure === 'stadium') return name || area >= 1500 ? 'Стадион' : null;
  if (tags.leisure === 'playground') return name ? 'Площадка' : null;
  if (tags.place === 'square') return name ? 'Площадь' : null;
  if (/^(community_centre|arts_centre)$/.test(tags.amenity ?? '')) return /дом культуры|дворец культуры|(^|[\s«"])дк([\s»"]|$)/i.test(name) ? 'ДК' : null;
  if (tags.shop === 'mall') return name ? 'ТЦ' : null;
  return null;
}
// The kind goes in front unless the name already says it («Сквер «Баранка»», «ТД «Енисей»», «Дендропарк ВГАУ»).
// A one-word name in capitals («ДЕНДРОПАРК») is lowered; malls and ДК keep theirs (they are brands: «ДК ЧГУ»).
const display = (kind: string, raw: string) => {
  const name = kind !== 'ТЦ' && kind !== 'ДК' && !/\s/.test(raw) && !/[a-zа-яё]/.test(raw) && /[А-ЯЁ]{5,}/.test(raw) ? raw.toLowerCase() : raw;
  if (/^[^«]*\S\s«/.test(name) || KIND_WORDS[kind](name)) return cap(name);
  return name.startsWith('«') ? `${kind} ${name}` : `${kind} «${name}»`;
};
// An embankment as people say it: «улица Красная Набережная» → «Красная набережная»,
// «улица Набережная реки Волга» → «Набережная реки Волга». One word left («Набережная улица») — the name stays.
export function embankmentName(street: string): string {
  const words = street.replace(/(^|\s)(улица|ул\.)(?=\s|$)/gi, ' ').trim().split(/\s+/);
  if (words.length < 2) return cap(street);
  const i = words.findIndex(w => /^набережная$/i.test(w));
  if (i > 0) words[i] = 'набережная';
  return cap(words.join(' '));
}

// ---------- Collect: Overpass elements → places, streets and shapes, still in degrees ----------
export function collect(elements: Element[]): Features {
  const shapes = Object.fromEntries(LAYERS.map(l => [l, []])) as unknown as Features['shapes'];
  const streets = new Map<string, LL[][]>();
  const seen = new Set<string>();
  const raw: (RawPlace & { needsName?: boolean })[] = [];
  const houses: RawHouse[] = [];
  let box: Bounds | null = null;

  for (const el of elements ?? []) {
    const tags = el?.tags ?? {};
    // The district's own boundary: its box frames the scheme, its outline is drawn.
    if (el.type === 'relation' && tags.boundary === 'administrative') {
      if (el.bounds) box = el.bounds;
      for (const m of el.members ?? []) if (m.role === 'outer' && m.geometry?.length) shapes.edge.push({ pts: m.geometry, closed: false });
      continue;
    }
    if (el.geometry?.length && el.type === 'way') {
      const hw = tags.highway ?? '';
      if (STREETS.test(hw)) {
        const n = cleanName(tags.name);
        if (n) { if (!streets.has(n)) streets.set(n, []); streets.get(n)!.push(el.geometry); }
        if (MAJOR.test(hw)) shapes.major.push({ pts: el.geometry, closed: false });
        else if (hw === 'tertiary') shapes.roads.push({ pts: el.geometry, closed: false });
      }
      if (/^(river|canal)$/.test(tags.waterway ?? '')) shapes.river.push({ pts: el.geometry, closed: false });
      const closed = el.geometry.length > 3;
      if (closed && (/^(park|garden)$/.test(tags.leisure ?? '') || tags.landuse === 'forest' || tags.natural === 'wood')) shapes.green.push({ pts: el.geometry, closed: true });
      if (closed && tags.natural === 'water') shapes.water.push({ pts: el.geometry, closed: true });
    }
    if (el.type === 'relation' && el.members) {
      const layer = /^(park|garden)$/.test(tags.leisure ?? '') ? 'green' : tags.natural === 'water' ? 'water' : null;
      if (layer) for (const m of el.members) if (m.role === 'outer' && (m.geometry?.length ?? 0) > 3) shapes[layer].push({ pts: m.geometry!, closed: true });
    }
    // A house with an address: for choosing «улица + дом» as a meeting place. A house is not a place of the district.
    if (tags['addr:street'] && tags['addr:housenumber']) {
      const street = cleanName(tags['addr:street']), no = cleanName(tags['addr:housenumber']);
      const at = el.center ?? (typeof el.lat === 'number' && typeof el.lon === 'number' ? { lat: el.lat, lon: el.lon } : null);
      if (street && HOUSE_NO.test(no) && at) houses.push({ s: street, n: no, lat: at.lat, lon: at.lon });
    }
    // Places: the first copy of an element wins (an element comes twice: once with its centre, once with its outline).
    const id = `${el.type?.[0] ?? 'x'}${el.id}`;
    if (seen.has(id)) continue;
    const at = el.center ?? (typeof el.lat === 'number' && typeof el.lon === 'number' ? { lat: el.lat, lon: el.lon } : el.geometry?.length ? boundsCentre(boundsOf(el.geometry)) : null);
    if (!at) continue;
    const name = placeName(tags);
    if (tags.name && !name) continue; // a broken name is not a missing name
    const area = Math.round(boundsArea(el.bounds ?? (el.geometry?.length ? boundsOf(el.geometry) : undefined)));
    const kind = classify(tags, name, area);
    if (!kind) continue;
    seen.add(id);
    raw.push(name ? { id, n: display(kind, name), t: kind, lat: at.lat, lon: at.lon, a: area } : { id, n: '', t: kind, lat: at.lat, lon: at.lon, a: area, needsName: true });
  }

  const streetList: RawStreet[] = [...streets].map(([n, lines]) => ({ n, lines }));
  // An embankment is a street people walk along: it becomes a place too.
  for (const s of streetList) if (/набережная/i.test(s.n)) {
    const pts = s.lines.flat();
    raw.push({ id: 'e' + hash(s.n), n: embankmentName(s.n), t: 'Набережная', ...pts[Math.floor(pts.length / 2)], a: 40_000 });
  }
  // A place without a name gets one from the nearest street: «Сквер на улице Павла Шаманова». Only a real street, with
  // its type in the name: «МКАД, 18-й километр», «Кузнецкий мост», «Сквер Победы» (a path) name nothing.
  const typed = streetList.filter(s => streetOn(s.n));
  for (const p of raw) if (p.needsName) {
    const near = nearestStreet(p, typed);
    if (near && near.d <= NEAR_STREET_M) { p.n = `${p.t} ${streetOn(near.n)}`; p.g = 1; }
    delete p.needsName;
  }
  // Once per name (ё = е): the biggest wins.
  const best = new Map<string, RawPlace>();
  for (const p of raw) if (p.n) { const k = key(p.n); const was = best.get(k); if (!was || p.a > was.a) best.set(k, p); }
  return { places: [...best.values()], streets: streetList, houses, shapes, box };
}
const boundsCentre = (b: Bounds): LL => ({ lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 });
const hash = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)!) >>> 0; return h.toString(36); };

// Distance in metres from a point to the nearest segment of each street.
function nearestStreet(at: LL, streets: RawStreet[]) {
  const mx = M_PER_DEG * Math.cos(at.lat * Math.PI / 180);
  const xy = (p: LL) => [(p.lon - at.lon) * mx, (p.lat - at.lat) * M_PER_DEG];
  let best: { n: string; d: number } | null = null;
  for (const s of streets) for (const line of s.lines) for (let i = 0; i < line.length; i++) {
    const [ax, ay] = xy(line[i]), [bx, by] = xy(line[Math.min(i + 1, line.length - 1)]);
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len)) : 0;
    const d = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (!best || d < best.d) best = { n: s.n, d };
  }
  return best;
}

// Douglas–Peucker: drops points that stay within `tol` of the line through their neighbours.
export function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, by - ay);
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const d = len ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len : Math.hypot(px - ax, py - ay);
    if (d > far) { far = d; at = i; }
  }
  if (far <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

// Several districts → one city: places once, streets merged by name, shapes together, boxes joined.
export function mergeFeatures(list: Features[]): Features {
  const places = new Map<string, RawPlace>();
  const streets = new Map<string, LL[][]>();
  const shapes = Object.fromEntries(LAYERS.map(l => [l, []])) as unknown as Features['shapes'];
  const houses: RawHouse[] = [];
  let box: Bounds | null = null;
  for (const f of list) {
    houses.push(...f.houses);
    for (const p of f.places) if (!places.has(p.id)) places.set(p.id, p);
    for (const s of f.streets) streets.set(s.n, (streets.get(s.n) ?? []).concat(s.lines));
    for (const l of LAYERS) shapes[l].push(...f.shapes[l]);
    if (f.box) box = !box ? { ...f.box } : {
      minlat: Math.min(box.minlat, f.box.minlat), minlon: Math.min(box.minlon, f.box.minlon),
      maxlat: Math.max(box.maxlat, f.box.maxlat), maxlon: Math.max(box.maxlon, f.box.maxlon)
    };
  }
  // Two copies of the same name from neighbouring districts: keep the bigger one.
  const best = new Map<string, RawPlace>();
  for (const p of places.values()) { const k = key(p.n); const was = best.get(k); if (!was || p.a > was.a) best.set(k, p); }
  return { places: [...best.values()], streets: [...streets].map(([n, lines]) => ({ n, lines })), houses, shapes, box };
}

// ---------- Project: degrees → the 360×290 scheme, north up; k = metres per scheme unit ----------
export function toFile(f: Features, meta: { id: string; name: string; city: string; date: string; maxPlaces?: number }): FileOut {
  const all = [...f.places, ...f.streets.flatMap(s => s.lines.flat())];
  const b = f.box ?? boundsOf(all.length ? all : [{ lat: 0, lon: 0 }]);
  const mx = M_PER_DEG * Math.cos((b.minlat + b.maxlat) / 2 * Math.PI / 180);
  const wm = Math.max((b.maxlon - b.minlon) * mx, 1), hm = Math.max((b.maxlat - b.minlat) * M_PER_DEG, 1);
  const s = Math.min((W - 2 * PAD) / wm, (H - 2 * PAD) / hm);
  const ox = (W - wm * s) / 2, oy = (H - hm * s) / 2;
  const px = (p: LL): [number, number] => [ox + (p.lon - b.minlon) * mx * s, oy + (b.maxlat - p.lat) * M_PER_DEG * s];
  const inBox = ([x, y]: [number, number]) => x >= 0 && x <= W && y >= 0 && y <= H;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const score = (p: RawPlace) => (KIND_WEIGHT[p.t] ?? 0) * 1e7 + Math.min(p.a, 9e6);

  const places: PlaceOut[] = f.places
    .map(p => { const [x, y] = px(p); return { id: p.id, n: p.n, t: p.t, x: r1(x), y: r1(y), a: p.a, ...(p.g ? { g: p.g } : {}), _s: score(p) }; })
    .filter(p => inBox([p.x, p.y]))
    .sort((a, c) => c._s - a._s)
    .slice(0, meta.maxPlaces ?? 150)
    .map(({ _s, ...p }) => p);

  const streets = f.streets.map(st => {
    const pts = new Map<string, [number, number]>();
    for (const line of st.lines) for (const [x, y] of simplify(line.map(px), 2)) {
      const q: [number, number] = [Math.round(x), Math.round(y)];
      pts.set(q.join(','), q);
    }
    let p = [...pts.values()];
    if (p.length > MAX_STREET_POINTS) p = Array.from({ length: MAX_STREET_POINTS }, (_, i) => p[Math.round(i * (p.length - 1) / (MAX_STREET_POINTS - 1))]);
    return { n: st.n, p };
  }).filter(st => st.p.some(inBox)).sort((a, c) => a.n.localeCompare(c.n, 'ru'));

  // Houses by street: once per number, in natural order (2, 2а, 10, 20, 22к1).
  const houses: Record<string, [string, number, number][]> = {};
  let kept = 0;
  for (const h of f.houses) {
    if (kept >= MAX_HOUSES) break;
    const [x, y] = px(h);
    if (!inBox([x, y])) continue;
    const list = houses[h.s] ?? (houses[h.s] = []);
    if (list.some(e => e[0] === h.n)) continue;
    list.push([h.n, r1(x), r1(y)]); kept++;
  }
  for (const list of Object.values(houses)) list.sort((a, c) => houseCmp(a[0], c[0]));

  const path = (pts: [number, number][], closed: boolean) => {
    const q = simplify(pts, 1).map(([x, y]) => [Math.round(x), Math.round(y)]);
    const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
    if (q.length < 2 || (closed && Math.max(...xs) - Math.min(...xs) < 2 && Math.max(...ys) - Math.min(...ys) < 2)) return '';
    return 'M' + q.map(([x, y]) => `${x} ${y}`).join('L') + (closed ? 'Z' : '');
  };
  const shape = Object.fromEntries(LAYERS.map(l => [l, f.shapes[l].map(sh => path(sh.pts.map(px), sh.closed)).filter(Boolean).join(' ')])) as Record<Layer, string>;

  return {
    v: 1, id: meta.id, name: meta.name, city: meta.city, date: meta.date, source: '© участники OpenStreetMap, ODbL',
    box: [W, H], k: Math.round(1 / s * 100) / 100, places, streets, houses, shape
  };
}

// «ekaterinburg/akademicheskiy» → «ekaterinburg__akademicheskiy.json»; nothing else becomes a file name.
export function fileName(id: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)?$/.test(id)) throw new Error(`Неверный идентификатор района: ${id}`);
  return id.replace('/', '__') + '.json';
}
