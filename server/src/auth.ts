// Вход по номеру и коду из SMS, вход через Госуслуги, сессии, выход. Ничего не говорим о том, есть ли аккаунт у номера.
import type { SQL } from 'bun';
import { timingSafeEqual } from 'node:crypto';
import { cookieOf, fail, json, str } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { checkPerson, stubAnswer, NAME } from './verify';
import { meOf } from './profile';

const MIN = 60_000, DAY = 86_400_000;
const CODE_TTL = 5 * MIN, CODE_GAP = MIN, CODES_PER_HOUR = 5, ATTEMPTS = 5, IP_CODES_PER_HOUR = 30;
const SESSION_TTL = 90 * DAY;
export const COOKIE = 'mf_session';

const sha256 = (s: string) => new Bun.CryptoHasher('sha256').update(s).digest() as unknown as Buffer;
const hmac = (secret: string, s: string) => new Bun.CryptoHasher('sha256', secret).update(s).digest() as unknown as Buffer;
const randomToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10_000).padStart(4, '0');

// ---------- Коды из SMS ----------
// The same code table serves signing in and changing the number (purpose).
export async function sendCode(ctx: Ctx, raw: unknown, purpose: 'login' | 'change', userId: string | null = null) {
  if (!R.validPhone(raw)) fail(400, 'bad_phone');
  const phone = R.normPhone(raw);
  if (!ctx.cfg.sms.available) fail(503, 'sms_unavailable');
  const now = ctx.cfg.now().getTime();
  if (!ctx.limits.take(`code-ip:${ctx.ip}`, IP_CODES_PER_HOUR, 60 * MIN)) fail(429, 'too_often', { retryAfter: 3600 });
  const recent = await ctx.sql`select created_at from login_codes where phone = ${phone} and created_at > ${new Date(now - 60 * MIN)} order by created_at desc`;
  if (recent.length) {
    const last = new Date(recent[0].created_at).getTime();
    if (now - last < CODE_GAP) fail(429, 'too_often', { retryAfter: Math.ceil((CODE_GAP - (now - last)) / 1000) });
    if (recent.length >= CODES_PER_HOUR) {
      const first = new Date(recent[recent.length - 1].created_at).getTime();
      fail(429, 'too_often', { retryAfter: Math.ceil((first + 60 * MIN - now) / 1000) });
    }
  }
  const code = randomCode();
  await ctx.sql`insert into login_codes (phone, purpose, user_id, code_hash, created_at)
    values (${phone}, ${purpose}, ${userId}, ${hmac(ctx.cfg.secret, code)}, ${new Date(now)})`;
  await ctx.cfg.sms.send(phone, `Код MommyFlow: ${code}. Никому его не сообщайте.`);
  return { sent: true, ...(ctx.cfg.dev ? { dev: code } : {}) };
}

// The newest unused code for this number (or this account's number change), fresh and with tries left.
export async function takeCode(ctx: Ctx, by: { phone: string; purpose: 'login' } | { userId: string; purpose: 'change' }, raw: unknown): Promise<string> {
  const now = ctx.cfg.now().getTime(), from = new Date(now - CODE_TTL);
  const rows = 'phone' in by
    ? await ctx.sql`select id, phone, code_hash, attempts from login_codes where phone = ${by.phone} and purpose = 'login' and not used and created_at > ${from} order by created_at desc limit 1`
    : await ctx.sql`select id, phone, code_hash, attempts from login_codes where user_id = ${by.userId} and purpose = 'change' and not used and created_at > ${from} order by created_at desc limit 1`;
  const row = rows[0];
  if (!row || row.attempts >= ATTEMPTS) fail(400, 'code_expired');
  const code = str(raw);
  const ok = /^\d{4}$/.test(code) && timingSafeEqual(hmac(ctx.cfg.secret, code), Buffer.from(row.code_hash));
  if (!ok) {
    const [{ attempts }] = await ctx.sql`update login_codes set attempts = attempts + 1 where id = ${row.id} returning attempts`;
    fail(400, attempts >= ATTEMPTS ? 'code_expired' : 'code_wrong');
  }
  const used = await ctx.sql`update login_codes set used = true where id = ${row.id} and not used returning id`;
  if (!used.length) fail(400, 'code_expired');
  return row.phone as string;
}

// ---------- Сессии ----------
// Web: an HttpOnly cookie the page cannot read. The mobile app (x-mf-client: app) gets the token and sends it as Bearer.
export const isApp = (req: Request) => req.headers.get('x-mf-client') === 'app';
const tokenOf = (req: Request) => {
  const auth = req.headers.get('authorization') ?? '';
  if (isApp(req) && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return cookieOf(req, COOKIE);
};
const cookie = (ctx: Ctx, token: string, maxAge: number) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${ctx.url.protocol === 'https:' || ctx.cfg.secureCookie ? '; Secure' : ''}`;

export async function currentUser(ctx: Ctx): Promise<User | null> {
  const token = tokenOf(ctx.req);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = sha256(token), now = ctx.cfg.now();
  const rows = await ctx.sql`select u.*, s.seen_at as session_seen from sessions s join users u on u.id = s.user_id where s.token_hash = ${hash}`;
  if (!rows.length) return null;
  const seen = new Date(rows[0].session_seen).getTime();
  if (now.getTime() - seen > SESSION_TTL) { await ctx.sql`delete from sessions where token_hash = ${hash}`; return null; }
  if (now.getTime() - seen > MIN) await ctx.sql`update sessions set seen_at = ${now} where token_hash = ${hash}`;
  ctx.tokenHash = hash;
  const { session_seen, ...user } = rows[0];
  return user as User;
}

async function signedIn(ctx: Ctx, user: User, extra: Record<string, unknown> = {}) {
  const token = randomToken(), now = ctx.cfg.now();
  await ctx.sql`insert into sessions (token_hash, user_id, created_at, seen_at) values (${sha256(token)}, ${user.id}, ${now}, ${now})`;
  const body = { me: await meOf(ctx, user), ...extra, ...(isApp(ctx.req) ? { token } : {}) };
  return json(body, 200, isApp(ctx.req) ? {} : { 'set-cookie': cookie(ctx, token, SESSION_TTL / 1000) });
}
export const signedOut = (ctx: Ctx, body: unknown = { ok: true }) => json(body, 200, isApp(ctx.req) ? {} : { 'set-cookie': cookie(ctx, '', 0) });

// Unverified accounts are kept 30 days (a number without verification is needed for nothing); codes — a day.
export async function cleanup(sql: SQL, now: Date) {
  await sql`delete from users where verified_at is null and created_at < ${new Date(now.getTime() - 30 * DAY)}`;
  await sql`delete from login_codes where created_at < ${new Date(now.getTime() - DAY)}`;
  // A walk and its chat are kept a week after the walk, then deleted.
  await sql`delete from walks where starts_at < ${new Date(now.getTime() - 7 * DAY)}`;
}

export const authRoutes: RouteDef[] = [
  ['POST', '/api/auth/code', 'none', async ctx => json(await sendCode(ctx, (await ctx.body()).phone, 'login'))],

  ['POST', '/api/auth/check', 'none', async ctx => {
    const b = await ctx.body();
    if (!R.validPhone(b.phone)) fail(400, 'bad_phone');
    const phone = await takeCode(ctx, { phone: R.normPhone(b.phone), purpose: 'login' }, b.code);
    const [user] = await ctx.sql`insert into users (phone, created_at) values (${phone}, ${ctx.cfg.now()})
      on conflict (phone) do update set phone = excluded.phone returning *`;
    return signedIn(ctx, user as User);
  }],

  // Вход через Госуслуги: заглушка той же формы, что будет у настоящего сервиса. Согласие — до входа, на экране прототипа.
  ['POST', '/api/auth/gos', 'none', async ctx => {
    if (!ctx.cfg.dev) fail(503, 'verify_unavailable');
    const b = await ctx.body(), version = str(b.consent);
    if (!version || version.length > 20) fail(400, 'consent_required');
    const sub = str(b.sub);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(sub)) fail(400, 'bad_sub');
    const now = ctx.cfg.now(), answer = stubAnswer(b.case, b.name, now, 'gos');
    if (!answer) fail(502, 'provider_error');
    const verdict = checkPerson(answer!, now);
    if (verdict === 'nodata') fail(422, 'nodata');
    if (verdict !== 'ok') fail(403, 'refused', { reason: verdict });
    const name = str(answer!.name);
    if (!NAME.test(name)) fail(400, 'bad_name');
    const [user] = await ctx.sql`insert into users (gos_sub, created_at, consent_version, consent_at, verified_by, verified_at, name)
      values (${sub}, ${now}, ${version}, ${now}, 'gos', ${now}, ${name})
      on conflict (gos_sub) do update set verified_at = excluded.verified_at, name = coalesce(users.name, excluded.name)
      returning *`;
    return signedIn(ctx, user as User, answer!.city ? { cityHint: answer!.city } : {});
  }],

  ['POST', '/api/auth/logout', 'user', async ctx => {
    await ctx.sql`delete from sessions where token_hash = ${ctx.tokenHash}`;
    return signedOut(ctx);
  }],

  ['POST', '/api/auth/logout-all', 'user', async ctx => {
    await ctx.sql`delete from sessions where user_id = ${ctx.user!.id}`;
    ctx.live?.drop(ctx.user!.id);
    return signedOut(ctx);
  }]
];
