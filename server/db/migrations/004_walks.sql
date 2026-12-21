-- Прогулки и свои места района.

-- Прогулка: место района, адрес (улица и дом — только из файла района) или точка (по подписке).
-- Улицу видят все мамы города; номер дома и точку — только организатор и записавшиеся.
create table walks (
  id         uuid primary key default gen_random_uuid(),
  host       uuid not null references users (id) on delete cascade,
  scheme     text,                                        -- схема района организатора: в её координатах точка и дом
  starts_at  timestamptz not null,
  title      text not null check (char_length(title) between 1 and 60),
  zone       text check (zone ~ '^[a-z0-9_-]{1,40}$'),
  place_name text check (char_length(place_name) between 1 and 80),  -- название места на момент создания: его видят и мамы других районов
  pin_x      double precision check (pin_x between 0 and 360),
  pin_y      double precision check (pin_y between 0 and 290),
  street     text check (char_length(street) between 1 and 80),
  house      text check (char_length(house) between 1 and 20),
  detail     text not null default '' check (char_length(detail) <= 60),
  age        text not null,
  indoor     boolean not null default false,
  created_at timestamptz not null,
  check ((zone is not null)::int + (pin_x is not null)::int + (street is not null)::int = 1),
  check ((pin_x is null) = (pin_y is null)),
  check ((street is null) = (house is null)),
  check ((zone is null) = (place_name is null))
);
create index walks_host on walks (host);
create index walks_starts on walks (starts_at);

create table walk_going (
  walk      uuid not null references walks (id) on delete cascade,
  mom       uuid not null references users (id) on delete cascade,
  joined_at timestamptz not null,
  primary key (walk, mom)
);
create index walk_going_mom on walk_going (mom);

-- Своё место района: видно всем мамам той же схемы, до трёх у мамы, одно название — одно место.
create table own_places (
  id         uuid primary key default gen_random_uuid(),
  scheme     text not null,
  name       text not null check (char_length(name) between 1 and 40),
  name_key   text not null,
  x          double precision not null check (x between 0 and 360),
  y          double precision not null check (y between 0 and 290),
  by_user    uuid not null references users (id) on delete cascade,
  created_at timestamptz not null,
  unique (scheme, name_key)
);
create index own_places_by on own_places (by_user);

-- Жалоба на место скрывает его у пожаловавшейся; модератор видит жалобу в reports.
create table place_reports (
  place    uuid not null references own_places (id) on delete cascade,
  reporter uuid not null references users (id) on delete cascade,
  primary key (place, reporter)
);
