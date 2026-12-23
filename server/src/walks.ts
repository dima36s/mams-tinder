// Прогулки: создание, запись, отмена. Номер дома и точку сервер отдаёт только организатору и записавшимся;
// адрес — только из файла района организатора, точка — только с подпиской.
import { join } from 'node:path';
import { fail, json, str, UUID } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { areaOf, audienceOf, scaleOf, schemeOf } from './scope';
import { safeShort } from './nearby';
import { schemeKey } from './own-places';

const H = 3_600_000, DAY = 24 * H;
const DEFAULT_TITLE = 'Прогулка с колясками', WALKS_MAX = 10;

// A district's file, read once: its places (id → name) and houses (street key → house key → house).
type House = { s: string; n: string; x: number; y: number };
type SchemeFile = { places: Map<string, string>; houses: Map<string, Map<string, House>> };
const files = new Map<string, SchemeFile | null>();
async function fileOf(siteDir: string, scheme: string | null) {
  if (!scheme || !/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(scheme)) return null;
  if (files.has(scheme)) return files.get(scheme)!;
  let raw: { places?: { id: string; n: string }[]; houses?: Record<string, [string, number, number][]> } | null = null;
  try { raw = await Bun.file(join(siteDir, 'data', 'places', scheme.replace('/', '__') + '.json')).json(); } catch { raw = null; }
  let file: SchemeFile | null = null;
  if (raw) {
    const houses = new Map<string, Map<string, House>>();
    for (const [s, list] of Object.entries(raw.houses ?? {})) {
      const k = R.streetKey(s), m = houses.get(k) ?? new Map<string, House>();
      for (const [n, x, y] of list) if (!m.has(R.houseKey(n))) m.set(R.houseKey(n), { s, n, x, y });
      houses.set(k, m);
    }
    file = { places: new Map((raw.places ?? []).map(p => [p.id, p.n])), houses };
  }
  files.set(scheme, file);
  return file;
}
const houseOf = async (siteDir: string, scheme: string | null, street: string, house: string) =>
  (await fileOf(siteDir, scheme))?.houses.get(R.streetKey(street))?.get(R.houseKey(house));

// The walks a mom may see: hosts of her city who do not block her either way (and she them), from three hours ago on.
// A cancelled walk only for its host and those who signed up.
async function visibleWalks(ctx: Ctx, me: User, only?: string) {
  const now = ctx.cfg.now();
  return ctx.sql`
    select w.*, coalesce(array_agg(g.mom order by g.mom = w.host desc, g.joined_at, g.mom) filter (where g.mom is not null), '{}') as going_ids,
           h.whole_city as h_whole, h.district_id as h_district
    from walks w
    join users h on h.id = w.host
    left join walk_going g on g.walk = w.id
    where w.starts_at > ${new Date(now.getTime() - 3 * H)}
      and (${only ?? null}::uuid is null or w.id = ${only ?? null}::uuid)
      and (w.cancelled_at is null or w.host = ${me.id} or exists (select 1 from walk_going mg where mg.walk = w.id and mg.mom = ${me.id}))
      and (w.host = ${me.id} or (
        (h.city_id = ${me.city_id ?? null} or (${me.custom_city ?? null}::text is not null and lower(h.custom_city) = lower(${me.custom_city ?? null})))
        and not exists (select 1 from blocks b where (b.blocker = ${me.id} and b.blocked = w.host) or (b.blocker = w.host and b.blocked = ${me.id}))))
    group by w.id, h.whole_city, h.district_id
    order by w.starts_at
    limit 300`;
}

// What a mom gets about a walk: the house and the point only if she hosts it or signed up.
async function walkOf(ctx: Ctx, w: Record<string, any>, me: User) {
  const going: string[] = w.going_ids;
  const inside = w.host === me.id || going.includes(me.id);
  const pin = w.pin_x === null ? null : { x: w.pin_x, y: w.pin_y };
  return {
    id: w.id, host: w.host, at: new Date(w.starts_at).toISOString(), title: w.title, zone: w.zone, place: w.place_name,
    pin: inside ? pin : null,
    area: pin && !inside ? areaOf(pin.x, pin.y, await scaleOf(ctx.siteDir, w.scheme)) : null,
    addr: w.street === null ? null : inside ? { s: w.street, n: w.house, x: w.addr_x, y: w.addr_y } : { s: w.street },
    scheme: w.scheme, detail: w.detail, age: w.age, indoor: w.indoor, going, cancelled: w.cancelled_at !== null,
    near: !(me.whole_city || w.h_whole || w.h_district === me.district_id)
  };
}

async function tellWalks(ctx: Ctx, host: User) {
  if (ctx.live) ctx.live.send(await audienceOf(ctx.sql, host), 'walks');
}

export const walkRoutes: RouteDef[] = [
  ['GET', '/api/walks', 'member', async ctx => {
    const me = ctx.user!, rows = await visibleWalks(ctx, me);
    const walks = [];
    for (const w of rows) walks.push(await walkOf(ctx, { ...w, ...(await houseXY(ctx, w)) }, me));
    return json({ walks });
  }],

  ['POST', '/api/walks', 'member', async ctx => {
    const me = ctx.user!, b = await ctx.body(), now = ctx.cfg.now();
    const t = Date.parse(String(b.at ?? ''));
    if (!Number.isFinite(t) || t < now.getTime() - 30 * 60_000 || t > now.getTime() + 8 * DAY) fail(400, 'bad_at');
    const title = b.title === undefined || str(b.title) === '' ? DEFAULT_TITLE : str(b.title);
    if (title.length > R.TITLE_LEN) fail(400, 'title_long');
    if (R.detailBad(title)) fail(400, 'title_unsafe');
    if (!R.AGES.includes(b.age as string)) fail(400, 'bad_age');
    const detail = safeShort(b.detail, R.DETAIL_LEN, 'detail');
    const places = ['zone', 'pin', 'addr'].filter(k => b[k] !== undefined && b[k] !== null);
    if (places.length !== 1) fail(400, 'bad_place');
    const [{ n }] = await ctx.sql`select count(*)::int as n from walks where host = ${me.id} and cancelled_at is null and starts_at > ${new Date(now.getTime() - 3 * H)}`;
    if (n >= WALKS_MAX) fail(409, 'walks_max');
    const scheme = schemeOf(me);
    let zone: string | null = null, placeName: string | null = null, pin: { x: number; y: number } | null = null, street: string | null = null, house: string | null = null;
    if (b.zone != null) {
      zone = String(b.zone);
      placeName = (await fileOf(ctx.siteDir, scheme))?.places.get(zone) ?? null;
      if (!placeName && UUID.test(zone)) {
        const [own] = await ctx.sql`select name from own_places where id = ${zone} and scheme = ${schemeKey(me)}`;
        placeName = own?.name ?? null;
      }
      if (!placeName) fail(400, 'bad_zone');
    }
    if (b.pin != null) {
      const o = b.pin as Record<string, unknown>, x = Number(o.x), y = Number(o.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 360 || y < 0 || y > 290) fail(400, 'bad_pin');
      if (!me.sub_until || new Date(me.sub_until) <= now) fail(403, 'sub_required');
      pin = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }
    if (b.addr != null) {
      const a = b.addr as Record<string, unknown>;
      const h = await houseOf(ctx.siteDir, scheme, str(a.s), str(a.n));
      if (!h) fail(400, 'bad_addr');
      street = str(a.s).slice(0, 80); house = h!.n;
    }
    const [w] = await ctx.sql.begin(async tx => {
      const rows = await tx`insert into walks (host, scheme, starts_at, title, zone, place_name, pin_x, pin_y, street, house, detail, age, indoor, created_at)
        values (${me.id}, ${scheme}, ${new Date(t)}, ${title}, ${zone}, ${placeName}, ${pin?.x ?? null}, ${pin?.y ?? null}, ${street}, ${house}, ${detail}, ${b.age as string}, ${b.indoor === true}, ${now})
        returning *`;
      await tx`insert into walk_going (walk, mom, joined_at) values (${rows[0].id}, ${me.id}, ${now})`;
      await tx`insert into chats (kind, walk, created_at) values ('walk', ${rows[0].id}, ${now})`; // the walk's chat, for the host and those who sign up
      return rows;
    });
    await tellWalks(ctx, me);
    const [row] = await visibleWalks(ctx, me, w.id);
    return json({ walk: await walkOf(ctx, { ...row, ...(await houseXY(ctx, row)) }, me) });
  }],

  ['DELETE', '/api/walks/:id', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    // Cancelled, not deleted: those who signed up see it marked, and its chat stays.
    const done = await ctx.sql`update walks set cancelled_at = coalesce(cancelled_at, ${ctx.cfg.now()}) where id = ${id} and host = ${me.id} returning id`;
    if (!done.length) fail(404, 'not_found');
    await tellWalks(ctx, me);
    return json({ ok: true });
  }],

  ['PUT', '/api/walks/:id/going', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const [w] = await visibleWalks(ctx, me, id);
    if (!w) fail(404, 'not_found');
    if (w.cancelled_at) fail(409, 'cancelled');
    await ctx.sql`insert into walk_going (walk, mom, joined_at) values (${id}, ${me.id}, ${ctx.cfg.now()}) on conflict do nothing`;
    await tellWalks(ctx, me);
    return json({ ok: true });
  }],

  ['DELETE', '/api/walks/:id/going', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const [w] = await visibleWalks(ctx, me, id);
    if (!w) fail(404, 'not_found');
    if (w.host === me.id) fail(409, 'host');
    await ctx.sql`delete from walk_going where walk = ${id} and mom = ${me.id}`;
    await tellWalks(ctx, me);
    return json({ ok: true });
  }]
];

// The house's point on the host's scheme, from the district file (not stored: the file is the source).
async function houseXY(ctx: Ctx, w: Record<string, any>) {
  if (w.street === null) return {};
  const h = await houseOf(ctx.siteDir, w.scheme, w.street, w.house);
  return { addr_x: h?.x ?? null, addr_y: h?.y ?? null };
}
