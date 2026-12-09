-- Города и районы. Мама выбирает район из этого списка; внешние сервисы в работе не вызываются.
create table cities (
  id     text primary key,            -- стабильный: «voronezh»
  name   text not null,
  region text not null,
  lat    numeric(7, 4),
  lon    numeric(7, 4),
  unique (name, region)
);

create table districts (
  id      text primary key,           -- «voronezh/sovetskiy»
  city_id text not null references cities (id) on delete cascade,
  name    text not null,
  -- official — районы и округа города; local — микрорайоны, ЖК и парки из OpenStreetMap
  kind    text not null check (kind in ('official', 'local')),
  unique (city_id, name)              -- его индекс начинается с city_id и служит для выборки районов города
);
