"""«Место встречи»: one picker for «Гуляю сейчас» and «Новая прогулка», places of the district, a point on the scheme,
a short detail, exact point only for those who signed up, place filter on the scheme. Usage: python3 -I place.py"""
import asyncio, json, sys
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
OLD = ['Двор ЖК', 'У школы']
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 375, 'height': 812})
        await pg.route('**/data/places/*', lambda r: r.fulfill(status=404, body=''))  # the example places: no district file
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))

        async def go(h):
            global n; n += 1
            await pg.goto(f'{URL}?q={n}#{h}'); await pg.wait_for_timeout(300)
        st = lambda: pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
        no_old = lambda t: not any(o in t for o in OLD)
        sheet = lambda: pg.evaluate("document.querySelector('.sheet')?.innerText || ''")
        async def patch(**o):
            await pg.evaluate(f"o => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); Object.assign(s, o); localStorage.setItem('{KEY}', JSON.stringify(s)); }}", o)
        async def tap(sel, vx, vy):
            await pg.locator(sel).evaluate("e => e.scrollIntoView({ block: 'center' })"); await pg.wait_for_timeout(80)
            box = await pg.locator(sel).bounding_box()
            await pg.mouse.click(box['x'] + box['width'] * vx / 360, box['y'] + box['height'] * vy / 290); await pg.wait_for_timeout(200)
        rows = lambda: pg.evaluate("[...document.querySelectorAll('#pl-list [data-act=\"pl-pick\"]')].filter(r => !r.hidden).map(r => r.querySelector('h3').textContent.trim())")

        await pg.goto(URL + '#welcome'); await pg.evaluate('localStorage.clear()'); await go('home'); await patch(momsView='scheme')

        print('«Гуляю сейчас»: one place row instead of chips')
        await go('moms'); await pg.click('[data-act="start-walk"]'); await pg.wait_for_timeout(250)
        row = pg.locator('.sheet [data-act="pick-place"]')
        check('a «Место встречи» row with the current place', await row.count() == 1 and 'Место встречи' in await row.inner_text() and 'Парк у пруда' in await row.inner_text(), await row.count())
        check('no place chips and none of the made-up places', await pg.locator('.sheet .chip[data-k="zone"]').count() == 0 and no_old(await sheet()), (await sheet())[:200])
        await row.click(); await pg.wait_for_timeout(250)

        print('Picker')
        check('the picker opens', 'Место встречи' in await sheet() and await pg.locator('#pl-map svg').count() == 1, (await sheet())[:80])
        names = await rows()
        check('places of the district, like from the map', names[:5] == ['Набережная', 'Парк у пруда', 'Площадка «Радуга»', 'Сквер у ДК', 'Стадион школы'] or sorted(names) == sorted(['Набережная', 'Парк у пруда', 'Площадка «Радуга»', 'Сквер у ДК', 'Стадион школы']), names)
        info = dict(await pg.evaluate("[...document.querySelectorAll('#pl-list [data-act=\"pl-pick\"]')].map(r => [r.querySelector('h3').textContent.trim(), r.querySelector('p')?.textContent.trim() || ''])"))
        check('the second line never repeats the name', all(not v or v.split(' ·')[0].lower() not in k.lower() for k, v in info.items()), info)
        check('it says who named the place and who walks there now', info.get('Сквер у ДК') == 'Назвала Катя' and 'гуляют 2 мамы' in info.get('Парк у пруда', ''), info)
        check('the page heading of the list is a small label', await pg.evaluate("getComputedStyle(document.getElementById('pl-list-lbl')).fontSize") == await pg.evaluate("getComputedStyle(document.querySelector('label[for=\"pl-q\"]')).fontSize"), 'sizes differ')
        check('the current place is chosen', 'Парк у пруда' in await pg.inner_text('#pl-sel') and await pg.get_attribute('#pl-list [data-id="park"]', 'aria-pressed') == 'true', await pg.inner_text('#pl-sel'))
        await pg.fill('#pl-q', 'сквер'); await pg.wait_for_timeout(100)
        check('search narrows the list', await rows() == ['Сквер у ДК'], await rows())
        await pg.fill('#pl-q', 'радуга'); await pg.wait_for_timeout(100)
        check('search finds by any word, «ё» = «е»', await rows() == ['Площадка «Радуга»'], await rows())
        await pg.fill('#pl-q', 'набёрежная'); await pg.wait_for_timeout(100)
        check('«ё» in the query finds «е» in the name', await rows() == ['Набережная'], await rows())
        await pg.fill('#pl-q', 'zzz'); await pg.wait_for_timeout(100)
        check('nothing found says to put a point', await pg.is_visible('#pl-none') and 'точку' in await pg.inner_text('#pl-none'), 'no message')
        await pg.fill('#pl-q', ''); await pg.wait_for_timeout(100)
        await pg.click('#pl-list [data-id="dk"]'); await pg.wait_for_timeout(150)
        check('a place from the list is chosen', 'Сквер у ДК' in await pg.inner_text('#pl-sel') and await pg.get_attribute('#pl-list [data-id="dk"]', 'aria-pressed') == 'true', await pg.inner_text('#pl-sel'))
        await tap('#pl-map svg', 40, 20)
        check('tap on an empty spot puts a point', 'Точка на карте' in await pg.inner_text('#pl-sel') and await pg.locator('#pl-map #pl-pin').count() == 1, await pg.inner_text('#pl-sel'))
        check('a point can be named and added to the district', await pg.locator('.sheet [data-act="pl-name"]').count() == 1, 'no button')
        await pg.fill('#pl-detail', 'у синей'); await pg.click('.sheet [data-act="pl-name"]'); await pg.wait_for_timeout(200)
        check('naming opens «Новое место» with the point', 'Новое место' in await sheet() and await pg.locator('#place-map #place-pin').count() == 1, (await sheet())[:80])
        await pg.click('.sheet [data-act="place-cancel"]'); await pg.wait_for_timeout(200)
        check('cancel keeps the point and the detail', 'Точка на карте' in await pg.inner_text('#pl-sel') and await pg.input_value('#pl-detail') == 'у синей', await pg.inner_text('#pl-sel'))
        await pg.click('.sheet [data-act="pl-name"]'); await pg.wait_for_timeout(200)
        await pg.fill('#place-name', 'Горка за домом'); await pg.click('.sheet [data-act="place-add"]'); await pg.wait_for_timeout(250)
        check('a named point becomes a place of the district and is chosen', 'Горка за домом' in await pg.inner_text('#pl-sel') and 'Горка за домом' in await rows() and (await st())['places'][-1]['name'] == 'Горка за домом', await pg.inner_text('#pl-sel'))
        await tap('#pl-map svg', 150, 20)
        check('a tap away from places puts a point again', 'Точка на карте' in await pg.inner_text('#pl-sel'), await pg.inner_text('#pl-sel'))
        check('the confirm button says what it does', (await pg.inner_text('.sheet [data-act="pl-done"]')).strip() == 'Выбрать место', await pg.inner_text('.sheet [data-act="pl-done"]'))
        await pg.fill('#pl-detail', 'кв. 12'); await pg.locator('#pl-q').focus(); await pg.wait_for_timeout(100)
        e = await pg.inner_text('#pl-err') if await pg.is_visible('#pl-err') else ''
        check('leaving the detail field checks it', 'адрес' in e, e)
        await pg.fill('#pl-detail', 'ул. Ленина, д. 5'); await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(150)
        e = await pg.inner_text('#pl-err') if await pg.is_visible('#pl-err') else ''
        check('the detail refuses addresses', 'адрес' in e, e)
        await pg.fill('#pl-detail', 'у синей лавочки'); await pg.wait_for_timeout(50)
        check('typing clears the error', not await pg.is_visible('#pl-err'), 'still shown')
        await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(250)
        row = pg.locator('.sheet [data-act="pick-place"]')
        check('back in «Гуляю сейчас» with the point and detail', 'Гуляю сейчас' in await sheet() and 'Точка на карте · у синей лавочки' in await row.inner_text(), await row.inner_text() if await row.count() else await sheet())
        await pg.click('.sheet [data-act="confirm-walk"]'); await pg.wait_for_timeout(300)
        w = (await st())['walking']
        check('the walk keeps the point and the detail', w.get('pin') and w.get('detail') == 'у синей лавочки' and not w.get('zone'), w)

        print('Recent places')
        await patch(walking=None); await go('moms'); await pg.click('[data-act="start-walk"]'); await pg.wait_for_timeout(250)
        await pg.click('.sheet [data-act="pick-place"]'); await pg.wait_for_timeout(250)
        rec = await pg.evaluate("[...document.querySelectorAll('#pl-recent .chip')].map(c => c.textContent.trim())")
        check('«Недавние» shows the last places', len(rec) >= 1 and 'Точка на карте · у синей лавочки' in rec, rec)
        await pg.click('.sheet [data-act="pl-cancel"]'); await pg.wait_for_timeout(200)
        check('«Отменить» goes back to «Гуляю сейчас»', 'Гуляю сейчас' in await sheet(), (await sheet())[:60])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

        print('New walk')
        await go('new')
        check('the form has the same «Место встречи» row, no chips', await pg.locator('[data-act="pick-place"][data-for="new"]').count() == 1 and await pg.locator('[data-act="wd-zone"]').count() == 0 and no_old(await pg.inner_text('main')), 'old form')
        await patch(walkDraft={'day': '1', 'time': '11:00', 'zone': None, 'pin': None, 'detail': '', 'age': '6–12 мес', 'title': '', 'indoor': False, 'dirty': True})
        await go('new'); await pg.click('[data-act="create-walk"]'); await pg.wait_for_timeout(200)
        e = await pg.inner_text('#nw-place-err') if await pg.is_visible('#nw-place-err') else ''
        check('a walk needs a place', 'место' in e.lower(), e)
        await pg.click('[data-act="pick-place"][data-for="new"]'); await pg.wait_for_timeout(250)
        await pg.click('#pl-list [data-id="river"]'); await pg.fill('#pl-detail', 'у моста'); await pg.click('.sheet [data-act="pl-done"]'); await pg.wait_for_timeout(250)
        check('the place shows in the form and the preview', 'Набережная · у моста' in await pg.inner_text('main'), (await pg.inner_text('main'))[:300])
        await pg.click('[data-act="create-walk"]'); await pg.wait_for_timeout(300)
        mine = (await st())['myWalks'][-1]
        check('the created walk keeps place and detail', mine.get('zone') == 'river' and mine.get('detail') == 'у моста', mine)
        check('its card says «Набережная · у моста»', 'Набережная · у моста' in await pg.inner_text('main'), (await pg.inner_text('main'))[:300])

        await patch(walkDraft={'day': '1', 'time': '11:00', 'zone': 'river', 'pin': None, 'detail': '<b id="pwn3">x</b>', 'age': '6–12 мес', 'title': '', 'indoor': False, 'dirty': True})
        await go('new'); await pg.click('[data-act="pick-place"][data-for="new"]'); await pg.wait_for_timeout(250)
        check('a detail with markup stays text', await pg.locator('#pwn3').count() == 0 and '<b id="pwn3">' in await pg.inner_text('main') and await pg.input_value('#pl-detail') == '<b id="pwn3">x</b>', await pg.locator('#pwn3').count())
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150); await patch(walkDraft=None)

        print('Exact point only after signing up')
        await patch(walkTab='soon'); await go('walks')
        card = pg.locator('.walk', has_text='тёплая игровая')
        t = await card.inner_text()
        check('a point walk shows the detail and hides the point', 'Точка на карте' in t and 'после записи' in t and await card.locator('[data-act="walk-pin"]').count() == 0, t)
        await card.locator('[data-act="go-walk"]').click(); await pg.wait_for_timeout(300)
        card = pg.locator('.walk', has_text='тёплая игровая')
        check('after signing up: «Показать точку»', await card.locator('[data-act="walk-pin"]').count() == 1, await card.inner_text())
        await card.locator('[data-act="walk-pin"]').click(); await pg.wait_for_timeout(250)
        check('the point opens on a small scheme', await pg.locator('.sheet #walk-pin').count() == 1 and await pg.inner_text('#sheet-title') == 'Место встречи' and 'Точка на карте · вход у кофейни' in await sheet(), (await sheet())[:120])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

        print('Filters: place is chosen on the scheme')
        await patch(momsView='list'); await go('moms'); await pg.click('[data-act="filters"]'); await pg.wait_for_timeout(200)
        check('no place chips in filters, a hint instead', await pg.locator('#f-zones-lbl + .chips .chip').count() == 0 and 'схем' in await sheet(), (await sheet())[:300])
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        await patch(filters={'wide': False, 'ages': [], 'interests': [], 'zones': ['park'], 'times': [], 'q': ''})
        await go('moms'); await pg.click('[data-act="filters"]'); await pg.wait_for_timeout(200)
        check('a place chosen on the scheme shows with «Сбросить»', 'Парк у пруда' in await sheet() and await pg.locator('.sheet [data-act="f-zone-clear"]').count() == 1, (await sheet())[:300])
        await pg.click('.sheet [data-act="f-zone-clear"]'); await pg.wait_for_timeout(150)
        await pg.click('.sheet [data-act="apply-filters"]') if await pg.locator('.sheet [data-act="apply-filters"]').count() else None
        await pg.wait_for_timeout(200)
        check('«Сбросить» clears the place', (await st())['filters']['zones'] == [], (await st())['filters'])

        print('Scheme')
        await patch(momsView='scheme')
        await go('moms')
        t = await pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => b.getAttribute('aria-label'))")
        check('the scheme shows places of the district and «Двор» as a point area', any('Площадка «Радуга»' in x for x in t) and any(x.startswith('Двор:') for x in t) and not any('Двор ЖК' in x for x in t), t)

        print('Cancelling your own walk')
        wid = 'mcancel'
        s0 = await st()
        await patch(myWalks=s0['myWalks'] + [{'id': wid, 'day': 1, 'time': '11:00', 'title': 'Круг у пруда', 'zone': 'park', 'pin': None, 'addr': None, 'detail': '', 'host': 'me', 'age': '6–12 мес', 'going': ['me', 'anya'], 'indoor': False}],
                    going=s0['going'] + [wid], chats={**s0['chats'], 'g-' + wid: [{'who': 'anya', 'text': 'Приду!', 't': '10:00'}]}, walkTab='mine')
        await go('walks')
        await pg.click(f'[data-act="walk-cancel"][data-id="{wid}"]'); await pg.wait_for_timeout(250)
        sh = await sheet()
        check('a confirmation names the walk and who signed up', 'Отменить прогулку «Круг у пруда»?' in sh and 'Записалась ещё 1 мама' in sh, sh)
        await pg.click('.sheet #sheet-cancel'); await pg.wait_for_timeout(250)
        check('«Оставить прогулку» keeps it', any(w['id'] == wid for w in (await st())['myWalks']))
        await pg.click(f'[data-act="walk-cancel"][data-id="{wid}"]'); await pg.wait_for_timeout(250)
        await pg.click('.sheet [data-act="walk-cancel-confirm"]'); await pg.wait_for_timeout(300)
        s1 = await st()
        check('focus is not lost', await pg.evaluate('document.activeElement !== document.body'))
        w1 = next((w for w in s1['myWalks'] if w['id'] == wid), {})
        check('the walk stays, marked cancelled, with its chat', w1.get('cancelled') is True and 'g-' + wid in s1['chats'], (w1, list(s1['chats'])))
        check('toast «Прогулка отменена» with the chat', 'Прогулка отменена' in await pg.inner_text('#toast-root') and 'Открыть чат' in await pg.inner_text('#toast-root'), await pg.inner_text('#toast-root'))
        card = await pg.evaluate(f"document.querySelector('[href=\"#chat-g-{wid}\"]')?.closest('.walk')?.innerText || ''")
        check('the card says «Отменена», «Вы отменили прогулку» and leads to the chat', 'Отменена' in card and 'Вы отменили прогулку' in card and 'Чат прогулки' in card, card)
        check('…and offers no second cancel', await pg.locator(f'[data-act="walk-cancel"][data-id="{wid}"]').count() == 0)
        await go(f'chat-g-{wid}')
        check('the walk chat says it is cancelled', 'Прогулка отменена' in await pg.inner_text('main'), (await pg.inner_text('main'))[:200])

        check('no page errors', not errs, errs)
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
