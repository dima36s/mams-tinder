"""New walk → «Место встречи»: street + house from the district's data, a map point only with a subscription,
the house number only for moms who signed up. Usage: python3 -I tests/browser/address.py (site on :8766)"""
import asyncio, os, re
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
FX = open(os.path.join(os.path.dirname(__file__), 'fixtures', 'akad.json'), encoding='utf-8').read()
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

        async def page(serve=True):
            ctx = await b.new_context(viewport={'width': 375, 'height': 812})
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            async def handler(route):
                if serve and 'akademicheskiy' in route.request.url: await route.fulfill(status=200, content_type='application/json', body=FX)
                else: await route.fulfill(status=404, body='')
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
        sheet = lambda pg: pg.evaluate("document.querySelector('.sheet')?.innerText || ''")
        opts = lambda pg, sel: pg.evaluate(f"[...document.querySelectorAll('{sel} button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())")
        async def tap(pg, sel, vx, vy):
            await pg.locator(sel).evaluate("e => e.scrollIntoView({ block: 'center' })"); await pg.wait_for_timeout(80)
            box = await pg.locator(sel).bounding_box()
            await pg.mouse.click(box['x'] + box['width'] * vx / 360, box['y'] + box['height'] * vy / 290); await pg.wait_for_timeout(200)
        async def open_new(pg):
            await go(pg, 'new'); await pg.click('[data-act="pick-place"][data-for="new"]'); await pg.wait_for_timeout(300)

        ctx, pg, errs = await page()

        print('Street + house, free')
        await open_new(pg)
        t = await sheet(pg)
        check('the picker says who sees the house number', 'номер дома' in t.lower() and 'записал' in t.lower(), t[:300])
        check('a street field, and a house field waiting for the street', await pg.locator('#pl-street').count() == 1 and await pg.is_disabled('#pl-house'), '')
        await pg.fill('#pl-street', 'Шаман'); await pg.wait_for_timeout(150)
        o = await opts(pg, '#pl-street-list')
        check('typing a street lists streets from the data', o and o[0] == 'улица Павла Шаманова', o)
        await pg.click('#pl-street-list button >> nth=0'); await pg.wait_for_timeout(150)
        check('choosing a street fills it and opens the house field', await pg.input_value('#pl-street') == 'улица Павла Шаманова' and not await pg.is_disabled('#pl-house'), await pg.input_value('#pl-street'))
        o = await opts(pg, '#pl-house-list')
        check('the street\'s houses are listed in order', o == ['2', '2а', '10', '20', '22к1'], o)
        await pg.fill('#pl-house', '2'); await pg.wait_for_timeout(150)
        o = await opts(pg, '#pl-house-list')
        check('typing a number narrows the houses', o == ['2', '2а', '20', '22к1'], o)
        await pg.click('#pl-house-list button:text-is("20")'); await pg.wait_for_timeout(150)
        check('the address is chosen and shown on the scheme', 'улица Павла Шаманова, 20' in await pg.inner_text('#pl-sel') and await pg.locator('#pl-map #pl-addr').count() == 1, await pg.inner_text('#pl-sel'))
        await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(250)
        check('the form shows the address', 'улица Павла Шаманова, 20' in await pg.inner_text('main'), (await pg.inner_text('main'))[:300])
        await pg.click('[data-act="create-walk"]'); await pg.wait_for_timeout(300)
        w = (await st(pg))['myWalks'][-1]
        check('the walk keeps street, house and where it is', (w.get('addr') or {}).get('s') == 'улица Павла Шаманова' and w['addr'].get('n') == '20' and not w.get('zone') and not w.get('pin'), w)
        check('the host sees the full address on the card', 'улица Павла Шаманова, 20' in await pg.inner_text('main'), (await pg.inner_text('main'))[:300])

        print('Number typed with the street; a house not in the data')
        await open_new(pg)
        await pg.fill('#pl-street', 'Шаманова 22'); await pg.wait_for_timeout(150)
        o = await opts(pg, '#pl-street-list')
        check('street and number in one go suggest the house', 'улица Павла Шаманова, 22к1' in o, o)
        await pg.fill('#pl-street', 'Шаман'); await pg.wait_for_timeout(150)
        await pg.click('#pl-street-list button >> nth=0'); await pg.wait_for_timeout(100)
        await pg.fill('#pl-house', '999'); await pg.wait_for_timeout(100)
        check('a number that is not there lists nothing', await opts(pg, '#pl-house-list') == [], await opts(pg, '#pl-house-list'))
        await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(150)
        e = await pg.inner_text('#pl-addr-err') if await pg.is_visible('#pl-addr-err') else ''
        check('«Выбрать место» asks for a house from the list, under the house field', 'из списка' in e and await pg.get_attribute('#pl-house', 'aria-invalid') is not None, e)
        await pg.fill('#pl-house', '22к1'); await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(250)
        check('an exact number typed in full is accepted', 'улица Павла Шаманова, 22к1' in await pg.inner_text('main'), (await pg.inner_text('main'))[:200])

        print('Map point only with a subscription')
        await open_new(pg)
        check('without a subscription the hint says so', 'подписк' in (await pg.inner_text('#pl-map-hint')).lower(), await pg.inner_text('#pl-map-hint'))
        await tap(pg, '#pl-map svg', 40, 20)
        check('a tap on an empty spot does not put a point', await pg.locator('#pl-map #pl-pin').count() == 0, '')
        check('it offers the subscription instead', await pg.is_visible('#pl-paywall') and 'подпиской' in await pg.inner_text('#pl-paywall'), '')
        await pg.click('#pl-list [data-id="w1"]'); await pg.wait_for_timeout(150)
        check('places of the district stay free', 'Парк Зелёная роща' in await pg.inner_text('#pl-sel'), await pg.inner_text('#pl-sel'))
        await tap(pg, '#pl-map svg', 40, 20)
        await pg.click('#pl-paywall [data-act="sub-open"]'); await pg.wait_for_timeout(250)
        t = await sheet(pg)
        check('the subscription sheet opens, marked as a demo', 'Подписка' in t and 'демо' in t.lower(), t[:300])
        await pg.click('.sheet [data-act="sub-on"]'); await pg.wait_for_timeout(300)
        check('after subscribing, back in the picker with the choice kept', 'Место встречи' in await sheet(pg) and 'Парк Зелёная роща' in await pg.inner_text('#pl-sel'), (await sheet(pg))[:200])
        await tap(pg, '#pl-map svg', 40, 20)
        check('with a subscription a tap puts a point', await pg.locator('#pl-map #pl-pin').count() == 1 and 'Точка на карте' in await pg.inner_text('#pl-sel'), await pg.inner_text('#pl-sel'))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        await go(pg, 'profile')
        check('the profile shows the subscription', 'Подписка' in await pg.inner_text('main') and 'активна' in (await pg.inner_text('main')).lower(), '')
        await pg.click('[data-act="sub-open"]'); await pg.wait_for_timeout(200)
        await pg.click('.sheet [data-act="sub-off"]'); await pg.wait_for_timeout(300)
        check('it can be turned off in one tap', not (await st(pg)).get('sub', {}).get('active'), (await st(pg)).get('sub'))

        print('«Гуляю сейчас» is unchanged')
        await patch(pg, momsView='scheme'); await go(pg, 'moms')
        await pg.click('[data-act="start-walk"]'); await pg.wait_for_timeout(250)
        await pg.click('.sheet [data-act="pick-place"]'); await pg.wait_for_timeout(250)
        check('no address fields there', await pg.locator('#pl-street').count() == 0, '')
        await tap(pg, '#pl-map svg', 40, 20)
        check('a point is still free there', await pg.locator('#pl-map #pl-pin').count() == 1, '')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

        print('The house number only for moms who signed up')
        await patch(pg, walkTab='soon'); await go(pg, 'walks')
        card = pg.locator('.walk', has_text='Прогулка у дома')
        t = await card.inner_text()
        check('others see the street, not the number', re.search(r'улиц[аеы]', t, re.I) and not re.search(r'улиц[^\n,]*, \d', t) and 'Номер дома откроется после записи' in t, t)
        await card.locator('[data-act="go-walk"]').click(); await pg.wait_for_timeout(300)
        t = await pg.locator('.walk', has_text='Прогулка у дома').inner_text()
        check('after signing up: the full address and the map', re.search(r'улиц[^\n,]*, \d', t) and await pg.locator('.walk', has_text='Прогулка у дома').locator('[data-act="walk-pin"]').count() == 1, t)
        await pg.locator('.walk', has_text='Прогулка у дома').locator('[data-act="walk-pin"]').click(); await pg.wait_for_timeout(250)
        check('the house is shown on a small scheme', await pg.locator('.sheet #walk-pin').count() == 1, (await sheet(pg))[:200])
        check('no page errors', not errs, errs)
        await ctx.close()

        print('No district file: no addresses yet, said plainly')
        ctx, pg, errs = await page(serve=False)
        await open_new(pg)
        t = await sheet(pg)
        check('no street field and a plain note', await pg.locator('#pl-street').count() == 0 and 'адреса' in t.lower() and 'не загружены' in t.lower(), t[:300])
        check('no page errors without a file', not errs, errs)
        await ctx.close()
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
