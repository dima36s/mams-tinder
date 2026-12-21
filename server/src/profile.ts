// Профиль мамы: чтение и правка. Сервер повторяет каждую проверку прототипа (js/rules.js) — приложению он не доверяет.
import { day, fail, json, str } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { sendCode, signedOut, takeCode } from './auth';

const WHOLE = 'Весь город';
const CITY_NAME = /^[А-Яа-яЁёA-Za-z][А-Яа-яЁёA-Za-z .-]{0,59}$/;
const ZONE = /^[a-z0-9_-]{1,40}$/;
const SEXES = ['boy', 'girl'];
const MAX_CHILDREN = 4, MAX_MONTHS = 47; // a child up to three years old, plus room to grow until the profile is updated

export type Child = { m: number; y: number; sex?: string };

// What the app gets about its own mom. The name comes from verification; gender and date of birth are not here.
export async function meOf(ctx: Ctx, u: User) {
  const [city] = u.city_id ? await ctx.sql`select id, name, region, lat::float8 as lat, lon::float8 as lon from cities where id = ${u.city_id}` : [];
  const [district] = u.district_id ? await ctx.sql`select name from districts where id = ${u.district_id}` : [];
  const sub = !!u.sub_until && new Date(u.sub_until) > ctx.cfg.now();
  return {
    id: u.id, phone: u.phone, name: u.name,
    verifiedBy: u.verified_by, verifiedAt: day(u.verified_at), consentAt: day(u.consent_at),
    city: city ? { ...city } : u.custom_city ? { name: u.custom_city, custom: true } : null,
    district: u.whole_city ? '' : u.district_id ?? null,
    area: u.whole_city ? WHOLE : district ? district.name : '',
    children: u.children, interests: u.interests, times: u.times, about: u.about, zone: u.zone,
    visibility: u.visibility, settings: u.settings, onboarded: u.onboarded, sub: { active: sub }
  };
}

const FIELDS = new Set(['city', 'district', 'children', 'interests', 'times', 'about', 'visibility', 'settings', 'zone', 'onboarded']);

// Interests from the list are kept as written in the list; own ones: up to five, up to 50 letters, no links or phones.
function interestsOf(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > R.INTERESTS.length + R.OWN_MAX * 2) fail(400, 'bad_interests');
  const out: string[] = [], seen = new Set<string>();
  let own = 0;
  for (const raw of v as unknown[]) {
    const t = str(raw);
    if (!t) fail(400, 'bad_interests');
    const key = R.ikey(t);
    if (seen.has(key)) continue;
    const preset = R.INTERESTS.find(p => R.ikey(p) === key);
    if (!preset) {
      if (t.length > R.OWN_LEN) fail(400, 'interest_long');
      if (R.unsafeText(t)) fail(400, 'interest_unsafe');
      if (++own > R.OWN_MAX) fail(400, 'interest_many');
    }
    seen.add(key); out.push(preset ?? t);
  }
  return out;
}

function childrenOf(v: unknown, now: Date): Child[] {
  if (!Array.isArray(v) || !v.length || v.length > MAX_CHILDREN) fail(400, 'bad_children');
  return (v as unknown[]).map(c => {
    const o = (c ?? {}) as Record<string, unknown>;
    const m = o.m, y = o.y;
    if (!Number.isInteger(m) || !Number.isInteger(y) || (m as number) < 1 || (m as number) > 12) fail(400, 'bad_children');
    const months = R.ageMonths({ m: m as number, y: y as number }, now);
    if (months < 0 || months > MAX_MONTHS) fail(400, 'bad_children');
    if (o.sex !== undefined && !SEXES.includes(o.sex as string)) fail(400, 'bad_children');
    return { m: m as number, y: y as number, ...(o.sex ? { sex: o.sex as string } : {}) };
  });
}

async function patchMe(ctx: Ctx, b: Record<string, unknown>) {
  const u = ctx.user!, now = ctx.cfg.now();
  for (const k of Object.keys(b)) if (!FIELDS.has(k)) fail(400, 'bad_field', { field: k });
  const next = {
    city_id: u.city_id as string | null, custom_city: u.custom_city as string | null, district_id: u.district_id as string | null, whole_city: u.whole_city as boolean,
    children: u.children as Child[], interests: u.interests as string[], times: u.times as string[], about: u.about as string,
    visibility: u.visibility as string, settings: u.settings as Record<string, boolean>, zone: u.zone as string | null, onboarded: u.onboarded as boolean
  };
  if ('city' in b) {
    const c = (b.city ?? {}) as Record<string, unknown>;
    if (c.custom === true) {
      const name = str(c.name);
      if (!CITY_NAME.test(name) || R.unsafeText(name)) fail(400, 'bad_city');
      Object.assign(next, { city_id: null, custom_city: name, district_id: null, whole_city: true });
    } else {
      const id = str(c.id);
      const [row] = id ? await ctx.sql`select id from cities where id = ${id}` : [];
      if (!row) fail(400, 'bad_city');
      if (id !== u.city_id) Object.assign(next, { city_id: id, custom_city: null, district_id: null, whole_city: false });
    }
  }
  if ('district' in b) {
    const d = b.district;
    if (d === null) Object.assign(next, { district_id: null, whole_city: false });
    else if (d === '') {
      if (!next.city_id && !next.custom_city) fail(400, 'bad_district');
      Object.assign(next, { district_id: null, whole_city: true });
    } else {
      const id = str(d);
      const [row] = id && next.city_id ? await ctx.sql`select id from districts where id = ${id} and city_id = ${next.city_id}` : [];
      if (!row) fail(400, 'bad_district');
      Object.assign(next, { district_id: id, whole_city: false });
    }
  }
  if ('children' in b) next.children = childrenOf(b.children, now);
  if ('interests' in b) next.interests = interestsOf(b.interests);
  if ('times' in b) {
    if (!Array.isArray(b.times) || (b.times as unknown[]).some(t => !R.TIMES.includes(t as string))) fail(400, 'bad_times');
    next.times = [...new Set(b.times as string[])];
  }
  if ('about' in b) {
    if (typeof b.about !== 'string') fail(400, 'bad_about');
    const t = (b.about as string).trim();
    if (t.length > R.ABOUT_LEN) fail(400, 'about_long');
    if (R.unsafeText(t)) fail(400, 'about_unsafe');
    next.about = t;
  }
  if ('visibility' in b) {
    if (!['plan', 'hidden'].includes(b.visibility as string)) fail(400, 'bad_visibility');
    next.visibility = b.visibility as string;
  }
  if ('settings' in b) {
    const s = (b.settings ?? {}) as Record<string, unknown>;
    if (typeof s !== 'object' || typeof s.invites !== 'boolean' || typeof s.walkers !== 'boolean') fail(400, 'bad_settings');
    next.settings = { invites: s.invites as boolean, walkers: s.walkers as boolean };
  }
  if ('zone' in b) {
    if (b.zone !== null && !ZONE.test(String(b.zone))) fail(400, 'bad_zone');
    next.zone = b.zone as string | null;
  }
  if ('onboarded' in b) {
    if (b.onboarded !== true) fail(400, 'bad_field', { field: 'onboarded' });
    const done = u.verified_at && u.name && (next.city_id || next.custom_city) && (next.district_id || next.whole_city) && next.children.length;
    if (!done) fail(400, 'incomplete');
    next.onboarded = true;
  }
  const [user] = await ctx.sql`update users set
      city_id = ${next.city_id}, custom_city = ${next.custom_city}, district_id = ${next.district_id}, whole_city = ${next.whole_city},
      children = ${next.children}::jsonb, interests = ${next.interests}, times = ${next.times}, about = ${next.about},
      visibility = ${next.visibility}, settings = ${next.settings}::jsonb, zone = ${next.zone}, onboarded = ${next.onboarded}
    where id = ${u.id} returning *`;
  return user as User;
}

export const profileRoutes: RouteDef[] = [
  ['GET', '/api/me', 'user', async ctx => json({ me: await meOf(ctx, ctx.user!) })],

  ['PATCH', '/api/me', 'verified', async ctx => {
    const user = await patchMe(ctx, await ctx.body());
    ctx.changed?.(user);
    return json({ me: await meOf(ctx, user) });
  }],

  // Согласие — отдельный документ; его версия и время сохраняются до подтверждения и анкеты.
  ['POST', '/api/me/consent', 'user', async ctx => {
    const version = str((await ctx.body()).version);
    if (!version || version.length > 20) fail(400, 'bad_version');
    const [user] = await ctx.sql`update users set consent_version = ${version}, consent_at = ${ctx.cfg.now()} where id = ${ctx.user!.id} returning *`;
    return json({ me: await meOf(ctx, user as User) });
  }],

  // Смена номера: код на новый номер; старому номеру — уведомление.
  ['POST', '/api/me/phone', 'user', async ctx => {
    const raw = (await ctx.body()).phone;
    if (R.validPhone(raw) && R.normPhone(raw) === ctx.user!.phone) fail(400, 'same_phone');
    return json(await sendCode(ctx, raw, 'change', ctx.user!.id));
  }],

  ['POST', '/api/me/phone/confirm', 'user', async ctx => {
    const u = ctx.user!;
    const phone = await takeCode(ctx, { userId: u.id, purpose: 'change' }, (await ctx.body()).code);
    const [taken] = await ctx.sql`select 1 from users where phone = ${phone} and id <> ${u.id}`;
    if (taken) fail(409, 'phone_taken');
    const [user] = await ctx.sql`update users set phone = ${phone} where id = ${u.id} returning *`;
    if (u.phone) await ctx.cfg.sms.send(u.phone, 'Номер для входа в MommyFlow изменён. Если это были не вы, напишите в поддержку.').catch(() => {});
    return json({ me: await meOf(ctx, user as User) });
  }],

  // Удаление аккаунта: профиль, номер, подтверждение, сессии и всё, что мама добавила, — сразу.
  ['DELETE', '/api/me', 'user', async ctx => {
    const id = ctx.user!.id;
    await ctx.sql`delete from users where id = ${id}`;
    ctx.live?.drop(id);
    ctx.changed?.(ctx.user!);
    return signedOut(ctx);
  }],

  // Только для разработки: подписка включается без оплаты, чтобы проверить точку на карте.
  ['POST', '/api/dev/sub', 'verified', async ctx => {
    if (!ctx.cfg.dev) fail(404, 'not_found');
    const on = (await ctx.body()).on === true;
    const [user] = await ctx.sql`update users set sub_until = ${on ? new Date(ctx.cfg.now().getTime() + 30 * 86_400_000) : null} where id = ${ctx.user!.id} returning *`;
    return json({ me: await meOf(ctx, user as User) });
  }]
];
