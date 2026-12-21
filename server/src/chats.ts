// Запросы на знакомство и чаты. Личный чат открывает принятый запрос; чат прогулки — у организатора и записавшихся.
// Читать и писать могут только участницы; блокировка закрывает чат и прячет сообщения друг друга в чате прогулки.
// Сообщение, похожее на адрес, доставляется и уходит модератору. Новым аккаунтам — меньше сообщений в час.
import type { SQL } from 'bun';
import { fail, json, str, UUID } from './http';
import { R } from './rules';
import type { Ctx, RouteDef, User } from './app';
import { canSee } from './scope';

const H = 3_600_000, DAY = 24 * H;
const REQUEST_LEN = 300, MESSAGE_LEN = 1000, REQUESTS_PER_DAY = 20, NEW_PER_HOUR = 20, PER_HOUR = 120;
const HELLO = 'Привет! Давайте познакомимся.';
const WALK_CHAT_HOURS = 24; // a walk chat stays open a day after the walk starts

const blockedBetween = (sql: SQL, x: unknown, y: unknown) =>
  sql`exists (select 1 from blocks bl where (bl.blocker = ${x} and bl.blocked = ${y}) or (bl.blocker = ${y} and bl.blocked = ${x}))`;

function tellMoms(ctx: Ctx, ids: string[], topic: string) {
  if (ctx.live && ids.length) ctx.live.send(ids, topic);
}

const requestOut = (r: Record<string, any>, side: 'in' | 'out') => ({
  id: r.id, [side === 'in' ? 'from' : 'to']: side === 'in' ? r.from_user : r.to_user,
  text: r.text, at: new Date(r.created_at).toISOString(), join: r.join_walk
});

// A pair chat for two moms, with the first messages; both have read them.
async function openPair(tx: SQL, x: string, y: string, first: { author: string; text: string; at: Date }[], now: Date) {
  const [a, b] = x < y ? [x, y] : [y, x];
  const [chat] = await tx`insert into chats (kind, a, b, created_at) values ('pair', ${a}, ${b}, ${now})
    on conflict (a, b) do update set a = excluded.a returning id`;
  let seq = 0;
  for (const m of first) [{ seq }] = await tx`insert into messages (chat, author, text, flagged, created_at) values (${chat.id}, ${m.author}, ${m.text}, ${R.ADDRESS.test(m.text)}, ${m.at}) returning seq`;
  for (const mom of [a, b]) await tx`insert into chat_reads (chat, mom, last_seq) values (${chat.id}, ${mom}, ${seq})
    on conflict (chat, mom) do update set last_seq = greatest(chat_reads.last_seq, excluded.last_seq)`;
  return chat.id as string;
}

// The chats she belongs to and may see now.
function myChats(ctx: Ctx, me: User, only?: string) {
  const sql = ctx.sql, since = new Date(ctx.cfg.now().getTime() - WALK_CHAT_HOURS * H);
  return sql`
    select c.id, c.kind, c.walk, w.title, case when c.a = ${me.id} then c.b else c.a end as other,
           l.id as last_id, l.author as last_from, l.text as last_text, l.created_at as last_at,
           (select count(*)::int from messages m
             where m.chat = c.id and m.author <> ${me.id} and m.seq > coalesce(r.last_seq, 0)
               and not ${blockedBetween(sql, me.id, sql`m.author`)}) as unread
    from chats c
    left join walks w on w.id = c.walk
    left join chat_reads r on r.chat = c.id and r.mom = ${me.id}
    left join lateral (select m.* from messages m where m.chat = c.id and not ${blockedBetween(sql, me.id, sql`m.author`)}
                       order by m.seq desc limit 1) l on true
    where (${only ?? null}::uuid is null or c.id = ${only ?? null}::uuid)
      and ((c.kind = 'pair' and (c.a = ${me.id} or c.b = ${me.id}) and not ${blockedBetween(sql, sql`c.a`, sql`c.b`)})
        or (c.kind = 'walk' and w.starts_at > ${since} and exists (select 1 from walk_going g where g.walk = c.walk and g.mom = ${me.id})))
    order by coalesce(l.seq, 0) desc, c.created_at desc
    limit 200`;
}

async function chatFor(ctx: Ctx, me: User, id: string) {
  if (!UUID.test(id)) fail(404, 'not_found');
  const [c] = await myChats(ctx, me, id);
  if (!c) fail(404, 'not_found');
  return c;
}

// Who hears about a new message: the other mom, or everyone at the walk.
async function membersOf(sql: SQL, c: Record<string, any>, me: User): Promise<string[]> {
  if (c.kind === 'pair') return [c.other];
  const rows = await sql`select mom from walk_going where walk = ${c.walk}`;
  return rows.map((r: { mom: string }) => r.mom).filter((m: string) => m !== me.id);
}

// The author's name comes along: in a walk's chat she may be a mom not in your list.
const messageOut = (m: Record<string, any>) => ({ id: m.id, from: m.author, name: m.name, text: m.text, at: new Date(m.created_at).toISOString() });

export const chatRoutes: RouteDef[] = [
  ['GET', '/api/requests', 'member', async ctx => {
    const me = ctx.user!, sql = ctx.sql;
    const rows = await sql`select * from requests r
      where (r.to_user = ${me.id} and r.status = 'sent' or r.from_user = ${me.id})
        and not ${blockedBetween(sql, sql`r.from_user`, sql`r.to_user`)}
      order by r.created_at desc limit 200`;
    return json({
      in: rows.filter((r: any) => r.to_user === me.id).map((r: any) => requestOut(r, 'in')),
      out: rows.filter((r: any) => r.from_user === me.id).map((r: any) => requestOut(r, 'out'))
    });
  }],

  ['POST', '/api/requests', 'member', async ctx => {
    const me = ctx.user!, b = await ctx.body(), now = ctx.cfg.now(), to = str(b.to);
    if (!UUID.test(to) || !(await canSee(ctx.sql, me, to, now))) fail(404, 'not_found');
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (text.length > REQUEST_LEN) fail(400, 'text_long');
    const [a, z] = me.id < to ? [me.id, to] : [to, me.id];
    if ((await ctx.sql`select 1 from chats where a = ${a} and b = ${z}`).length) fail(409, 'contact');
    if ((await ctx.sql`select 1 from requests where from_user = ${me.id} and to_user = ${to}`).length) fail(409, 'request_exists');
    // She asked first (even if declined then): asking her back is a yes, the chat opens with both texts.
    const [hers] = await ctx.sql`select * from requests where from_user = ${to} and to_user = ${me.id}`;
    if (hers) {
      const chat = await ctx.sql.begin(async tx => {
        await tx`delete from requests where id = ${hers.id}`;
        return openPair(tx, me.id, to, [{ author: to, text: hers.text || HELLO, at: new Date(hers.created_at) }, { author: me.id, text: text || HELLO, at: now }], now);
      });
      tellMoms(ctx, [to], 'requests');
      return json({ chat: { id: chat, kind: 'pair', with: to } });
    }
    if (!ctx.limits.take(`req:${me.id}`, REQUESTS_PER_DAY, DAY)) fail(429, 'too_often');
    const [r] = await ctx.sql`insert into requests (from_user, to_user, text, join_walk, created_at)
      values (${me.id}, ${to}, ${text}, ${b.join === true}, ${now}) returning *`;
    tellMoms(ctx, [to], 'requests');
    return json({ request: requestOut(r, 'out') });
  }],

  ['POST', '/api/requests/:id/accept', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id, now = ctx.cfg.now();
    if (!UUID.test(id)) fail(404, 'not_found');
    const [r] = await ctx.sql`select * from requests r where r.id = ${id} and r.to_user = ${me.id} and r.status = 'sent'
      and not ${blockedBetween(ctx.sql, ctx.sql`r.from_user`, ctx.sql`r.to_user`)}`;
    if (!r) fail(404, 'not_found');
    const chat = await ctx.sql.begin(async tx => {
      await tx`delete from requests where id = ${id}`;
      return openPair(tx, r.from_user, me.id, [{ author: r.from_user, text: r.text || HELLO, at: new Date(r.created_at) }], now);
    });
    tellMoms(ctx, [r.from_user], 'requests');
    return json({ chat: { id: chat, kind: 'pair', with: r.from_user } });
  }],

  // Declined quietly: she still sees her request as sent.
  ['POST', '/api/requests/:id/decline', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const done = await ctx.sql`update requests set status = 'declined' where id = ${id} and to_user = ${me.id} and status = 'sent' returning id`;
    if (!done.length) fail(404, 'not_found');
    return json({ ok: true });
  }],

  ['DELETE', '/api/requests/:id', 'member', async ctx => {
    const me = ctx.user!, id = ctx.params.id;
    if (!UUID.test(id)) fail(404, 'not_found');
    const [gone] = await ctx.sql`delete from requests where id = ${id} and from_user = ${me.id} returning to_user`;
    if (!gone) fail(404, 'not_found');
    tellMoms(ctx, [gone.to_user], 'requests');
    return json({ ok: true });
  }],

  ['GET', '/api/chats', 'member', async ctx => {
    const rows = await myChats(ctx, ctx.user!);
    return json({ chats: rows.map((c: any) => ({
      id: c.id, kind: c.kind, ...(c.kind === 'pair' ? { with: c.other } : { walk: c.walk, title: c.title }),
      last: c.last_id ? { id: c.last_id, from: c.last_from, text: c.last_text, at: new Date(c.last_at).toISOString() } : null,
      unread: c.unread
    })) });
  }],

  ['GET', '/api/chats/:id/messages', 'member', async ctx => {
    const me = ctx.user!, c = await chatFor(ctx, me, ctx.params.id), sql = ctx.sql;
    const rows = await sql`select m.*, u.name from messages m join users u on u.id = m.author where m.chat = ${c.id} and not ${blockedBetween(sql, me.id, sql`m.author`)}
      order by m.seq desc limit 200`;
    return json({ messages: rows.reverse().map(messageOut) });
  }],

  ['POST', '/api/chats/:id/messages', 'member', async ctx => {
    const me = ctx.user!, c = await chatFor(ctx, me, ctx.params.id), b = await ctx.body(), now = ctx.cfg.now();
    if (typeof b.text !== 'string' || !b.text.trim()) fail(400, 'empty');
    const text = b.text.trim();
    if (text.length > MESSAGE_LEN) fail(400, 'text_long');
    const fresh = now.getTime() - new Date(me.created_at).getTime() < DAY;
    if (!ctx.limits.take(`msg:${me.id}`, fresh ? NEW_PER_HOUR : PER_HOUR, H)) fail(429, 'too_often');
    const flagged = R.ADDRESS.test(text);
    const m = await ctx.sql.begin(async tx => {
      const [row] = await tx`insert into messages (chat, author, text, flagged, created_at) values (${c.id}, ${me.id}, ${text}, ${flagged}, ${now}) returning *`;
      await tx`insert into chat_reads (chat, mom, last_seq) values (${c.id}, ${me.id}, ${row.seq})
        on conflict (chat, mom) do update set last_seq = excluded.last_seq`;
      // Delivered, and the moderator looks: a server flag has no reporter.
      if (flagged) await tx`insert into reports (reporter, kind, target, reason, created_at) values (null, 'message', ${row.id}, 'Похоже на адрес', ${now})`;
      return row;
    });
    tellMoms(ctx, await membersOf(ctx.sql, c, me), `chat:${c.id}`);
    return json({ message: { ...messageOut({ ...m, name: me.name }), flagged } });
  }],

  ['POST', '/api/chats/:id/read', 'member', async ctx => {
    const me = ctx.user!, c = await chatFor(ctx, me, ctx.params.id);
    await ctx.sql`insert into chat_reads (chat, mom, last_seq)
      values (${c.id}, ${me.id}, coalesce((select max(seq) from messages where chat = ${c.id}), 0))
      on conflict (chat, mom) do update set last_seq = greatest(chat_reads.last_seq, excluded.last_seq)`;
    return json({ ok: true });
  }]
];
