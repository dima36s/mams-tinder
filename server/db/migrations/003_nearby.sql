-- «Гуляю сейчас», блокировки и жалобы.

-- Текущая прогулка: место района или точка на схеме района, до какого времени. Точку видит только сама мама,
-- другие — область около 200 м. Строка живёт до конца прогулки; закончившиеся не показываются и перезаписываются.
create table walking (
  user_id    uuid primary key references users (id) on delete cascade,
  zone       text check (zone ~ '^[a-z0-9_-]{1,40}$'),
  pin_x      double precision check (pin_x between 0 and 360),
  pin_y      double precision check (pin_y between 0 and 290),
  detail     text not null default '' check (char_length(detail) <= 60),
  note       text not null default '' check (char_length(note) <= 80),
  started_at timestamptz not null,
  until      timestamptz not null,
  check (zone is null or pin_x is null),
  check ((pin_x is null) = (pin_y is null))
);

-- Блокировка действует в обе стороны: ни списков, ни прогулок, ни сообщений.
create table blocks (
  blocker    uuid not null references users (id) on delete cascade,
  blocked    uuid not null references users (id) on delete cascade,
  created_at timestamptz not null,
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index blocks_blocked on blocks (blocked);

-- Жалобы для модератора: на маму, место, интерес или сообщение. Срок хранения — вопрос к юристу.
create table reports (
  id         bigint generated always as identity primary key,
  reporter   uuid references users (id) on delete cascade,   -- null — пометка сервера (адрес в сообщении)
  kind       text not null check (kind in ('mom', 'place', 'interest', 'message')),
  target     text not null check (char_length(target) <= 100),
  reason     text not null check (char_length(reason) <= 100),
  text       text not null default '' check (char_length(text) <= 500),
  created_at timestamptz not null,
  status     text not null default 'new' check (status in ('new', 'done'))
);
create index reports_new on reports (created_at) where status = 'new';
