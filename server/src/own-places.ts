// Свои места района: видны всем мамам той же схемы, у мамы до трёх, без адресов и телефонов,
// одинаковые названия — одно место. Жалоба скрывает место у пожаловавшейся и уходит модератору.
import { fail, json, str, UUID } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { audienceOf, schemeOf } from './scope';

// Мамы без района (свой город) делят места всего своего города.
export const schemeKey = (u: User) => schemeOf(u) ?? (u.custom_city ? `custom:${String(u.custom_city).toLowerCase()}` : null);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const placeOut = (p: Record<string, any>, me: User) =>
  ({ id: p.id, name: p.name, x: p.x, y: p.y, by: p.by_user, byName: p.by_name, mine: p.by_user === me.id });

async function tellPlaces(ctx: Ctx, me: User) {
  if (ctx.live) ctx.live.send(await audienceOf(ctx.sql, me), 'places');
}

export const placeRoutes: RouteDef[] = [
  ['GET', '/api/places', 'member', async ctx => {
    const me = ctx.user!, scheme = schemeKey(me);
    if (!scheme) return json({ places: [] });
    const rows = await ctx.sql`
      select p.*, u.name as by_name from own_places p join users u on u.id = p.by_user
      where p.scheme = ${scheme}
        and not exists (select 1 from place_reports r where r.place = p.id and r.reporter = ${me.id})
        and not exists (select 1 from blocks b where (b.blocker = ${me.id} and b.blocked = p.by_user) or (b.blocker = p.by_user and b.blocked = ${me.id}))
      order by p.created_at`;
    return json({ places: rows.map((p: Record<string, any>) => placeOut(p, me)) });
  }],

  ['POST', '/api/places', 'member', async ctx => {
    const me = ctx.user!, b = await ctx.body(), scheme = schemeKey(me);
    if (!scheme) fail(400, 'no_scheme');
    const name = str(b.name);
    if (!name) fail(400, 'bad_name');
    if (name.length > R.PLACE_LEN) fail(400, 'place_long');
    if (R.unsafeText(name) || R.PLACE_ADDR.test(name)) fail(400, 'place_unsafe');
    const x = Number(b.x), y = Number(b.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 360 || y < 0 || y > 290) fail(400, 'bad_pin');
    const key = R.ikey(name);
    const [same] = await ctx.sql`select p.*, u.name as by_name from own_places p join users u on u.id = p.by_user where p.scheme = ${scheme} and p.name_key = ${key}`;
    if (same) return json({ place: placeOut(same, me), existing: true });
    const [{ n }] = await ctx.sql`select count(*)::int as n from own_places where by_user = ${me.id}`;
    if (n >= R.PLACES_MAX) fail(409, 'places_max');
    const [p] = await ctx.sql`insert into own_places (scheme, name, name_key, x, y, by_user, created_at)
      values (${scheme}, ${cap(name)}, ${key}, ${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}, ${me.id}, ${ctx.cfg.now()})
      on conflict (scheme, name_key) do nothing returning *`;
    if (!p) fail(409, 'place_taken');
    await tellPlaces(ctx, me);
    return json({ place: placeOut({ ...p, by_name: me.name }, me) });
  }],

  ['DELETE', '/api/places/:id', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const gone = await ctx.sql`delete from own_places where id = ${id} and by_user = ${me.id} returning id`;
    if (!gone.length) fail(404, 'not_found');
    await tellPlaces(ctx, me);
    return json({ ok: true });
  }],

  ['POST', '/api/places/:id/report', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const [p] = await ctx.sql`select * from own_places where id = ${id} and scheme = ${schemeKey(me)}`;
    if (!p) fail(404, 'not_found');
    await ctx.sql.begin(async tx => {
      const fresh = await tx`insert into place_reports (place, reporter) values (${id}, ${me.id}) on conflict do nothing returning place`;
      if (fresh.length) await tx`insert into reports (reporter, kind, target, reason, created_at) values (${me.id}, 'place', ${id}, 'Место', ${ctx.cfg.now()})`;
    });
    return json({ ok: true });
  }]
];
