import { expect, test } from 'bun:test';
import { collect, fileName, mergeFeatures, simplify, streetOn, toFile } from '../scripts/osm-places/build';
import { districtPattern, featuresQuery, findQuery, nameArg, pickBoundary } from '../scripts/osm-places/overpass';
import fixture from './fixtures/overpass-places.json';

const meta = { id: 'test/testovyy', name: 'Тестовый район', city: 'Тест', date: '2026-12-11' };
const file = () => toFile(collect(fixture.elements), meta);
const byName = () => Object.fromEntries(file().places.map(p => [p.n, p]));

test('a street gets the right preposition and case', () => {
  const cases: [string, string | null][] = [
    ['улица Павла Шаманова', 'на улице Павла Шаманова'],
    ['Академическая улица', 'на Академической улице'],
    ['проспект Ленина', 'на проспекте Ленина'],
    ['Комсомольский проспект', 'на Комсомольском проспекте'],
    ['Тверской бульвар', 'на Тверском бульваре'],
    ['Сиреневый бульвар', 'на Сиреневом бульваре'],
    ['переулок Чайковского', 'в переулке Чайковского'],
    ['Тихий переулок', 'в Тихом переулке'],
    ['Средний проспект', 'на Среднем проспекте'],
    ['набережная реки Исети', 'на набережной реки Исети'],
    ['Красная площадь', 'на Красной площади'],
    ['Ленинградское шоссе', 'на Ленинградском шоссе'],
    ['Верхняя улица', 'на Верхней улице'],
    ['Малая Бронная улица', 'на Малой Бронной улице'],
    ['2-я Новая улица', 'на 2-й Новой улице'],
    ['улица 8 Марта', 'на улице 8 Марта'],
    ['Восточная', null]
  ];
  for (const [name, want] of cases) expect(streetOn(name)).toBe(want);
});

test('places keep real names; a name without its kind gets the kind in front', () => {
  const p = byName();
  expect(p['Парк Зелёная роща']?.t).toBe('Парк');
  expect(p['Парк «Берёзки»']?.t).toBe('Парк');
  expect(p['Площадка «Радуга»']?.t).toBe('Площадка');
  expect(p['Дом культуры Урал']?.t).toBe('ДК');
  expect(p['ТЦ «Гринвич»']?.t).toBe('ТЦ');
  expect(p['Сад Победы']?.t).toBe('Сад');
  expect(p['Площадь Труда']?.t).toBe('Площадь');
  expect(p['Стадион Юность']?.t).toBe('Стадион');
});

test('a place without a name is named by the nearest street, and marked as named by us', () => {
  const p = byName();
  expect(p['Сквер на улице Павла Шаманова']).toMatchObject({ t: 'Сквер', g: 1 });
  expect(p['Стадион на Академической улице']).toMatchObject({ t: 'Стадион', g: 1 });
  expect(p['Парк Зелёная роща'].g).toBeUndefined();
});

test('an embankment street becomes a place to walk', () => {
  expect(byName()['Набережная реки Исети']).toMatchObject({ t: 'Набережная' });
});

// Names as they came in the all-cities run (21.12): ~1500 of 12 900 places had one of these.
const node = (id: number, tags: Record<string, string>, lat = 55.75, lon = 37.6) => ({ type: 'node', id, lat, lon, tags });
const nameOf = (tags: Record<string, string>) => collect([node(1, tags)] as Parameters<typeof collect>[0]).places[0]?.n;

test('quotes become «», and a name already in quotes is not quoted twice', () => {
  expect(nameOf({ leisure: 'park', name: 'Парк "Комсомольский"' })).toBe('Парк «Комсомольский»');
  expect(nameOf({ shop: 'mall', name: 'ТД "Енисей"' })).toBe('ТД «Енисей»');
  expect(nameOf({ shop: 'mall', name: 'ТРК "Сафари"' })).toBe('ТРК «Сафари»');
  expect(nameOf({ shop: 'mall', name: 'Авторынок "Астра"' })).toBe('Авторынок «Астра»');
  expect(nameOf({ leisure: 'park', name: 'ПКиО "Сосновый бор"' })).toBe('ПКиО «Сосновый бор»');
  expect(nameOf({ leisure: 'park', name: '"Юность"' })).toBe('Парк «Юность»');
  expect(nameOf({ shop: 'mall', name: '«Пехорка»' })).toBe('ТЦ «Пехорка»');
  expect(nameOf({ leisure: 'park', name: '"Вечный" огонь' })).toBe('Парк «Вечный» огонь');
  expect(nameOf({ shop: 'mall', name: 'ТРЦ `Гранд Ривер`' })).toBe('ТРЦ «Гранд Ривер»');
  expect(nameOf({ leisure: 'park', name: 'Сквер „50 лет Советскому району“' })).toBe('Сквер «50 лет Советскому району»');
  expect(nameOf({ leisure: 'park', name: 'Сквер "У ФГОУ ВПО "Сибирский Федеральный университет"' })).toBe('Сквер «У ФГОУ ВПО «Сибирский Федеральный университет»»');
  expect(nameOf({ shop: 'mall', name: 'Brаnds`Stories' })).toBe('ТЦ «Brаnds’Stories»');
  expect(nameOf({ shop: 'mall', name: 'People’s Park' })).toBe('ТЦ «People’s Park»');
  expect(nameOf({ leisure: 'playground', name: "Papa's & Mama's" })).toBe("Площадка «Papa's & Mama's»");
});

test('a name that already says what the place is gets nothing in front', () => {
  expect(nameOf({ leisure: 'park', name: 'ПКиО Эдельвейс' })).toBe('ПКиО Эдельвейс');
  expect(nameOf({ leisure: 'park', name: 'Площадь Победы' })).toBe('Площадь Победы');
  expect(nameOf({ leisure: 'park', name: 'Набережная озера Смолино' })).toBe('Набережная озера Смолино');
  expect(nameOf({ leisure: 'garden', name: 'Бульвар Игната Фокина' })).toBe('Бульвар Игната Фокина');
  expect(nameOf({ leisure: 'garden', name: 'сквер Трудовой славы' })).toBe('Сквер Трудовой славы');
  expect(nameOf({ leisure: 'park', name: 'Дендропарк ВГАУ' })).toBe('Дендропарк ВГАУ');
  expect(nameOf({ leisure: 'park', name: 'Сосновый бор' })).toBe('Сосновый бор');
  expect(nameOf({ shop: 'mall', name: 'МЕТРО ТЦ' })).toBe('МЕТРО ТЦ');
  expect(nameOf({ shop: 'mall', name: 'KazanMall' })).toBe('KazanMall');
  // Not a kind word: «лес» inside «Шелест», «бор» inside «Борисоглебский»; a mall named «Парк» is still a mall.
  expect(nameOf({ leisure: 'park', name: 'Берёзки' })).toBe('Парк «Берёзки»');
  expect(nameOf({ leisure: 'park', name: 'Шелест' })).toBe('Парк «Шелест»');
  expect(nameOf({ leisure: 'park', name: 'Борисоглебский' })).toBe('Парк «Борисоглебский»');
  expect(nameOf({ shop: 'mall', name: 'Парк' })).toBe('ТЦ «Парк»');
});

test('a name with no Russian letters gives way to the Russian one, when there is one', () => {
  expect(nameOf({ leisure: 'park', name: 'Park the First Revolutionary Committee of Chukotka', 'name:ru': 'Парк Первого ревкома Чукотки' })).toBe('Парк Первого ревкома Чукотки');
  expect(nameOf({ shop: 'mall', name: 'Family Room' })).toBe('ТЦ «Family Room»');
});

test('a one-word name in capitals and a stray full stop are tidied; initials, «гг.» and brands are kept', () => {
  expect(nameOf({ leisure: 'park', name: 'ДЕНДРОПАРК' })).toBe('Дендропарк');
  expect(nameOf({ shop: 'mall', name: 'ТРЦ ИРС' })).toBe('ТРЦ ИРС');
  expect(nameOf({ amenity: 'community_centre', name: 'ДК ЧГУ' })).toBe('ДК ЧГУ');
  expect(nameOf({ leisure: 'park', name: 'Сквер лавки премирения.' })).toBe('Сквер лавки премирения');
  expect(nameOf({ leisure: 'park', name: 'Сквер им. Казанника А.И.' })).toBe('Сквер им. Казанника А.И.');
  expect(nameOf({ leisure: 'park', name: 'Сквер на 16-й линии В.О.' })).toBe('Сквер на 16-й линии В.О.');
  const memorial = 'Мемориальный парк воинам, павшим в битве за Москву в 1941-42 гг.';
  expect(nameOf({ leisure: 'park', name: memorial })).toBe(memorial);
});

const way = (id: number, tags: Record<string, string>, pts: [number, number][]) =>
  ({ type: 'way', id, tags, geometry: pts.map(([lat, lon]) => ({ lat, lon })) });

test('an embankment is named as people say it, without «улица»; the street keeps its own name', () => {
  const one = (n: string) => collect([way(1, { highway: 'residential', name: n }, [[55.75, 37.6], [55.751, 37.601]])] as Parameters<typeof collect>[0]);
  expect(one('улица Красная Набережная').places.map(p => p.n)).toEqual(['Красная набережная']);
  expect(one('улица Набережная реки Волга').places.map(p => p.n)).toEqual(['Набережная реки Волга']);
  expect(one('улица 2-я Набережная Семиковки').places.map(p => p.n)).toEqual(['2-я набережная Семиковки']);
  expect(one('набережная реки Исети').places.map(p => p.n)).toEqual(['Набережная реки Исети']);
  expect(one('Набережная улица').places.map(p => p.n)).toEqual(['Набережная улица']);
  expect(one('улица Красная Набережная').streets.map(s => s.n)).toEqual(['улица Красная Набережная']);
});

// «Парк, МКАД, 18-й километр», «Парк, Тоннель №5», «Сквер, Сквер Победы»: 62 places were named by a road that is not a street.
test('a place without a name is named only by a real street nearby, never by a ring road, a bridge or a path', () => {
  const sq: [number, number][] = [[55.75, 37.6], [55.75, 37.602], [55.7512, 37.602], [55.7512, 37.6], [55.75, 37.6]];
  const park = way(5, { leisure: 'park' }, sq);
  const ring = way(6, { highway: 'primary', name: 'МКАД, 18-й километр' }, [[55.7501, 37.599], [55.7511, 37.599]]);
  const bridge = way(7, { highway: 'secondary', name: 'Кузнецкий мост' }, [[55.7499, 37.6], [55.7499, 37.602]]);
  const street = way(8, { highway: 'residential', name: 'улица Мира' }, [[55.7525, 37.6], [55.7525, 37.602]]);
  const named = (els: object[]) => collect(els as Parameters<typeof collect>[0]).places.filter(p => p.g).map(p => p.n);
  expect(named([park, ring, bridge, street])).toEqual(['Сквер на улице Мира']);
  expect(named([park, ring, bridge])).toEqual([]);
});

test('dropped: duplicates (ё = е), broken names, tiny or far unnamed spots, private gardens, centres that are not a ДК', () => {
  const names = file().places.map(p => p.n);
  expect(names.filter(n => /зел[её]ная роща/i.test(n))).toEqual(['Парк Зелёная роща']);
  expect(names.some(n => n.includes('\u0000') || n.includes('Сосн'))).toBe(false);
  expect(names).not.toContain('Центр соседей');
  expect(names.filter(n => n.startsWith('Сквер') || n.startsWith('Парк на'))).toEqual(['Сквер на улице Павла Шаманова']);
  expect(names.filter(n => n.startsWith('Сад'))).toEqual(['Сад Победы']);
  expect(names).toHaveLength(11);
});

test('everything lands inside the 360×290 scheme, with metres per unit', () => {
  const f = file();
  expect(f.box).toEqual([360, 290]);
  expect(f.k).toBeGreaterThan(7.5);
  expect(f.k).toBeLessThan(9);
  for (const p of f.places) {
    expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(360);
    expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(290);
  }
  // North is up: the embankment (north edge) is above the avenue (south part).
  const p = byName();
  expect(p['Набережная реки Исети'].y).toBeLessThan(p['Площадь Труда'].y);
});

test('streets are merged by name, with a few points each, for search', () => {
  const s = Object.fromEntries(file().streets.map(x => [x.n, x.p]));
  expect(Object.keys(s).sort((a, b) => a.localeCompare(b, 'ru'))).toEqual(
    ['Академическая улица', 'набережная реки Исети', 'проспект Ленина', 'Тихий переулок', 'улица Павла Шаманова'].sort((a, b) => a.localeCompare(b, 'ru')));
  expect(s['улица Павла Шаманова'].length).toBeGreaterThanOrEqual(2);
  expect(s['улица Павла Шаманова'].length).toBeLessThanOrEqual(10);
  for (const pts of Object.values(s)) for (const [x, y] of pts) { expect(Number.isInteger(x)).toBe(true); expect(Number.isInteger(y)).toBe(true); }
});

test('houses are kept per street, in natural order, once each, with checked numbers', () => {
  const { houses } = file();
  expect(Object.keys(houses).sort()).toEqual(['Академическая улица', 'улица Павла Шаманова']);
  expect(houses['улица Павла Шаманова'].map(h => h[0])).toEqual(['2', '2а', '10', '20', '22к1']);
  expect(houses['Академическая улица'].map(h => h[0])).toEqual(['5']);
  for (const list of Object.values(houses)) for (const [, x, y] of list) {
    expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(360);
    expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(290);
  }
});

test('a house is not a place: addresses do not change the list of places', () => {
  expect(file().places).toHaveLength(11);
});

test('the scheme shapes are plain SVG paths: only M, L, Z and integers', () => {
  const { shape } = file();
  for (const k of ['edge', 'green', 'water', 'river', 'major', 'roads'] as const) {
    expect(shape[k]).toMatch(/^[MLZ0-9 -]*$/);
  }
  for (const k of ['edge', 'green', 'water', 'river', 'major', 'roads'] as const) expect(shape[k].length).toBeGreaterThan(0);
});

test('a straight line of points collapses to its ends', () => {
  expect(simplify([[0, 0], [1, 0.01], [2, 0], [3, 0]], 0.5)).toEqual([[0, 0], [3, 0]]);
  expect(simplify([[0, 0], [1, 5], [2, 0]], 0.5)).toEqual([[0, 0], [1, 5], [2, 0]]);
});

test('a city file is the districts put together: places once, streets merged', () => {
  const a = collect(fixture.elements);
  const merged = mergeFeatures([a, a]);
  const f = toFile(merged, { ...meta, id: 'test' });
  expect(f.places.map(p => p.n).sort()).toEqual(file().places.map(p => p.n).sort());
  expect(f.streets).toHaveLength(5);
  expect(f.houses['улица Павла Шаманова'].map(h => h[0])).toEqual(['2', '2а', '10', '20', '22к1']);
});

test('file names come from ids, nothing else', () => {
  expect(fileName('ekaterinburg/akademicheskiy')).toBe('ekaterinburg__akademicheskiy.json');
  expect(fileName('voronezh')).toBe('voronezh.json');
  for (const bad of ['../x', 'a/b/c', 'A B', '', 'a/../b', 'a/']) expect(() => fileName(bad)).toThrow();
});

test('names going into a query are letters, digits, spaces, hyphens and «» only', () => {
  expect(nameArg('Академический район')).toBe('Академический район');
  expect(nameArg('Ростов-на-Дону')).toBe('Ростов-на-Дону');
  for (const bad of ['', 'район"];out;', 'a'.repeat(61), 'Арбат\n', 'x.*', 'a|b']) expect(() => nameArg(bad)).toThrow();
});

test('a district is looked up by name near its city; a city by its centre', () => {
  const d = findQuery({ kind: 'district', name: 'Академический район', lat: 56.84, lon: 60.61 });
  expect(d).toContain('Академический');
  expect(d).toContain('around:40000,56.84,60.61');
  expect(d).toContain('[out:json]');
  const c = findQuery({ kind: 'city', name: 'Воронеж', lat: 51.67, lon: 39.2 });
  expect(c).toContain('is_in(51.67,39.2)');
});

test('the boundary picked is the district level, or the widest city level', () => {
  const els = [
    { type: 'relation', id: 1, tags: { name: 'муниципальный округ Арбат', admin_level: '9' } },
    { type: 'relation', id: 2, tags: { name: 'район Арбат', admin_level: '8' } }
  ];
  expect(pickBoundary(els, 'district')?.id).toBe(2);
  const cities = [
    { type: 'relation', id: 3, tags: { name: 'Воронеж', admin_level: '8' } },
    { type: 'relation', id: 4, tags: { name: 'городской округ Воронеж', admin_level: '6' } }
  ];
  expect(pickBoundary(cities, 'city', 'Воронеж')?.id).toBe(4);
  expect(pickBoundary([], 'city', 'Воронеж')).toBeNull();
});

// All-cities run, 21.12: Saint Petersburg's districts are admin level 5, and the level-6 districts of Leningrad Oblast
// with the same names (Выборгский, Кировский) border the city — they were exported instead.
test('a district of Saint Petersburg (level 5) wins over the same name in Leningrad Oblast (level 6)', () => {
  const els = [
    { type: 'relation', id: 1, tags: { name: 'Выборгский район', admin_level: '6' } },
    { type: 'relation', id: 2, tags: { name: 'Выборгский район', admin_level: '5' } }
  ];
  expect(pickBoundary(els, 'district')?.id).toBe(2);
});

// Moscow's «Новомосковский округ» is «Новомосковский административный округ» in OpenStreetMap.
test('a Moscow okrug is found by its full name', () => {
  const re = (name: string) => new RegExp(districtPattern(name), 'i');
  expect(re('Новомосковский округ').test('Новомосковский административный округ')).toBe(true);
  expect(re('Новомосковский округ').test('Новомосковский округ')).toBe(true);
  expect(re('Академический район').test('Академический район')).toBe(true);
  expect(re('Академический район').test('район Академический')).toBe(true);
  expect(re('Арбат').test('муниципальный округ Арбат')).toBe(true);
  expect(re('Арбат').test('Арбатский район')).toBe(false);
});

// Twelve cities were not found: their boundary is named with an adjective («Челябинский городской округ») or a longer
// prefix («городской округ город Нижний Тагил»). Every boundary around the centre comes back; the name is matched here.
test('a city is found by an adjective or a long prefix, never by its region or a rural district', () => {
  const rel = (id: number, name: string, level: number) => ({ type: 'relation', id, tags: { name, admin_level: String(level) } });
  const around = [rel(1, 'Челябинская область', 4), rel(2, 'Челябинский городской округ', 6), rel(3, 'Центральный район', 9)];
  expect(pickBoundary(around, 'city', 'Челябинск')?.id).toBe(2);
  expect(pickBoundary([rel(1, 'Пермский край', 4), rel(2, 'Пермский городской округ', 6)], 'city', 'Пермь')?.id).toBe(2);
  // A boundary with the city's own name wins over an adjective: cities exported before keep their boundary.
  expect(pickBoundary([rel(1, 'Пермский край', 4), rel(2, 'Пермский муниципальный округ', 6), rel(3, 'Пермь', 8)], 'city', 'Пермь')?.id).toBe(3);
  expect(pickBoundary([rel(1, 'Кемеровская область — Кузбасс', 4), rel(2, 'Кемеровский городской округ', 6)], 'city', 'Кемерово')?.id).toBe(2);
  expect(pickBoundary([rel(1, 'Свердловская область', 4), rel(2, 'городской округ город Нижний Тагил', 6)], 'city', 'Нижний Тагил')?.id).toBe(2);
  expect(pickBoundary([rel(1, 'Саратовская область', 4), rel(2, 'Энгельсский муниципальный район', 6), rel(3, 'муниципальное образование город Энгельс', 8)], 'city', 'Энгельс')?.id).toBe(3);
  expect(pickBoundary([rel(1, 'Карачаево-Черкесская Республика', 4), rel(2, 'Черкесский городской округ', 6)], 'city', 'Черкесск')?.id).toBe(2);
  expect(pickBoundary([rel(1, 'Орловская область', 4), rel(2, 'городской округ Орёл', 6)], 'city', 'Орел')?.id).toBe(2);
  expect(pickBoundary([rel(1, 'Севастополь', 4)], 'city', 'Севастополь')?.id).toBe(1);
  expect(pickBoundary([rel(1, 'Челябинская область', 4), rel(3, 'Центральный район', 9)], 'city', 'Челябинск')).toBeNull();
});

test('a city query returns every boundary around the centre, not only one name', () => {
  const c = findQuery({ kind: 'city', name: 'Челябинск', lat: 55.16, lon: 61.4 });
  expect(c).toContain('is_in(55.16,61.4)');
  expect(c).not.toContain('Челябинск');
});

test('features are asked for inside the boundary area', () => {
  const q = featuresQuery(123);
  expect(q).toContain('area(id:3600000123)');
  expect(q).toContain('leisure');
  expect(q).toContain('highway');
  expect(q).toContain('rel(id:123)');
  expect(q).toContain('addr:housenumber');
});

// overpass-api.de refuses GitHub runners (Azure) and does not allow commercial use, so the export asks other public
// instances from a fixed list, and keeps using the first one that answered.
import { OVERPASS_URLS, postOverpass, resetOverpassServer } from '../scripts/osm-places/overpass';

const ok = () => new Response('{"elements": []}');
const refused = () => { throw new TypeError('Unable to connect. ECONNREFUSED'); };
const noWait = { wait: async () => {} };

test('the export asks only the fixed public servers, not overpass-api.de', () => {
  expect(OVERPASS_URLS).toEqual(['https://maps.vk.com/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']);
});

test('a refused server is skipped and the next one answers', async () => {
  resetOverpassServer();
  const asked: string[] = [];
  const fake = async (u: string | URL | Request) => { asked.push(String(u)); return asked.length === 1 ? refused() : ok(); };
  const data = await postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait });
  expect(data.elements).toEqual([]);
  expect(asked).toEqual([...OVERPASS_URLS]);
});

test('after a fallback the next query goes straight to the server that answered', async () => {
  resetOverpassServer();
  const asked: string[] = [];
  const fake = async (u: string | URL | Request) => { asked.push(String(u)); return String(u) === OVERPASS_URLS[0] ? refused() : ok(); };
  await postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait });
  asked.length = 0;
  await postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait });
  expect(asked).toEqual([OVERPASS_URLS[1]]);
});

test('a busy server is retried, then the next one is asked', async () => {
  resetOverpassServer();
  const asked: string[] = [];
  const fake = async (u: string | URL | Request) => { asked.push(String(u)); return String(u) === OVERPASS_URLS[0] ? new Response('busy', { status: 429 }) : ok(); };
  await postOverpass('[out:json];', { fetch: fake as typeof fetch, retries: 2, ...noWait });
  expect(asked).toEqual([OVERPASS_URLS[0], OVERPASS_URLS[0], OVERPASS_URLS[0], OVERPASS_URLS[1]]);
});

test('an answer that is not JSON moves on to the next server', async () => {
  resetOverpassServer();
  const fake = async (u: string | URL | Request) => String(u) === OVERPASS_URLS[0] ? new Response('<html>error</html>') : ok();
  expect((await postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait })).elements).toEqual([]);
});

test('when every server fails, the error names each of them', async () => {
  resetOverpassServer();
  const fake = async (u: string | URL | Request) => String(u) === OVERPASS_URLS[0] ? refused() : new Response('down', { status: 502 });
  await expect(postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait })).rejects.toThrow(/maps\.vk\.com.*ECONNREFUSED.*private\.coffee.*502/s);
});

test('a refused query shows what the server said, so the log explains it', async () => {
  resetOverpassServer();
  const fake = async () => new Response('<html><body><p><strong style="color:#FF0000">Error</strong>: line 3: parse error: Unknown type "wey"</p></body></html>', { status: 400 });
  await expect(postOverpass('[out:json];', { fetch: fake as typeof fetch, ...noWait })).rejects.toThrow(/ответил 400: Error: line 3: parse error: Unknown type "wey"/);
});

// NextGIS (owner's choice, 21.12): with a key in NEXTGIS_OVERPASS_KEY it is asked first, the public servers stay as a fallback.
const KEY = 'Ab12cd34Ef56gh78';
const NEXTGIS = `https://overpass.nextgis.com/${KEY}/api/interpreter`;

test('with a NextGIS key, NextGIS is asked first', async () => {
  resetOverpassServer();
  const asked: string[] = [];
  const fake = async (u: string | URL | Request) => { asked.push(String(u)); return ok(); };
  await postOverpass('[out:json];', { fetch: fake as typeof fetch, key: KEY, ...noWait });
  expect(asked).toEqual([NEXTGIS]);
});

test('without a key only the public servers are asked', async () => {
  resetOverpassServer();
  const asked: string[] = [];
  const fake = async (u: string | URL | Request) => { asked.push(String(u)); return ok(); };
  await postOverpass('[out:json];', { fetch: fake as typeof fetch, key: '', ...noWait });
  expect(asked).toEqual([OVERPASS_URLS[0]]);
});

test('a NextGIS failure falls back to the public servers and never prints the key', async () => {
  resetOverpassServer();
  const fake = async (u: string | URL | Request) => String(u) === NEXTGIS ? new Response('Unauthorized', { status: 401 }) : refused();
  const err = await postOverpass('[out:json];', { fetch: fake as typeof fetch, key: KEY, ...noWait }).catch(e => e as Error);
  expect(err.message).toMatch(/overpass\.nextgis\.com: ответил 401.*maps\.vk\.com.*private\.coffee/s);
  expect(err.message).not.toContain(KEY);
});

test('a key of the wrong shape is refused before any request, without printing it', async () => {
  resetOverpassServer();
  let asked = 0;
  const fake = async () => { asked++; return ok(); };
  const bad = 'abc/../x?y=1';
  const err = await postOverpass('[out:json];', { fetch: fake as typeof fetch, key: bad, ...noWait }).catch(e => e as Error);
  expect(err.message).toContain('NEXTGIS_OVERPASS_KEY');
  expect(err.message).not.toContain(bad);
  expect(asked).toBe(0);
});

test('an answer that is not JSON shows its first words in the log', async () => {
  resetOverpassServer();
  const fake = async () => new Response('<html><title>Making sure you are not a bot!</title></html>');
  await expect(postOverpass('[out:json];', { fetch: fake as typeof fetch, key: '', ...noWait })).rejects.toThrow(/ответил не JSON: Making sure you are not a bot!/);
});
