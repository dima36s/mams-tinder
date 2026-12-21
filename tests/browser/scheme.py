"""A calm scheme on a real district (owner, 21.12: «очень много точек на картах … теряемся при ориентировании»).
A point shows only what means something to the mom: moms walking now, her own place, the place she searched or chose.
A few big places stay as faint names to find one's way. Usage: python3 -I scheme.py (server on 8766)."""
import asyncio, os
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
# The real Центральный район of Voronezh (64 places), served as the demo district.
VRN = open(os.path.join(ROOT, 'data', 'places', 'voronezh__tsentralnyy.json'), encoding='utf-8').read()
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {str(detail)[:300]}'))


# Place marks on a scheme: a grey dot (r 3.5 or 5) for a place, a count (r 13) for moms walking there.
# A grey dot without a name next to it is a place nobody explained: those are gone. A shown place keeps its mark and name.
MARKS = '''sel => [...document.querySelectorAll(sel + ' svg circle')].filter(c => ['3.5', '5'].includes(c.getAttribute('r')) && !c.closest('#near-mark') && !c.parentNode.querySelector('text')).length'''
TEXTS = '''sel => [...document.querySelectorAll(sel + ' svg text:not(.count)')].map(t => ({ t: t.textContent, lm: t.classList.contains('landmark') }))'''
OVERLAPS = '''sel => { const r = el => el.getBoundingClientRect(), hit = (a, b) => !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  const lms = [...document.querySelectorAll(sel + ' svg text.landmark')];
  const others = [...document.querySelectorAll(sel + ' svg text:not(.landmark), ' + sel + ' svg circle[r="13"]')];
  return lms.flatMap(l => others.filter(o => hit(r(l), r(o))).map(o => l.textContent + ' / ' + o.textContent)); }'''


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch()

        async def page(width):
            ctx = await b.new_context(viewport={'width': width, 'height': 812})
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            async def handler(route):
                name = route.request.url.split('/data/places/')[-1].split('?')[0]
                if name == 'ekaterinburg__akademicheskiy.json': await route.fulfill(status=200, content_type='application/json', body=VRN)
                else: await route.fulfill(status=404, body='Not found')
            await pg.route('**/data/places/*', handler)
            await pg.goto(URL + '#welcome'); await pg.evaluate('localStorage.clear()')
            await pg.goto(URL + '?a=0#home'); await pg.wait_for_timeout(500)
            return ctx, pg, errs

        async def go(pg, h):
            global n; n += 1
            await pg.goto(f'{URL}?q={n}#{h}'); await pg.wait_for_timeout(600)
        async def patch(pg, **o):
            await pg.evaluate(f"o => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); Object.assign(s, o); localStorage.setItem('{KEY}', JSON.stringify(s)); }}", o)
        hits = lambda pg: pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => ({ id: b.dataset.id, say: b.getAttribute('aria-label') }))")

        for w in (375, 1280):
            print(f'«Рядом», scheme at {w}')
            ctx, pg, errs = await page(w)
            await patch(pg, momsView='scheme'); await go(pg, 'moms')
            check(f'{w}: no grey dots for places nobody walks to', await pg.evaluate(MARKS, '#zone-map') == 0, await pg.evaluate(MARKS, '#zone-map'))
            h = await hits(pg)
            check(f'{w}: every button is a place where moms walk now', h and all('сейчас никто не гуляет' not in x['say'] for x in h), h)
            texts = await pg.evaluate(TEXTS, '#zone-map')
            lms = [x['t'] for x in texts if x['lm']]
            check(f'{w}: a few big places stay as names to find the way', 1 <= len(lms) <= 4, texts)
            ours = {pl['n'] for pl in __import__('json').loads(VRN)['places'] if pl.get('g')}
            check(f'{w}: those are names people know, not the ones we made from a street', not any(l in ours or l.rstrip('…') in ' '.join(ours) for l in lms), lms)
            check(f'{w}: those names are not buttons', not any(any(x['say'].startswith(l + ':') for x in h) for l in lms), (lms, h))
            check(f'{w}: those names cover no other name or count', await pg.evaluate(OVERLAPS, '#zone-map') == [], await pg.evaluate(OVERLAPS, '#zone-map'))
            check(f'{w}: every name on the scheme is at most 28 letters', all(len(x['t']) <= 28 for x in texts), [x['t'] for x in texts if len(x['t']) > 28])

            print(f'A searched place appears, with its full name on the button ({w})')
            await pg.fill('#moms-q', 'Кольцовский'); await pg.wait_for_timeout(300)
            await pg.click('#moms-suggest [data-act="near-pick"]'); await pg.wait_for_timeout(400)
            if await pg.locator('[data-act="mview"][data-v="scheme"]').count(): await pg.click('[data-act="mview"][data-v="scheme"]'); await pg.wait_for_timeout(300)
            h = await hits(pg)
            check(f'{w}: the searched place is on the scheme as a button', any(x['say'].startswith('Кольцовский сквер') for x in h), h)
            check(f'{w}: still no grey dots', await pg.evaluate(MARKS, '#zone-map') == 0, await pg.evaluate(MARKS, '#zone-map'))
            check(f'{w}: no page errors', not errs, errs)
            await ctx.close()

        print('«Место встречи»: the scheme shows only what she chose')
        import json as _json
        places = {pl['id']: pl for pl in _json.loads(VRN)['places']}
        async def tap(pg, sel, vx, vy):
            await pg.locator(sel).evaluate("e => e.scrollIntoView({ block: 'center' })"); await pg.wait_for_timeout(80)
            box = await pg.locator(sel).bounding_box()
            await pg.mouse.click(box['x'] + box['width'] * vx / 360, box['y'] + box['height'] * vy / 290); await pg.wait_for_timeout(250)
        ctx, pg, errs = await page(375)
        # A new walk starts at the last place she used; here she has not chosen one yet.
        await patch(pg, walkDraft={'day': '1', 'time': '10:00', 'zone': None, 'pin': None, 'addr': None, 'detail': '', 'age': '6–12 мес', 'title': '', 'indoor': False, 'dirty': False})
        await go(pg, 'new'); await pg.click('[data-act="pick-place"][data-for="new"]'); await pg.wait_for_timeout(300)
        check('before choosing: no place marks on the scheme', await pg.evaluate(MARKS, '#pl-map') == 0, await pg.evaluate(MARKS, '#pl-map'))
        texts = await pg.evaluate(TEXTS, '#pl-map')
        check('before choosing: only the faint names to find the way', texts and all(x['lm'] for x in texts), texts)
        hint = await pg.inner_text('#pl-map-hint')
        check('the hint says the place appears after choosing it', 'появится на схеме' in hint, hint)
        # A tap where a hidden place is does not pick it: without a subscription the point by subscription is offered.
        ids = await pg.evaluate("[...document.querySelectorAll('#pl-list .pl-row:not([hidden])')].map(b => b.dataset.id)")
        z = next(i for i in ids[3:] if i in places)
        await tap(pg, '#pl-map svg', places[z]['x'], places[z]['y'])
        check('a tap on a hidden place does not choose it', places[z]['n'] not in await pg.inner_text('#pl-sel'), await pg.inner_text('#pl-sel'))
        check('…it offers the point by subscription', await pg.is_visible('#pl-paywall'), '')
        await pg.click('.sheet [data-act="pl-pick"][data-id="%s"]' % z); await pg.wait_for_timeout(300)
        texts = await pg.evaluate(TEXTS, '#pl-map')
        check('after choosing from the list: that place is on the scheme, with its name', [x['t'] for x in texts if not x['lm']] == [places[z]['n'][:27].rstrip() + '…' if len(places[z]['n']) > 28 else places[z]['n']], texts)
        check('…and still no grey dots', await pg.evaluate(MARKS, '#pl-map') == 0, await pg.evaluate(MARKS, '#pl-map'))
        check('the choice is named under the scheme', places[z]['n'] in await pg.inner_text('#pl-sel'), await pg.inner_text('#pl-sel'))
        check('no page errors', not errs, errs)
        await ctx.close()

        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
