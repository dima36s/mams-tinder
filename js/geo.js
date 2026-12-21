// MommyFlow — места района из OpenStreetMap: файлы data/places/<район>.json, их готовит server/scripts/osm-places.ts.
// Здесь только вычисления: проверка файла, поиск улиц и мест, расстояния, подложка схемы. Экраны рисует app.js.
// Файл проверяется перед использованием: названия — только текст, фигуры схемы — только буквы M, L, Z и числа.
globalThis.MR_GEO = (() => {
  const LAYERS = ['edge', 'green', 'water', 'river', 'roads', 'major'];
  const SAFE_PATH = /^[MLZ0-9 -]*$/;
  const txt = (v, max = 100) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f\u2028\u2029<>]/.test(v);
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const pt = q => Array.isArray(q) && num(q[0], -500, 900) && num(q[1], -500, 800);
  // A house number as people write it: «20», «2а», «22к1», «20/1». Starts with a digit.
  const HOUSE_NO = /^[0-9][0-9А-Яа-яЁёA-Za-z\/ .-]{0,15}$/;

  // Files to try, in order: the district's own, then the whole city's.
  const filesFor = (districtId, cityId) => [districtId, cityId]
    .filter(id => typeof id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)?$/.test(id))
    .map(id => `data/places/${id.replace('/', '__')}.json`);

  // Keep only what is expected; a bad entry is dropped, the rest of the file is kept.
  const check = raw => {
    if (!raw || raw.v !== 1 || !num(raw.k, 0.05, 5000)) return null;
    const places = (Array.isArray(raw.places) ? raw.places : [])
      .filter(p => p && txt(p.id, 40) && /^[a-z0-9]+$/.test(p.id) && txt(p.n) && txt(p.t, 20) && num(p.x, 0, 360) && num(p.y, 0, 290))
      .slice(0, 300).map((p, i) => ({ id: p.id, n: p.n, t: p.t, x: p.x, y: p.y, g: p.g === 1, rank: i }));
    if (!places.length) return null;
    const streets = (Array.isArray(raw.streets) ? raw.streets : [])
      .filter(s => s && txt(s.n) && Array.isArray(s.p) && s.p.length > 0 && s.p.length <= 20 && s.p.every(pt))
      .slice(0, 30000).map(s => ({ n: s.n, p: s.p.map(q => [q[0], q[1]]) }));
    const shape = {};
    for (const l of LAYERS) { const v = raw.shape && raw.shape[l]; shape[l] = typeof v === 'string' && v.length < 3e6 && SAFE_PATH.test(v) ? v : ''; }
    // Houses by street. A Map, not an object: a street named «__proto__» must stay just a name.
    // OpenStreetMap often writes one street several ways («улица Ломоносова», «Улица Ломоносова», «Ломоносова»):
    // they become one street under the name its own line on the map has, with every house once.
    const houses = new Map();
    if (raw.houses && typeof raw.houses === 'object' && !Array.isArray(raw.houses)) {
      const named = new Map(streets.map(s => [streetKey(s.n), s.n]));
      const groups = new Map();
      let total = 0;
      for (const [st, list] of Object.entries(raw.houses)) {
        if (total > 40000) break;
        if (!txt(st) || !Array.isArray(list)) continue;
        const ok = list.filter(h => Array.isArray(h) && typeof h[0] === 'string' && HOUSE_NO.test(h[0]) && num(h[1], 0, 360) && num(h[2], 0, 290))
          .slice(0, 3000).map(h => ({ n: h[0], x: h[1], y: h[2] }));
        if (!ok.length) continue;
        total += ok.length;
        const k = streetKey(st);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push([st.trim(), ok]);
      }
      for (const [k, variants] of groups) {
        const name = named.get(k) || variants.reduce((a, b) => (b[1].length > a[1].length ? b : a))[0];
        const seen = new Set(), all = [];
        for (const [, list] of variants) for (const h of list) if (!seen.has(houseKey(h.n))) { seen.add(houseKey(h.n)); all.push(h); }
        houses.set(name, all.sort(byHouse).slice(0, 3000));
      }
    }
    return { k: raw.k, places, streets, houses, shape };
  };
  // A street's name without case, «ё» and the word «улица» (the usual type, often left out); other types stay.
  const streetKey = n => n.toLowerCase().replace(/ё/g, 'е').replace(/(^|\s)(улица|ул\.?)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  // House numbers in natural order: 1, 1А, 2, 10.
  const byHouse = (a, b) => (parseInt(a.n, 10) - parseInt(b.n, 10)) || a.n.localeCompare(b.n, 'ru');

  // The map under the places: green, water, roads and the district's outline. Paths are already checked to be M/L/Z and numbers.
  const layers = shape => [
    shape.green && `<path data-l="green" d="${shape.green}" fill="var(--park)"/>`,
    shape.water && `<path data-l="water" d="${shape.water}" fill="var(--water)"/>`,
    shape.river && `<path data-l="river" d="${shape.river}" fill="none" stroke="var(--water)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
    shape.roads && `<path data-l="roads" d="${shape.roads}" fill="none" stroke="var(--road)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    shape.major && `<path data-l="major" d="${shape.major}" fill="none" stroke="var(--road)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
    shape.edge && `<path data-l="edge" d="${shape.edge}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 5" opacity=".7"/>`
  ].filter(Boolean).join('');

  // Demo moms walk in real places of the chosen district: the biggest park, an embankment, a stadium, a playground.
  const slots = places => {
    const used = new Set();
    const take = kinds => {
      for (const t of kinds) { const p = places.find(z => z.t === t && !used.has(z.id)); if (p) { used.add(p.id); return p; } }
      const p = places.find(z => !used.has(z.id)) || places[0]; used.add(p.id); return p;
    };
    return {
      park: take(['Парк', 'Сквер', 'Сад', 'Бульвар']), river: take(['Набережная', 'Бульвар', 'Сквер', 'Сад', 'Парк']),
      school: take(['Стадион', 'Сквер', 'Парк']), raduga: take(['Площадка', 'Сквер', 'Сад', 'Парк']), mall: places.find(z => z.t === 'ТЦ') || null
    };
  };
  // Where a place's name goes on the 360×290 scheme (under the mark, above it near the bottom edge) and the box it takes.
  // A name on the scheme is at most 28 letters («Центральный парк культуры и…»); the full name is on the place's button and card.
  const SHORT = 28;
  const short = name => { const n = String(name); return n.length > SHORT ? n.slice(0, SHORT - 1).trimEnd() + '…' : n; };
  const textAt = (text, x, ly) => {
    const half = Math.min(text.length * 3.6 + 6, 150), lx = Math.min(Math.max(x, half), 360 - half);
    return { text, lx, ly, box: [lx - half, ly - 12, lx + half, ly + 4] };
  };
  // The name of a place with a mark: under the mark (over it at the bottom edge).
  const labelAt = (name, x, y) => textAt(short(name), x, y > 250 ? y - 20 : y + 30);
  // A landmark has no mark: its name stands where the place is.
  const landmarkAt = (name, x, y) => textAt(short(name), x, Math.min(Math.max(y + 4, 16), 286));
  const overlap = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
  // Where a yard or a mom-named place may stand, in order: at a house (never on water), then on a street (a bridge is a street too).
  const spotPoints = f => [f && f.houses ? [...f.houses.values()].flat().map(h => [h.x, h.y]) : [], f ? f.streets.flatMap(s => s.p) : []];
  // The circle a place's mark (and the count of moms on it) takes on the scheme.
  const MARK = 16;
  const markBox = (x, y) => [x - MARK, y - MARK, x + MARK, y + MARK];
  // A spot for the yard or a mom-named place: away from the taken places, its name clear of their marks and names
  // and its mark clear of their names; nearest to `want`. `sets` are point lists tried in order (spotPoints).
  // When no point is free, the one that is least in the way: a mark next to a mark is worst, a name over a mark
  // (it hides the count of moms) is next, a name over a name least (the scheme then drops one of them).
  const freeSpot = (sets, taken, name, want, gap = 34) => {
    const inner = pts => pts.filter(([x, y]) => x > 30 && x < 330 && y > 30 && y < 260);
    const clashes = ([x, y]) => { const box = labelAt(name, x, y).box, mark = markBox(x, y);
      return taken.reduce((sum, t) => { const tl = labelAt(t.name, t.x, t.y).box;
        return sum + (Math.hypot(t.x - x, t.y - y) < gap ? 4 : 0) + (overlap(box, markBox(t.x, t.y)) || overlap(mark, tl) ? 2 : 0) + (overlap(box, tl) ? 1 : 0); }, 0); };
    const d = ([x, y]) => Math.hypot(x - want[0], y - want[1]);
    const nearest = pts => { const p = [...pts].sort((a, b) => d(a) - d(b))[0]; return { x: p[0], y: p[1] }; };
    for (const pts of sets) { const free = inner(pts).filter(p => !clashes(p)); if (free.length) return nearest(free); }
    const all = sets.flatMap(inner);
    if (!all.length) return { x: want[0], y: want[1] };
    const scored = all.map(p => [clashes(p), p]), least = Math.min(...scored.map(s => s[0]));
    return nearest(scored.filter(s => s[0] === least).map(s => s[1]));
  };

  // ---------- Search ----------
  const key = s => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,()№;:]/g, ' ').replace(/\s+/g, ' ').trim();
  const HOUSE = /^(\d+[а-я]?(\/\d+)?|д|дом|кв|квартира|корп|корпус|к|стр|строение|подъезд|этаж)$/;
  // What was typed → words to look for. A house number at the end is dropped: the search goes by street.
  const parse = q => {
    const words = key(q).split(' ').filter(Boolean);
    let house = false;
    while (words.length > 1 && HOUSE.test(words[words.length - 1])) { words.pop(); house = true; }
    return { words, house };
  };
  const fits = (words, name) => { const ws = key(name).split(' '); return words.every(w => ws.some(x => x.startsWith(w))); };
  // Names that start with the query first («ул. Шам…» → the street, not the square on it), then shorter ones; a place wins a tie.
  const suggest = (places, streets, q, max = 6) => {
    const { words, house } = parse(q);
    if (words.join('').length < 3) return { items: [], house };
    const rank = (n, place) => (key(n).startsWith(words[0]) ? 0 : 1000) + n.length * 2 - (place ? 1 : 0);
    const ps = places.filter(z => fits(words, z.name)).map(z => ({ kind: 'place', id: z.id, name: z.name, pts: [[z.x, z.y]], r: rank(z.name, true) }));
    const ss = streets.filter(s => fits(words, s.n)).map(s => ({ kind: 'street', id: s.n, name: s.n, pts: s.p, r: rank(s.n, false) }));
    return { items: ps.concat(ss).sort((a, b) => a.r - b.r).slice(0, max).map(({ r, ...it }) => it), house };
  };

  // ---------- Address: street, then house, only values from the district's data ----------
  const houseKey = h => String(h).toLowerCase().replace(/ё/g, 'е').replace(/корпус/g, 'к').replace(/строение/g, 'с').replace(/[\s.]/g, '');
  // Streets that have houses, for what is typed. «Шаманова 22» also offers the houses that start with 22 on that street.
  const addrStreets = (file, q, max = 8) => {
    if (!file || !file.houses.size) return [];
    const words = key(q).split(' ').filter(Boolean);
    let no = '';
    while (words.length > 1 && /^\d/.test(words[words.length - 1])) no = words.pop() + no;
    if (words.join('').length < 3) return [];
    const rank = n => (key(n).startsWith(words[0]) ? 0 : 1000) + n.length;
    const out = [];
    for (const st of [...file.houses.keys()].filter(st => fits(words, st)).sort((a, b) => rank(a) - rank(b))) {
      const hs = no ? file.houses.get(st).filter(h => houseKey(h.n).startsWith(houseKey(no))) : [];
      if (no && hs.length) hs.slice(0, 3).forEach(h => out.push({ s: st, h }));
      else out.push({ s: st, h: null });
      if (out.length >= max) break;
    }
    return out.slice(0, max);
  };
  // Houses of a street that start with what is typed; nothing typed — the first ones.
  const addrHouses = (file, street, q, max = 12) => {
    const list = file && file.houses.get(street);
    if (!list) return [];
    const k = houseKey(q || '');
    return list.filter(h => !k || houseKey(h.n).startsWith(k)).slice(0, max);
  };
  const addrExact = (file, street, q) => { const list = file && file.houses.get(street); const k = houseKey(q || ''); return list && k ? list.find(h => houseKey(h.n) === k) || null : null; };

  // Metres from a point to the nearest of `pts` (scheme units × metres per unit), and how to say it.
  const distM = (k, pts, x, y) => Math.min(...pts.map(([px, py]) => Math.hypot(px - x, py - y))) * k;
  const say = m => m < 950 ? `≈ ${Math.max(100, Math.round(m / 100) * 100)} м`
    : m < 9500 ? `≈ ${String(Math.round(m / 100) / 10).replace('.', ',')} км` : `≈ ${Math.round(m / 1000)} км`;

  return { filesFor, check, layers, slots, labelAt, landmarkAt, short, overlap, markBox, spotPoints, freeSpot, parse, suggest, addrStreets, addrHouses, addrExact, distM, say };
})();
