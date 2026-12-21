-- Аккаунты мам, сессии и коды входа. Храним минимум: номер, способ и дату подтверждения, имя, анкету.
-- Пол и дату рождения мамы не храним: они нужны один раз — сверить «женщина, 18 лет и старше».

create table users (
  id              uuid primary key default gen_random_uuid(),
  phone           text unique check (phone ~ '^9[0-9]{9}$'),  -- 10 цифр после +7; нет — вход через Госуслуги
  gos_sub         text unique,                                  -- учётная запись Госуслуг, если входит через них
  created_at      timestamptz not null default now(),
  consent_version text,
  consent_at      timestamptz,
  verified_by     text check (verified_by in ('gos', 'max', 'sber', 'tid', 'vtb', 'alfa')),
  verified_at     timestamptz,
  name            text check (char_length(name) between 1 and 60),
  -- Город из списка или свой (не из списка); район из списка города или «весь город».
  city_id         text references cities (id),
  custom_city     text check (char_length(custom_city) between 1 and 60),
  district_id     text references districts (id),
  whole_city      boolean not null default false,
  children        jsonb not null default '[]',                  -- [{m, y, sex?}]: месяц и год рождения
  interests       text[] not null default '{}',
  times           text[] not null default '{}',
  about           text not null default '' check (char_length(about) <= 300),
  zone            text check (zone ~ '^[a-z0-9_-]{1,40}$'),      -- обычное место прогулок: id места района
  visibility      text not null default 'plan' check (visibility in ('plan', 'hidden')),
  settings        jsonb not null default '{"invites": true, "walkers": false}',
  onboarded       boolean not null default false,
  sub_until       timestamptz,                                  -- подписка: пока только в режиме разработки
  check (phone is not null or gos_sub is not null),
  check (city_id is null or custom_city is null),
  check (district_id is null or not whole_city)
);
-- Мамы одного города и района ищутся часто: «Рядом», «Гуляют сейчас», прогулки.
create index users_city on users (city_id, district_id) where onboarded;
create index users_custom_city on users (lower(custom_city)) where onboarded and custom_city is not null;
create index users_unverified on users (created_at) where verified_at is null;

-- Сессия: в базе только SHA-256 токена. Токен живёт 90 дней с последнего запроса.
create table sessions (
  token_hash bytea primary key,
  user_id    uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at    timestamptz not null default now()
);
create index sessions_user on sessions (user_id);

-- Коды из SMS: хеш кода (HMAC с секретом сервера), 5 минут, 5 попыток. Через сутки удаляются.
create table login_codes (
  id         bigint generated always as identity primary key,
  phone      text not null,
  purpose    text not null check (purpose in ('login', 'change')),
  user_id    uuid references users (id) on delete cascade,      -- для смены номера: чей номер меняем
  code_hash  bytea not null,
  created_at timestamptz not null,
  attempts   int not null default 0,
  used       boolean not null default false
);
create index login_codes_phone on login_codes (phone, created_at desc);
