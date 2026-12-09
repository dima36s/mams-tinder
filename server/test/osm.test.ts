import { expect, test } from 'bun:test';
import { overpassQuery, placeNames } from '../scripts/osm-districts';
import fixture from './fixtures/overpass-voronezh.json';

test('keeps named suburbs, quarters and neighbourhoods, once each, sorted', () => {
  expect(placeNames(fixture)).toEqual(['Берёзовая Роща', 'Отрожка', 'Песчанка', 'Северный']);
});

test('drops names already in the official list', () => {
  expect(placeNames(fixture, ['Северный'])).toEqual(['Берёзовая Роща', 'Отрожка', 'Песчанка']);
});

test('the query asks for the city area and the three place kinds', () => {
  const q = overpassQuery('Воронеж');
  expect(q).toContain('"городской округ Воронеж"');
  expect(q).toContain('suburb|quarter|neighbourhood');
  expect(q).toContain('[out:json]');
});
