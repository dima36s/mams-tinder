// Which Overpass servers the exports ask, and how. The list is fixed in code: arguments never change it.
//
// Not overpass-api.de: since October 2025 it refuses Azure and AWS addresses, and GitHub runners are on Azure
// (the first export run on 20.12.2026 got ECONNREFUSED); its rules also keep apps and commercial use off it.
// Both servers below are public instances listed on wiki.openstreetmap.org/wiki/Overpass_API without request limits:
// VK Maps (Russia) first, Private.coffee if VK does not answer. Private.coffee asks large users to write to them first.
export const OVERPASS_URLS = [
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
] as const;

const UA = 'MommyFlow places export (github.com/dima36s/mams-tinder)';

// The server that answered last is asked first next time, so one dead server costs one failed request, not one per query.
let preferred = 0;
export const resetOverpassServer = () => { preferred = 0; };

type Ask = { fetch?: typeof fetch; timeoutMs?: number; maxBytes?: number; retries?: number; wait?: (ms: number) => Promise<unknown> };

// Sends the query to one server after another until one gives an answer that `parse` accepts.
// Each request has a time and size limit; a busy server (429, 503, 504) is retried after a pause before moving on.
export async function askOverpass<T>(query: string, parse: (text: string) => T,
  { fetch: get = fetch, timeoutMs = 360_000, maxBytes = 400 * 1024 * 1024, retries = 3, wait = (ms: number) => Bun.sleep(ms) }: Ask = {}): Promise<T> {
  const order = OVERPASS_URLS.map((_, i) => (preferred + i) % OVERPASS_URLS.length);
  const failed: string[] = [];
  for (const i of order) {
    const url = OVERPASS_URLS[i];
    try {
      const text = await askOne(url, query, get, timeoutMs, maxBytes, retries, wait);
      const data = parse(text);
      preferred = i;
      return data;
    } catch (e) {
      if (e instanceof TooBig) throw e; // a huge answer would be huge on any server
      failed.push(`${new URL(url).host}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new Error(`Ни один сервер Overpass не ответил — ${failed.join('; ')}`);
}

class TooBig extends Error { constructor() { super('Ответ Overpass слишком большой'); } }

async function askOne(url: string, query: string, get: typeof fetch, timeoutMs: number, maxBytes: number, retries: number, wait: (ms: number) => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    const res = await get(url, {
      method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      headers: { 'User-Agent': UA }
    });
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < retries) { await wait(20_000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`ответил ${res.status}${await reason(res)}`);
    if (Number(res.headers.get('content-length') ?? 0) > maxBytes) throw new TooBig();
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new TooBig(); }
      chunks.push(value);
    }
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
}

// Overpass explains a refused query in a short HTML page: its text, without tags, up to 200 characters, goes into the log.
async function reason(res: Response) {
  const text = (await res.text().catch(() => '')).slice(0, 4000).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/ ([:;,.])/g, '$1').trim();
  return text ? `: ${text.slice(0, 200)}` : '';
}
