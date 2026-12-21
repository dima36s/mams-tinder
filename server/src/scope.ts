// Кого мама видит. Одно правило на все списки: подтверждённые мамы с заполненной анкетой из того же города,
// без блокировки в любую сторону; «Скрытые» — только пока гуляют, а ещё тем, с кем у них чат, и той, кому сами отправили запрос. Свой район — мамы района и «всего города»;
// остальные мамы города помечены near («соседний район») — приложение показывает их по фильтру «шире района».
import type { SQL } from 'bun';
import { join } from 'node:path';
import type { User } from './app';
import { R } from './rules';

// Mom rows visible to `me`, with her current walk (if any). At most 300: the nearest first, those walking now first.
export async function visibleMoms(sql: SQL, me: User, now: Date, only?: string) {
  return sql`
    select u.*, w.zone as w_zone, w.pin_x, w.pin_y, w.note as w_note, w.detail as w_detail, w.started_at as w_started, w.until as w_until
    from users u
    left join walking w on w.user_id = u.id and w.until > ${now}
    where u.id <> ${me.id} and u.onboarded and u.verified_at is not null
      and (${only ?? null}::uuid is null or u.id = ${only ?? null}::uuid)
      and (u.city_id = ${me.city_id ?? null} or (${me.custom_city ?? null}::text is not null and lower(u.custom_city) = lower(${me.custom_city ?? null})))
      and (u.visibility = 'plan' or w.user_id is not null
        or exists (select 1 from chats c where c.kind = 'pair' and c.a = least(u.id, ${me.id}::uuid) and c.b = greatest(u.id, ${me.id}::uuid))
        or exists (select 1 from requests r where r.from_user = u.id and r.to_user = ${me.id}))
      and not exists (select 1 from blocks b where (b.blocker = ${me.id} and b.blocked = u.id) or (b.blocker = u.id and b.blocked = ${me.id}))
    order by (w.user_id is null), (not (u.whole_city or ${me.whole_city} or u.district_id is not distinct from ${me.district_id ?? null})), u.created_at desc
    limit 300`;
}

export async function canSee(sql: SQL, me: User, momId: string, now: Date) {
  return (await visibleMoms(sql, me, now, momId)).length > 0;
}

// Everyone who should hear that something about `u` changed: moms of her city who do not block her either way, and herself.
export async function audienceOf(sql: SQL, u: User) {
  const rows = await sql`
    select v.id from users v
    where v.onboarded and (v.city_id = ${u.city_id ?? null} or (${u.custom_city ?? null}::text is not null and lower(v.custom_city) = lower(${u.custom_city ?? null})))
      and not exists (select 1 from blocks b where (b.blocker = v.id and b.blocked = ${u.id}) or (b.blocker = ${u.id} and b.blocked = v.id))`;
  return [u.id, ...rows.map((r: { id: string }) => r.id)];
}

export const isNear = (me: User, u: User) => !(me.whole_city || u.whole_city || u.district_id === me.district_id);
export const schemeOf = (u: User): string | null => u.whole_city ? u.city_id ?? null : u.district_id ?? null;

// What another mom gets: the child's age range and sex, never the month of birth; no phone, no status.
export function publicMom(u: User, me: User, now: Date) {
  const c = new Date(u.created_at);
  return {
    id: u.id, name: u.name,
    kids: (u.children as { m: number; y: number; sex?: string }[]).map(k => ({ range: R.rangeOf(R.ageMonths(k, now)), ...(k.sex ? { sex: k.sex } : {}) })),
    about: u.about, interests: u.interests, times: u.times, zone: u.zone,
    since: `${c.getUTCFullYear()}-${String(c.getUTCMonth() + 1).padStart(2, '0')}`,
    near: isNear(me, u)
  };
}

// The scale of a district's scheme (metres per unit) from its file in data/places, for rounding points to an area.
const scales = new Map<string, number>();
export async function scaleOf(siteDir: string, scheme: string | null): Promise<number | null> {
  if (!scheme || !/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(scheme)) return null;
  if (scales.has(scheme)) return scales.get(scheme)!;
  try {
    const k = Number((await Bun.file(join(siteDir, 'data', 'places', scheme.replace('/', '__') + '.json')).json()).k);
    if (!(k > 0)) return null;
    scales.set(scheme, k); return k;
  } catch { return null; }
}
// A point becomes an area of about 200 m: the centre of its cell on the scheme.
export function areaOf(x: number, y: number, k: number | null) {
  const cell = Math.max(3, Math.round(200 / (k ?? 50)));
  return { x: Math.round(x / cell) * cell, y: Math.round(y / cell) * cell };
}
