// «Рядом»: мамы города, «Гуляю сейчас», блокировки и жалобы. Права — в scope.ts, одно правило на все списки.
import { fail, json, str, UUID } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { areaOf, audienceOf, canSee, publicMom, scaleOf, schemeOf, visibleMoms } from './scope';

const MIN = 60_000;

// Something about `u` changed: everyone who sees her hears «topic» and asks again.
export async function tell(ctx: Ctx, u: User, topic: string) {
  if (!ctx.live) return;
  ctx.live.send(await audienceOf(ctx.sql, u), topic);
}

async function myWalk(ctx: Ctx) {
  const [w] = await ctx.sql`select * from walking where user_id = ${ctx.user!.id} and until > ${ctx.cfg.now()}`;
  if (!w) return null;
  return { zone: w.zone, pin: w.pin_x === null ? null : { x: w.pin_x, y: w.pin_y }, detail: w.detail, note: w.note,
    started: new Date(w.started_at).getTime(), until: new Date(w.until).getTime() };
}

function placeOf(b: Record<string, unknown>) {
  const zone = b.zone ?? null, pin = b.pin ?? null;
  if (zone !== null && !/^[a-z0-9_-]{1,40}$/.test(String(zone))) fail(400, 'bad_zone');
  let p: { x: number; y: number } | null = null;
  if (pin !== null) {
    const o = pin as Record<string, unknown>;
    const x = Number(o.x), y = Number(o.y);
    if (typeof o !== 'object' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 360 || y < 0 || y > 290) fail(400, 'bad_pin');
    p = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }
  if (zone !== null && p) fail(400, 'bad_place');
  return { zone: zone as string | null, pin: p };
}

// A short text other moms will see: no address, house number, link or phone.
export function safeShort(v: unknown, max: number, code: string) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail(400, `bad_${code}`);
  const t = str(v);
  if (t.length > max) fail(400, `${code}_long`);
  if (R.detailBad(t)) fail(400, `${code}_unsafe`);
  return t;
}

export const nearbyRoutes: RouteDef[] = [
  ['GET', '/api/moms', 'member', async ctx => {
    const now = ctx.cfg.now(), me = ctx.user!;
    const rows = await visibleMoms(ctx.sql, me, now);
    return json({ moms: rows.map((u: User) => publicMom(u, me, now)) });
  }],

  ['GET', '/api/walking', 'member', async ctx => {
    const now = ctx.cfg.now(), me = ctx.user!;
    const rows = (await visibleMoms(ctx.sql, me, now)).filter((u: User) => u.w_until);
    const walking = [];
    for (const u of rows) {
      const scheme = schemeOf(u);
      walking.push({
        mom: u.id, zone: u.w_zone, area: u.pin_x === null ? null : areaOf(u.pin_x, u.pin_y, await scaleOf(ctx.siteDir, scheme)), scheme,
        ago: Math.max(0, Math.round((now.getTime() - new Date(u.w_started).getTime()) / MIN)),
        left: Math.max(0, Math.round((new Date(u.w_until).getTime() - now.getTime()) / MIN)),
        note: u.w_note, detail: u.w_detail
      });
    }
    return json({ walking, mine: await myWalk(ctx) });
  }],

  // Начать прогулку или сменить место. Без minutes — время прогулки не меняется.
  ['PUT', '/api/walking', 'member', async ctx => {
    const b = await ctx.body(), now = ctx.cfg.now(), me = ctx.user!;
    const { zone, pin } = placeOf(b);
    const note = safeShort(b.note, R.NOTE_LEN, 'note'), detail = safeShort(b.detail, R.DETAIL_LEN, 'detail');
    const was = await myWalk(ctx);
    let started = was ? new Date(was.started) : now, until = was ? new Date(was.until) : new Date(now.getTime() + 60 * MIN);
    if (b.minutes !== undefined) {
      const m = b.minutes;
      if (!Number.isInteger(m) || (m as number) < R.WALK_MIN || (m as number) > R.WALK_MAX) fail(400, 'bad_minutes');
      until = new Date(now.getTime() + (m as number) * MIN);
      if (!was) started = now;
    }
    await ctx.sql`insert into walking (user_id, zone, pin_x, pin_y, detail, note, started_at, until)
      values (${me.id}, ${zone}, ${pin?.x ?? null}, ${pin?.y ?? null}, ${detail}, ${note}, ${started}, ${until})
      on conflict (user_id) do update set zone = excluded.zone, pin_x = excluded.pin_x, pin_y = excluded.pin_y,
        detail = excluded.detail, note = excluded.note, started_at = excluded.started_at, until = excluded.until`;
    await tell(ctx, me, 'walking');
    return json({ mine: await myWalk(ctx) });
  }],

  ['DELETE', '/api/walking', 'member', async ctx => {
    await ctx.sql`delete from walking where user_id = ${ctx.user!.id}`;
    await tell(ctx, ctx.user!, 'walking');
    return json({ mine: null });
  }],

  ['GET', '/api/blocks', 'member', async ctx => {
    // Her own list: the names of the moms she blocked (she knows them; they no longer appear anywhere else).
    const rows = await ctx.sql`select b.blocked as id, u.name from blocks b join users u on u.id = b.blocked where b.blocker = ${ctx.user!.id} order by b.created_at`;
    return json({ blocked: rows.map((r: { id: string; name: string }) => ({ id: r.id, name: r.name })) });
  }],

  ['POST', '/api/blocks', 'member', async ctx => {
    const me = ctx.user!, id = str((await ctx.body()).mom);
    if (!UUID.test(id) || id === me.id) fail(400, 'bad_mom');
    const [u] = await ctx.sql`select * from users where id = ${id}`;
    if (!u) fail(404, 'not_found');
    await ctx.sql`insert into blocks (blocker, blocked, created_at) values (${me.id}, ${id}, ${ctx.cfg.now()}) on conflict do nothing`;
    // Both lists change at once: hers and the blocked mom's.
    ctx.live?.send([me.id, id], 'moms');
    return json({ ok: true });
  }],

  // «Разблокировать всех», как в прототипе.
  ['DELETE', '/api/blocks', 'member', async ctx => {
    await ctx.sql`delete from blocks where blocker = ${ctx.user!.id}`;
    await tell(ctx, ctx.user!, 'moms');
    return json({ ok: true });
  }],

  ['POST', '/api/reports', 'member', async ctx => {
    const me = ctx.user!, b = await ctx.body(), now = ctx.cfg.now();
    const kind = str(b.kind), target = str(b.target), reason = str(b.reason);
    if (kind !== 'mom') fail(400, 'bad_kind');
    if (!R.REPORT_REASONS.includes(reason)) fail(400, 'bad_reason');
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length > 500) fail(400, 'text_long');
    if (!UUID.test(target) || !(await canSee(ctx.sql, me, target, now))) fail(404, 'not_found');
    await ctx.sql.begin(async tx => {
      await tx`insert into reports (reporter, kind, target, reason, text, created_at) values (${me.id}, ${kind}, ${target}, ${reason}, ${text}, ${now})`;
      if (b.block === true) await tx`insert into blocks (blocker, blocked, created_at) values (${me.id}, ${target}, ${now}) on conflict do nothing`;
    });
    if (b.block === true) ctx.live?.send([me.id, target], 'moms');
    return json({ ok: true });
  }]
];
