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

import { cityArg, fetchOverpass, parseOverpass } from '../scripts/osm-districts';

test('a city name is letters, spaces and hyphens only, up to 60 characters', () => {
  expect(cityArg(' Воронеж ')).toBe('Воронеж');
  expect(cityArg('Ростов-на-Дону')).toBe('Ростов-на-Дону');
  expect(cityArg('Нижний Новгород')).toBe('Нижний Новгород');
  for (const bad of ['', 'Воронеж"];out;', 'Воронеж\\', 'a'.repeat(61), 'Воро\nнеж', 'https://evil.example']) {
    expect(() => cityArg(bad)).toThrow();
  }
});

test('names that are too long or carry control characters are dropped', () => {
  const data = { elements: [
    { type: 'node', tags: { place: 'suburb', name: 'А'.repeat(81) } },
    { type: 'node', tags: { place: 'suburb', name: 'Сосновка\u0000' } },
    { type: 'node', tags: { place: 'suburb', name: 'Сос\u2028новка' } },
    { type: 'node', tags: { place: 'suburb', name: 'Шилово' } }
  ] };
  expect(placeNames(data)).toEqual(['Шилово']);
});

test('an answer that is not an Overpass list is refused', () => {
  expect(() => parseOverpass('{"elements": "no"}')).toThrow();
  expect(() => parseOverpass('<html>')).toThrow();
  expect(parseOverpass('{"elements": []}')).toEqual({ elements: [] });
});

test('a big answer is refused before it is read whole', async () => {
  const fake = async () => new Response('x'.repeat(2048), { headers: { 'content-length': '2048' } });
  await expect(fetchOverpass('Воронеж', { fetch: fake as typeof fetch, maxBytes: 1024 })).rejects.toThrow(/большой/);
  const noLength = async () => new Response('x'.repeat(2048));
  await expect(fetchOverpass('Воронеж', { fetch: noLength as typeof fetch, maxBytes: 1024 })).rejects.toThrow(/большой/);
});

test('a slow answer is cut by the timeout', async () => {
  const hang = (_: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  const started = Date.now();
  await expect(fetchOverpass('Воронеж', { fetch: hang as typeof fetch, timeoutMs: 50 })).rejects.toThrow();
  expect(Date.now() - started).toBeLessThan(2000);
});

test('the request goes only to the fixed Overpass servers', async () => {
  const urls: string[] = [];
  const spy = async (u: string | URL | Request) => { urls.push(String(u)); return urls.length === 1 ? new Response('down', { status: 502 }) : new Response('{"elements": []}'); };
  await fetchOverpass('Воронеж', { fetch: spy as typeof fetch });
  expect(urls).toEqual(['https://maps.vk.com/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']);
});
