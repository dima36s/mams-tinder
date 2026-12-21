-- Запросы на знакомство и чаты.

-- Запрос: от мамы к маме, одна пара — один запрос. Отклонённый остаётся у отправившей «отправленным»,
-- у получившей пропадает. Принятый удаляется: его текст становится первым сообщением чата.
create table requests (
  id         uuid primary key default gen_random_uuid(),
  from_user  uuid not null references users (id) on delete cascade,
  to_user    uuid not null references users (id) on delete cascade,
  text       text not null default '' check (char_length(text) <= 300),
  join_walk  boolean not null default false,       -- «Можно к вам присоединиться?» к гуляющей маме
  status     text not null default 'sent' check (status in ('sent', 'declined')),
  created_at timestamptz not null,
  unique (from_user, to_user),
  check (from_user <> to_user)
);
create index requests_to on requests (to_user);

-- Чат: личный (две мамы, a < b) или чат прогулки (участницы — организатор и записавшиеся, из walk_going).
create table chats (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('pair', 'walk')),
  a          uuid references users (id) on delete cascade,
  b          uuid references users (id) on delete cascade,
  walk       uuid unique references walks (id) on delete cascade,
  created_at timestamptz not null,
  unique (a, b),
  check ((kind = 'pair' and a is not null and b is not null and a < b and walk is null)
      or (kind = 'walk' and walk is not null and a is null and b is null))
);

-- Сообщения уходят вместе с автором (удаление аккаунта) и с чатом. seq — порядок и «прочитано до».
create table messages (
  seq        bigint generated always as identity primary key,
  id         uuid not null unique default gen_random_uuid(),
  chat       uuid not null references chats (id) on delete cascade,
  author     uuid not null references users (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 1000),
  flagged    boolean not null default false,  -- похоже на адрес: ушло модератору
  created_at timestamptz not null
);
create index messages_chat on messages (chat, seq);

create table chat_reads (
  chat     uuid not null references chats (id) on delete cascade,
  mom      uuid not null references users (id) on delete cascade,
  last_seq bigint not null,
  primary key (chat, mom)
);
