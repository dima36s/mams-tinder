// Заполняет города и районы из js/places.js. Повторный запуск обновляет названия и ничего не дублирует.
// Районы, которых больше нет в списке, не удаляются: на них могут ссылаться профили. Убирать — отдельной миграцией.
import type { SQL } from 'bun';
import { loadPlaces, type Places } from './places';

export { loadPlaces };

export async function seedPlaces(sql: SQL, places?: Places): Promise<{ cities: number; districts: number }> {
  const { cities } = places ?? await loadPlaces();
  const cityRows = cities.map(({ id, name, region, lat, lon }) => ({ id, name, region, lat, lon }));
  const districtRows = cities.flatMap(c => c.districts.map(({ id, name, kind }) => ({ id, city_id: c.id, name, kind })));
  await sql.begin(async tx => {
    await tx`insert into cities ${tx(cityRows)}
      on conflict (id) do update set name = excluded.name, region = excluded.region, lat = excluded.lat, lon = excluded.lon`;
    if (districtRows.length) {
      await tx`insert into districts ${tx(districtRows)}
        on conflict (id) do update set city_id = excluded.city_id, name = excluded.name, kind = excluded.kind`;
    }
  });
  return { cities: cityRows.length, districts: districtRows.length };
}
