// «Дневник малыша»: сон, кормление и подгузники. Хранится только на телефоне мамы (localStorage 'mf-diary'),
// на сервер не уходит: записи о сне и кормлении ребёнка близки к данным о здоровье (152-ФЗ).
// Запись: { id, kid, kind: 'sleep'|'breast'|'bottle'|'diaper', start, end?, sides?[{ side: 'L'|'R', start, end }],
// ml?, milk?: 'breast'|'formula', diaper?: 'wet'|'dirty'|'both', walk? }. kid — номер малыша в профиле.
(() => {
  const KEY = 'mf-diary', MIN = 60000, H = 60 * MIN, DAY = 24 * H, KEEP = 60 * DAY;

  // Сколько малыш обычно бодрствует, минуты: [до месяцев (не включая), от, до]. Ориентир, не медицинская норма.
  // Источники: The Bump (по месяцам), Care.com со слов неонатолога Pediatrix, Cradlewise (2–3 года).
  const WAKE = [[2, 45, 90], [3, 60, 90], [4, 75, 120], [6, 90, 150], [9, 120, 180], [12, 150, 240], [18, 180, 240], [24, 240, 360], [Infinity, 330, 420]];
  const wakeRange = months => { const w = WAKE.find(x => months < x[0]); return [w[1], w[2]]; };

  const fmtDur = ms => {
    const m = Math.max(0, Math.round(ms / MIN));
    if (m < 1) return 'меньше минуты';
    const h = Math.floor(m / 60), r = m % 60;
    return h ? (r ? `${h} ч ${r} мин` : `${h} ч`) : `${r} мин`;
  };
  const hours = m => String(m / 60).replace('.', ',');
  // «45–90 мин», «1 ч 15 мин – 2 ч», «2–3 ч», «5,5–7 ч».
  const fmtRange = ([a, b]) => a < 60 ? `${a}–${b} мин` : a % 30 || b % 30 ? `${fmtDur(a * MIN)} – ${fmtDur(b * MIN)}` : `${hours(a)}–${hours(b)} ч`;

  const lastSide = e => e.sides[e.sides.length - 1];
  const running = e => e.kind === 'sleep' ? e.end == null : e.kind === 'breast' ? lastSide(e).end == null : false;
  const endOf = (e, now) => e.kind === 'sleep' ? (e.end ?? now) : e.kind === 'breast' ? (lastSide(e).end ?? now) : e.start;
  const sideMs = (e, now) => {
    const t = { L: 0, R: 0 };
    for (const s of e.sides) t[s.side] += (s.end ?? now) - s.start;
    return t;
  };
  const durationOf = (e, now) => e.kind === 'breast' ? Object.values(sideMs(e, now)).reduce((a, b) => a + b, 0) : endOf(e, now) - e.start;
  const overlap = (e, from, to, now) => Math.max(0, Math.min(endOf(e, now), to) - Math.max(e.start, from));

  // A day's entries: those that start in it, and a sleep that runs into it (the night).
  const dayEntries = (list, kid, from, to, now) => list
    .filter(e => e.kid === kid && ((e.start >= from && e.start < to) || (e.kind === 'sleep' && overlap(e, from, to, now) > 0)))
    .sort((a, b) => b.start - a.start);

  const dayTotals = (list, kid, from, to, now) => {
    const t = { sleep: 0, feeds: 0, breast: 0, ml: 0, diapers: 0 };
    for (const e of list) {
      if (e.kid !== kid) continue;
      if (e.kind === 'sleep') { t.sleep += overlap(e, from, to, now); continue; }
      if (e.start < from || e.start >= to) continue;
      if (e.kind === 'breast') { t.feeds++; t.breast += durationOf(e, now); }
      else if (e.kind === 'bottle') { t.feeds++; t.ml += e.ml || 0; }
      else if (e.kind === 'diaper') t.diapers++;
    }
    return t;
  };

  // What is going on now for one child.
  const nowOf = (list, kid, now) => {
    const mine = list.filter(e => e.kid === kid).sort((a, b) => b.start - a.start);
    const sleeps = mine.filter(e => e.kind === 'sleep');
    const lastEnded = sleeps.filter(e => e.end != null).sort((a, b) => b.end - a.end)[0];
    return {
      sleep: sleeps.find(e => e.end == null) || null,
      breast: mine.find(e => e.kind === 'breast' && running(e)) || null,
      wokeAt: lastEnded && !sleeps.some(e => e.end == null) ? lastEnded.end : null,
      lastFeed: mine.find(e => e.kind === 'breast' || e.kind === 'bottle') || null,
      lastBreast: mine.find(e => e.kind === 'breast' && !running(e)) || null,
      lastDiaper: mine.find(e => e.kind === 'diaper') || null
    };
  };

  const fresh = () => ({ kid: 0, entries: [] });
  const load = (now = Date.now()) => {
    let d;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { d = null; }
    if (!d || !Array.isArray(d.entries)) d = fresh();
    d.entries = d.entries.filter(e => e && typeof e.start === 'number' && (running(e) || endOf(e, now) > now - KEEP));
    return d;
  };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* full or private mode: the diary lives in memory until reload */ } };
  const clear = () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } };
  const newId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  globalThis.MR_DIARY = { KEY, MIN, H, DAY, WAKE, wakeRange, fmtDur, fmtRange, lastSide, running, endOf, sideMs, durationOf, overlap, dayEntries, dayTotals, nowOf, fresh, load, save, clear, newId };
})();
