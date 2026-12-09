// Общий список городов и районов живёт в js/places.js: его читают и прототип, и сервер.
import { join } from 'node:path';

export type District = { id: string; name: string; kind: 'official' | 'local' };
export type City = { id: string; name: string; region: string; lat: number; lon: number; districts: District[] };
export type Places = { cities: City[] };

export const PLACES_FILE = join(import.meta.dir, '..', '..', 'js', 'places.js');

export async function loadPlaces(): Promise<Places> {
  await import(PLACES_FILE);
  return (globalThis as unknown as { MR_PLACES: Places }).MR_PLACES;
}
