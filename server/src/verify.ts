// Подтверждение профиля: Госуслуги, MAX, Сбер ID, Т-ID, ВТБ ID, Альфа ID — одна точка для всех.
// Ответ сервиса → сверка «женщина, 18 лет и старше» → храним способ, дату и имя. Пол и дату рождения не храним.
// Договоров с сервисами пока нет: ответ — заглушка, только в режиме разработки. Настоящий OAuth/OpenID подключается здесь.
import { fail, json, str } from './http';
import type { RouteDef } from './app';
import { meOf } from './profile';

export const PROVIDERS = ['gos', 'max', 'sber', 'tid', 'vtb', 'alfa'] as const;
// Только Госуслуги передают город из адреса — им мы предлагаем город в анкете и не храним его.
const GIVES_CITY = new Set(['gos']);
const DEMO_HOME = 'Воронеж';
export const NAME = /^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё' -]{0,59}$/;

type Answer = { name?: string; gender?: 'f' | 'm'; birth?: Date; city?: string };

// What a service would answer, for development: ok, young (17), male, nodata, error.
export function stubAnswer(kase: unknown, name: unknown, now: Date, provider: string): Answer | null {
  if (kase === 'error') return null;
  const n = str(name) || 'Ирина';
  if (kase === 'nodata') return { name: n };
  const birth = new Date(now); birth.setFullYear(birth.getFullYear() - (kase === 'young' ? 17 : 29));
  return { name: n, gender: kase === 'male' ? 'm' : 'f', birth, ...(GIVES_CITY.has(provider) ? { city: DEMO_HOME } : {}) };
}

// Женщина 18 лет и старше. Пол и дата рождения живут только внутри этой проверки.
export function checkPerson(p: Answer, now: Date): 'ok' | 'age' | 'gender' | 'nodata' {
  if (!p.gender || !p.birth) return 'nodata';
  let age = now.getFullYear() - p.birth.getFullYear();
  if (now.getMonth() < p.birth.getMonth() || (now.getMonth() === p.birth.getMonth() && now.getDate() < p.birth.getDate())) age--;
  return age < 18 ? 'age' : p.gender !== 'f' ? 'gender' : 'ok';
}

export const verifyRoutes: RouteDef[] = [
  ['POST', '/api/verify/:provider', 'user', async ctx => {
    const provider = ctx.params.provider;
    if (!(PROVIDERS as readonly string[]).includes(provider)) fail(404, 'not_found');
    if (!ctx.cfg.dev) fail(503, 'verify_unavailable');
    const me = ctx.user!, b = await ctx.body(), now = ctx.cfg.now();
    if (!me.consent_at) fail(403, 'consent_required');
    if (b.name !== undefined && !NAME.test(str(b.name))) fail(400, 'bad_name');
    const answer = stubAnswer(b.case, b.name, now, provider);
    if (!answer) fail(502, 'provider_error');
    const verdict = checkPerson(answer!, now);
    if (verdict === 'nodata') fail(422, 'nodata');
    if (verdict !== 'ok') {
      // First verification refused: nothing about her is kept, not even the number. Verifying again: the account stays.
      if (!me.verified_at) await ctx.sql`delete from users where id = ${me.id}`;
      fail(403, 'refused', { reason: verdict });
    }
    const name = str(answer!.name);
    if (!NAME.test(name)) fail(400, 'bad_name');
    const keep = me.name && b.again !== true;
    const [user] = await ctx.sql`update users set verified_by = ${provider}, verified_at = ${now}, name = ${keep ? me.name : name}
      where id = ${me.id} returning *`;
    return json({ me: await meOf(ctx, user), ...(answer!.city ? { cityHint: answer!.city } : {}) });
  }]
];
