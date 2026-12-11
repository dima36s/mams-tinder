"""District from a list instead of free text: area step, search, whole city, old saves, profile, server data.
Usage: python3 -I districts.py"""
import asyncio, json
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


def profile(city, area, **extra):
    s = {'onboarded': True, 'signedIn': True, 'consentAt': '2026-12-01', 'verified': True, 'verifyBy': 'gos', 'verifiedAt': '2026-12-01',
         'introSeen': True, 'name': 'Оля', 'phone': '9123456789', 'children': [{'m': 3, 'y': 2026}], 'city': city, 'area': area,
         'interests': ['Книги'], 'times': ['Днём']}
    s.update(extra)
    return s


VORONEZH = {'name': 'Воронеж', 'region': 'Воронежская область', 'lat': 51.67, 'lon': 39.18}


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 375, 'height': 800})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:150]))

        async def go(h):
            global n; n += 1
            await pg.goto(f'{URL}?d={n}#{h}'); await pg.wait_for_timeout(250)
        st = lambda: pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
        async def seed(state):
            await pg.goto(URL + '#welcome'); await pg.evaluate(f"localStorage.setItem('{KEY}', JSON.stringify({json.dumps(state, ensure_ascii=False)}))")
        labels = lambda: pg.evaluate("[...document.querySelectorAll('input[name=district]')].filter(i => !i.closest('[hidden]')).map(i => i.closest('label').querySelector('h3').innerText)")
        err = lambda: pg.evaluate("(() => { const e = document.getElementById('district-err'); return e && !e.hidden ? e.innerText : ''; })()")

        print('Area step, Воронеж')
        await seed(profile(VORONEZH, 'Советский район', district='voronezh/sovetskiy'))
        await go('area')
        names = await labels()
        check('six official districts and «Весь город»', len(names) == 7 and 'Советский район' in names and names[-1] == 'Весь город', names)
        check('no free-text field', await pg.locator('#area').count() == 0, 'still there')
        check('current district is chosen', await pg.is_checked('input[name=district][value="voronezh/sovetskiy"]'), 'not checked')
        check('no search for a short list', await pg.locator('#district-q').count() == 0, 'search shown')
        check('the choices sit in a labelled group', await pg.evaluate("!!document.querySelector('fieldset#district-field legend')"), 'no legend')
        await pg.click('label:has(input[value="voronezh/levoberezhnyy"])')
        await pg.click('[data-act="area-next"]'); await pg.wait_for_timeout(150)
        s = await st()
        check('saves the district id and name', s.get('district') == 'voronezh/levoberezhnyy' and s.get('area') == 'Левобережный район', (s.get('district'), s.get('area')))
        check('home shows district and city', 'Левобережный район, Воронеж' in await pg.inner_text('main'), (await pg.inner_text('main'))[:120])

        print('Nothing chosen')
        await seed(profile(VORONEZH, '', district=None, onboarded=False, name=''))
        await go('area')
        check('nothing chosen at first', await pg.evaluate("![...document.querySelectorAll('input[name=district]')].some(i => i.checked)"), 'something checked')
        await pg.click('[data-act="area-next"]'); await pg.wait_for_timeout(150)
        e = await err()
        check('explains to pick from the list', 'Выберите район' in e, e)
        check('focus goes to the list', await pg.evaluate("document.activeElement.name") == 'district', await pg.evaluate("document.activeElement.outerHTML.slice(0,80)"))
        await pg.click('label:has(input[value="voronezh/tsentralnyy"])'); await pg.wait_for_timeout(50)
        check('choosing clears the error', await err() == '', await err())
        await pg.click('[data-act="area-next"]'); await pg.wait_for_timeout(150)
        check('sign-up goes on to the child step', '#child' in pg.url, pg.url)

        print('Moscow: search in a long list')
        await seed(profile({'name': 'Москва', 'region': 'Москва', 'lat': 55.75, 'lon': 37.62}, 'Арбат', district='moskva/arbat'))
        await go('area')
        check('search field with a label', await pg.locator('label[for="district-q"]').count() == 1, 'no label')
        check('all 127 Moscow places listed', len(await labels()) == 128, len(await labels()))
        await pg.fill('#district-q', 'теплый'); await pg.wait_for_timeout(100)
        check('ё and е match: «теплый» finds «Тёплый Стан»', await labels() == ['Тёплый Стан', 'Весь город'], await labels())
        await pg.fill('#district-q', 'zzz'); await pg.wait_for_timeout(100)
        check('no match says so and keeps «Весь город»', await pg.is_visible('#district-none') and await labels() == ['Весь город'], await labels())
        await pg.click('[data-act="district-clear"]'); await pg.wait_for_timeout(100)
        check('«Очистить поиск» shows all again and returns to the field', len(await labels()) == 128 and await pg.input_value('#district-q') == '' and await pg.evaluate("document.activeElement.id") == 'district-q', (len(await labels()), await pg.evaluate("document.activeElement.id")))
        await pg.focus('#district-q'); await pg.keyboard.press('Tab')
        first = await pg.evaluate("document.activeElement.value")
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(50)
        moved = await pg.evaluate("[document.activeElement.value, document.activeElement.checked]")
        ring = await pg.evaluate("getComputedStyle(document.activeElement.closest('label')).outlineStyle")
        check('keyboard: Tab enters the list, arrows move and choose, the row shows a focus ring', first == 'moskva/arbat' and moved[1] and moved[0] != first and ring == 'solid', (first, moved, ring))

        print('City without a list')
        await seed(profile({'name': 'Тула', 'region': 'Тульская область', 'lat': 54.19, 'lon': 37.62}, '', district=None, onboarded=False, name=''))
        await go('area')
        check('only «Весь город»', await labels() == ['Весь город'], await labels())
        check('it is chosen already', await pg.is_checked('#district-all'), 'not checked')
        check('explains why', 'пока нет' in (await pg.inner_text('#district-field')).lower(), await pg.inner_text('#district-field'))
        await pg.click('[data-act="area-next"]'); await pg.wait_for_timeout(150)
        s = await st()
        check('whole city saved', s.get('district') == '' and s.get('area') == 'Весь город', (s.get('district'), s.get('area')))

        print('Whole city in an onboarded profile')
        await seed(profile({'name': 'Тула', 'region': 'Тульская область', 'lat': 54.19, 'lon': 37.62}, 'Весь город', district=''))
        await go('home')
        check('home says «Тула, весь город»', 'Тула, весь город' in await pg.inner_text('main'), (await pg.inner_text('main'))[:120])
        await go('moms'); await pg.click('[data-act="filters"]'); await pg.wait_for_timeout(150)
        check('filters have no «соседние районы» choice', await pg.locator('#f-area-lbl').count() == 0, 'shown')

        print('Old saves with free text')
        await seed(profile({'name': 'Екатеринбург', 'region': 'Свердловская область', 'lat': 56.84, 'lon': 60.61}, 'Академический'))
        await go('home')
        s = await st()
        check('text that matches a district becomes it', s.get('district') == 'ekaterinburg/akademicheskiy' and s.get('area') == 'Академический район', (s.get('district'), s.get('area')))
        check('and stays on home', '#home' in pg.url, pg.url)
        await seed(profile(VORONEZH, 'ЖК «Северный»'))
        await go('home')
        check('unknown text asks to pick from the list', '#area' in pg.url and 'из списка' in await pg.inner_text('main'), (pg.url, (await pg.inner_text('main'))[:160]))
        check('the forced choice cannot be skipped back to the profile', await pg.locator('.bar a[href="#profile"]').count() == 0 and await pg.locator('.bar a[href="#city"]').count() == 1, await pg.inner_html('.bar'))
        await go('walks')
        check('other screens send back to the district list', '#area' in pg.url, pg.url)
        await pg.click('label:has(input[value="voronezh/sovetskiy"])'); await pg.click('[data-act="area-next"]'); await pg.wait_for_timeout(150)
        check('after choosing, home again', '#home' in pg.url, pg.url)

        print('Profile and city change')
        await seed(profile(VORONEZH, 'Советский район', district='voronezh/sovetskiy'))
        await go('profile')
        row = pg.locator('a.row[href="#area"]')
        check('profile has a «Район» row with the district', await row.count() == 1 and 'Советский район' in await row.inner_text(), await row.count())
        check('old inline text editor is gone', await pg.locator('#where-input').count() == 0, 'still there')
        await go('city'); await pg.fill('#city-q', 'Казань'); await pg.wait_for_timeout(100)
        await pg.click('[data-act="pick-city"][data-name="Казань"]'); await pg.wait_for_timeout(200)
        s = await st()
        check('new city drops the old district', not s.get('district') and not s.get('area'), (s.get('district'), s.get('area')))
        check('and opens the district list of the new city', '#area' in pg.url and 'Вахитовский район' in await labels(), await labels())
        check('city is saved without its whole district list', 'districts' not in (s.get('city') or {}), list((s.get('city') or {}).keys()))

        print('Districts from the server when it runs')
        await pg.route('**/api/cities', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'cities': [
            {'id': 'tula', 'name': 'Тула', 'region': 'Тульская область', 'lat': 54.19, 'lon': 37.62,
             'districts': [{'id': 'tula/proletarskiy', 'name': 'Пролетарский район', 'kind': 'official'}, {'id': 'tula/kosaya-gora', 'name': 'Косая Гора', 'kind': 'local'}]}]}, ensure_ascii=False)))
        await seed(profile({'name': 'Тула', 'region': 'Тульская область', 'lat': 54.19, 'lon': 37.62}, '', district=None, onboarded=False, name=''))
        await go('area'); await pg.wait_for_timeout(300)
        names = await labels()
        check('list comes from the server', names == ['Пролетарский район', 'Косая Гора', 'Весь город'], names)
        check('OpenStreetMap credit under places from it', '© участники OpenStreetMap' in await pg.inner_text('main'), (await pg.inner_text('main'))[-200:])
        await pg.unroute('**/api/cities')
        await pg.route('**/api/cities', lambda r: r.fulfill(status=200, content_type='application/json', body='{"cities": "oops"}'))
        await go('area'); await pg.wait_for_timeout(300)
        check('a broken answer falls back to the built-in list', await labels() == ['Весь город'], await labels())
        await pg.unroute('**/api/cities')

        check('no page errors', not errs, errs)
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
