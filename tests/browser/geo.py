"""Real places of the district (OpenStreetMap file) and search by street or place in «Поблизости».
The district file is served from qa/fixtures (a test district); usage: python3 -I geo.py"""
import asyncio, json, os
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FX = open(os.path.join(HERE, 'fixtures', 'akad.json'), encoding='utf-8').read()
MADE_UP = ['Парк у пруда', 'Стадион школы', 'Сквер у ДК', 'Двор ЖК']
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {str(detail)[:300]}'))


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch()

        async def page(serve, width=375):
            """serve: file name → body (None = 404)."""
            ctx = await b.new_context(viewport={'width': width, 'height': 812})
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            async def handler(route):
                name = route.request.url.split('/data/places/')[-1].split('?')[0]
                body = serve.get(name)
                if body is None: await route.fulfill(status=404, body='Not found')
                else: await route.fulfill(status=200, content_type='application/json', body=body)
            await pg.route('**/data/places/*', handler)
            await pg.goto(URL + '#welcome'); await pg.evaluate('localStorage.clear()')
            await pg.goto(URL + '?a=0#home'); await pg.wait_for_timeout(500)
            return ctx, pg, errs

        async def go(pg, h):
            global n; n += 1
            await pg.goto(f'{URL}?q={n}#{h}'); await pg.wait_for_timeout(500)
        st = lambda pg: pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
        async def patch(pg, **o):
            await pg.evaluate(f"o => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); Object.assign(s, o); localStorage.setItem('{KEY}', JSON.stringify(s)); }}", o)
        rows = lambda pg: pg.evaluate("[...document.querySelectorAll('#moms-list a.row')].map(r => r.innerText)")
        sugg = lambda pg: pg.evaluate("[...document.querySelectorAll('#moms-suggest [data-act=\"near-pick\"]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())")

        ctx, pg, errs = await page({'ekaterinburg__akademicheskiy.json': FX})

        print('Real places instead of made-up ones')
        await go(pg, 'moms'); main = await pg.inner_text('main')
        check('the list names real places', 'зелёная роща' in main.lower() and not any(x in main for x in MADE_UP), main[:400])
        await patch(pg, momsView='scheme'); await go(pg, 'moms')
        hits = await pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => b.getAttribute('aria-label'))")
        lms = await pg.evaluate("[...document.querySelectorAll('#zone-map svg text.landmark')].map(t => t.textContent)")
        check('the scheme names real places', any('Парк Зелёная роща' in h for h in hits) and lms and not any(x in ' '.join(hits + lms) for x in MADE_UP), (hits, lms))
        check('the names to find the way are names people know, not ours («Сквер на улице …»)', not any(' на ' in l for l in lms), lms)
        check('the scheme is drawn from the map: parks, water, roads', await pg.locator('#zone-map svg path[data-l="green"]').count() == 1 and await pg.locator('#zone-map svg path[data-l="major"]').count() == 1, await pg.inner_html('#zone-map'))
        check('the map data is credited', '© участники OpenStreetMap' in await pg.inner_text('main'), (await pg.inner_text('main'))[-300:])
        # Owner, 21.12: too many dots. Buttons only where moms walk now; a few big places stay as names (scheme.py).
        check('the scheme keeps a readable number of places', len(hits) == 2 and 1 <= len(lms) <= 4, (hits, lms))
        check('the yard is still a point «Двор»', any(h.startswith('Двор:') for h in hits), hits)
        # A place nobody walks to now is found by the search, then it is on the scheme.
        await pg.fill('#moms-q', 'Сквер на улице Павла'); await pg.wait_for_timeout(250)
        await pg.click('#moms-suggest [data-act="near-pick"]'); await pg.wait_for_timeout(300)
        if await pg.locator('[data-act="mview"][data-v="scheme"]').count(): await pg.click('[data-act="mview"][data-v="scheme"]'); await pg.wait_for_timeout(300)
        await pg.click('#zone-map .zone-hit[data-id="w2"]'); await pg.wait_for_timeout(250)
        t = await pg.inner_text('.sheet')
        check('a place named by us says so', 'Сквер на улице Павла Шаманова' in t and 'ближайшей улице' in t, t[:300])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

        print('Walks and the place picker use real places')
        await go(pg, 'walks'); t = await pg.inner_text('main')
        check('walk cards name real places', 'Парк Зелёная роща' in t and not any(x in t for x in MADE_UP), t[:400])
        await go(pg, 'new'); await pg.click('[data-act="pick-place"][data-for="new"]'); await pg.wait_for_timeout(300)
        names = await pg.evaluate("[...document.querySelectorAll('#pl-list [data-act=\"pl-pick\"]')].filter(r => !r.hidden).map(r => r.querySelector('h3').textContent.trim())")
        check('the picker lists real places', 'Парк Зелёная роща' in names and 'ТЦ «Гринвич»' in names and not any(x in names for x in MADE_UP), names)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

        print('Search by street or place')
        await patch(pg, momsView='list'); await go(pg, 'moms')
        check('the search says it takes streets and places', 'улиц' in (await pg.get_attribute('#moms-q', 'placeholder')).lower(), await pg.get_attribute('#moms-q', 'placeholder'))
        await pg.fill('#moms-q', 'Шаман'); await pg.wait_for_timeout(200)
        s = await sugg(pg)
        check('typing a street suggests it', any('улица Павла Шаманова' in x for x in s), s)
        check('a street with no mom by that name explains what to do', 'подсказ' in (await pg.inner_text('#moms-results')).lower(), await pg.inner_text('#moms-results'))
        await pg.fill('#moms-q', 'зелён'); await pg.wait_for_timeout(200)
        check('typing a place suggests it (ё = е)', any('Парк Зелёная роща' in x for x in await sugg(pg)), await sugg(pg))
        await pg.fill('#moms-q', 'ул. Шаманова, д. 20'); await pg.wait_for_timeout(200)
        s = await sugg(pg); hint = await pg.inner_text('#moms-suggest')
        check('a house number is not needed: the street is still found', any('улица Павла Шаманова' in x for x in s) and 'номер дома' in hint.lower(), hint)
        check('«ул.» puts the street before the square on it', s and s[0].startswith('улица Павла Шаманова'), s)
        await pg.click('#moms-suggest [data-act="near-pick"] >> nth=0'); await pg.wait_for_timeout(300)
        check('picking a street empties the search', await pg.input_value('#moms-q') == '', await pg.input_value('#moms-q'))
        chip = await pg.inner_text('#moms-chips')
        check('a chip says what the list is near', 'Павла Шаманова' in chip, chip)
        r = await rows(pg)
        dist = []
        for x in r:
            for line in x.split('\n'):
                if line.startswith('≈ '):
                    v = line.split()[1].replace(',', '.'); dist.append(float(v) * (1000 if ' км' in line else 1))
        check('every mom shows how far her usual place is', len(dist) == len(r) and len(r) > 0, r[:2])
        check('moms are sorted by distance', dist == sorted(dist), dist)
        state = json.dumps(await st(pg), ensure_ascii=False)
        check('the street is not saved anywhere', 'Шаманова' not in state, 'found in localStorage')
        await patch(pg, momsView='scheme')
        await pg.click('[data-act="mview"][data-v="scheme"]'); await pg.wait_for_timeout(250)
        check('the scheme marks the street', await pg.locator('#zone-map #near-mark').count() == 1, await pg.inner_html('#zone-map'))
        await pg.click('[data-act="mview"][data-v="list"]'); await pg.wait_for_timeout(250)
        await pg.click('#moms-chips [data-act="near-clear"]'); await pg.wait_for_timeout(250)
        check('clearing the chip goes back to the usual order', not any('≈ ' in x for x in await rows(pg)) and 'Шаманова' not in await pg.inner_text('#moms-chips'), await rows(pg))
        await pg.fill('#moms-q', 'Шаман'); await pg.wait_for_timeout(200)
        await pg.click('#moms-suggest [data-act="near-pick"] >> nth=0'); await pg.wait_for_timeout(250)
        await go(pg, 'moms')
        check('after a reload the street is gone', 'Шаманова' not in await pg.inner_text('#moms-chips'), await pg.inner_text('#moms-chips'))
        await pg.fill('#moms-q', 'Аня'); await pg.wait_for_timeout(200)
        r = await rows(pg)
        check('names and interests are still searched', len(r) == 1 and '\nАня\n' in r[0], r)
        check('no page errors', not errs, errs)
        await ctx.close()

        print('Whole city file when the district has none')
        ctx, pg, errs = await page({'ekaterinburg.json': FX})
        await patch(pg, momsView='scheme'); await go(pg, 'moms')
        hits = await pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => b.getAttribute('aria-label'))")
        check('the city file is used', any('Парк Зелёная роща' in h for h in hits), hits)
        await ctx.close()

        print('No file: the example scheme, said plainly')
        ctx, pg, errs = await page({})
        await patch(pg, momsView='scheme'); await go(pg, 'moms')
        t = await pg.inner_text('main')
        check('without a file the scheme says it is an example', 'пример' in t.lower(), t[-400:])
        check('…and says it above the scheme, where it is seen', await pg.evaluate("(() => { const n = document.querySelector('.example-note'), m = document.getElementById('zone-map'); return !!n && !!m && n.getBoundingClientRect().top < m.getBoundingClientRect().top; })()"), '')
        await patch(pg, momsView='list'); await go(pg, 'moms')
        await pg.fill('#moms-q', 'Ломоносова 8'); await pg.wait_for_timeout(200)
        t = await pg.inner_text('#moms-suggest') if await pg.is_visible('#moms-suggest') else ''
        check('an address typed without the map data gets a plain answer', 'не загружены' in t and 'адрес' in t.lower(), t)
        await pg.fill('#moms-q', 'Аня'); await pg.wait_for_timeout(200)
        check('…but not for a name', not await pg.is_visible('#moms-suggest'), await pg.inner_text('#moms-suggest'))
        check('no page errors without a file', not errs, errs)
        await ctx.close()

        print('The landing page shows an example, not made-up names')
        ctx, pg, errs = await page({'ekaterinburg__akademicheskiy.json': FX}, 1280)
        await pg.evaluate('localStorage.clear()'); await pg.goto(URL + '?land=1#welcome'); await pg.wait_for_timeout(500)
        t = await pg.inner_text('.how-shot') if await pg.locator('.how-shot').count() else ''
        check('the landing map has plain kinds of places', 'Двор' in t and 'Парк' in t and not any(x in t for x in MADE_UP + ['Площадка «Радуга»', 'Стадион школы']), t)
        await ctx.close()

        print('A broken or hostile file is cleaned')
        bad = json.loads(FX)
        bad['places'][0]['n'] = 'Парк <img id="pwn" src=x onerror="window.pwned=1">'
        bad['shape']['green'] = 'M0 0L10 10Z"/><image id="pwn2" href="x" onerror="window.pwned=2'
        bad['streets'][0]['n'] = '<b id="pwn3">x</b>'
        ctx, pg, errs = await page({'ekaterinburg__akademicheskiy.json': json.dumps(bad, ensure_ascii=False)})
        await patch(pg, momsView='scheme'); await go(pg, 'moms')
        await pg.fill('#moms-q', 'pwn'); await pg.wait_for_timeout(200)
        check('nothing from the file runs or becomes markup', await pg.evaluate('!window.pwned') and await pg.locator('#pwn, #pwn2, #pwn3').count() == 0, await pg.evaluate('window.pwned'))
        check('a bad shape is dropped, the rest is kept', await pg.locator('#zone-map svg path[data-l="green"]').count() == 0 and await pg.locator('#zone-map svg path[data-l="major"]').count() == 1, '')
        await ctx.close()

        # A real crowded district (Voronezh, Центральный, 21.12): the name «Парк «Аллея павшим сотрудникам СХИ»» covered
        # the count of moms on Дендропарк ВГАУ next to it, and the yard stood in the reservoir.
        VRN = open(os.path.join(ROOT, 'data', 'places', 'voronezh__tsentralnyy.json'), encoding='utf-8').read()
        for w in (375, 1280):
            ctx, pg, errs = await page({'ekaterinburg__akademicheskiy.json': VRN}, w)
            await patch(pg, momsView='scheme'); await go(pg, 'moms')
            covered = await pg.evaluate('''(() => {
              const r = el => el.getBoundingClientRect(), hit = (a, b) => !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
              const dots = [...document.querySelectorAll('#zone-map svg circle[r="13"]')];
              const names = [...document.querySelectorAll('#zone-map svg text:not(.count)')];
              return dots.flatMap(d => names.filter(t => t.parentNode !== d.parentNode && hit(r(d), r(t))).map(t => t.textContent));
            })()''')
            check(f'{w}: no name covers the count of moms on another place', covered == [], covered)
            await ctx.close()

        # One street written three ways in OpenStreetMap (Voronezh, 21.12): «улица Ломоносова», «Улица Ломоносова», «Ломоносова».
        # The app shows it once, under the street's own name, with all its houses; another street of the same name stays apart.
        ctx, pg, errs = await page({})
        res = await pg.evaluate('''(() => {
          const f = MR_GEO.check({ v: 1, k: 10, places: [{ id: 'p1', n: 'Сквер', t: 'Сквер', x: 10, y: 10 }],
            streets: [{ n: 'улица Ломоносова', p: [[1, 1], [2, 2]] }],
            houses: { 'улица Ломоносова': [['1', 1, 1], ['8', 2, 2]], 'Улица Ломоносова': [['8', 2, 2], ['10', 3, 3]], 'Ломоносова': [['1А', 4, 4]],
                      'Ломоносова ': [['12', 5, 5]], 'переулок Ломоносова': [['3', 6, 6]] } });
          return { keys: [...f.houses.keys()], sug: MR_GEO.addrStreets(f, 'Ломоносова 8').map(o => [o.s, o.h && o.h.n]),
                   all: MR_GEO.addrHouses(f, 'улица Ломоносова', '', 20).map(h => h.n) };
        })()''')
        check('street spellings merge into the street\'s own name', res['keys'] == ['улица Ломоносова', 'переулок Ломоносова'], res['keys'])
        check('«Ломоносова 8» suggests the street once, with house 8, first', res['sug'][:1] == [['улица Ломоносова', '8']] and [x[0] for x in res['sug']].count('улица Ломоносова') == 1, res['sug'])
        check('the merged street has every house once', res['all'] == ['1', '1А', '8', '10', '12'], res['all'])

        # The yard and a mom-named place (Voronezh, 21.12): «Двор» stood in the reservoir (a bridge point) and the name
        # «Горка во дворах» covered the count of moms on the park next to it.
        spot = await pg.evaluate('''(() => {
          const park = { name: 'Парк', x: 150, y: 150 };
          const s = MR_GEO.freeSpot([[[150, 125], [160, 128], [240, 200]]], [park], 'Горка во дворах', [190, 120]);
          const l = MR_GEO.labelAt('Горка во дворах', s.x, s.y).box, mark = [park.x - 16, park.y - 16, park.x + 16, park.y + 16];
          return { s, covers: MR_GEO.overlap(l, mark) };
        })()''')
        check('a new place\'s name does not cover the mark of a taken place', not spot['covers'], spot)
        yard = await pg.evaluate('''(() => {
          const f = MR_GEO.check({ v: 1, k: 10, places: [{ id: 'p1', n: 'Сквер', t: 'Сквер', x: 200, y: 200 }],
            streets: [{ n: 'Мост', p: [[110, 130], [120, 130]] }], houses: { 'улица Мира': [['1', 60, 60], ['2', 64, 66]] } });
          return MR_GEO.spotPoints(f);
        })()''')
        check('the yard is looked for among houses first, streets after (bridges cross water)', yard == [[[60, 60], [64, 66]], [[110, 130], [120, 130]]], yard)
        await ctx.close()

        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
