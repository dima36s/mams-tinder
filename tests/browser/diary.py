"""«Дневник малыша»: sleep, feeding and diapers on the mom's phone, tied to walks.
The browser clock is fixed and moved by the test. Usage: python3 -I diary.py (static server on 8766)."""
import asyncio, json
from datetime import datetime, timedelta, timezone
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY, DKEY = 'mama-ryadom-proto-v1', 'mf-diary'
MSK = timezone(timedelta(hours=3))
START = datetime(2026, 12, 23, 8, 0, tzinfo=MSK)
MIN = 60_000
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


STATE = {'onboarded': True, 'signedIn': True, 'consentAt': '2026-12-01', 'verified': True, 'verifyBy': 'gos', 'verifiedAt': '2026-12-01',
         'introSeen': True, 'name': 'Оля', 'phone': '9123456789', 'interests': ['Книги'], 'times': ['Днём'],
         'city': {'id': 'voronezh', 'name': 'Воронеж', 'region': 'Воронежская область', 'lat': 51.67, 'lon': 39.18}, 'area': 'Советский район', 'district': 'voronezh/sovetskiy',
         'children': [{'y': 2026, 'm': 6, 'sex': 'boy'}, {'y': 2024, 'm': 12, 'sex': 'girl'}],
         'tips': {'home': True, 'moms': True, 'walks': True, 'chats': True, 'diary': True}}


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Europe/Moscow')
        pg = await ctx.new_page()
        await pg.clock.install(time=START)
        await pg.route('**/data/places/*', lambda r: r.fulfill(status=404, body=''))
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))

        async def go(h):
            global n; n += 1
            await pg.goto(f'{URL}?dz={n}#{h}'); await pg.wait_for_timeout(300)
        async def act(sel, wait=250):
            await pg.click(sel); await pg.wait_for_timeout(wait)
        async def later(minutes):
            await pg.clock.run_for(int(minutes * MIN)); await pg.wait_for_timeout(150)
        text = lambda sel: pg.evaluate(f"document.querySelector('{sel}')?.innerText || ''")
        sheet = lambda: text('.sheet')
        diary = lambda: pg.evaluate(f"JSON.parse(localStorage.getItem('{DKEY}') || 'null')")
        st = lambda: pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
        feed = lambda: pg.evaluate("[...document.querySelectorAll('#dz-feed [data-act=\"dz-edit\"]')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")

        await pg.goto(URL + '#welcome')
        await pg.evaluate(f"localStorage.clear(); localStorage.setItem('{KEY}', JSON.stringify({json.dumps(STATE, ensure_ascii=False)}))")

        print('Home leads to the diary')
        await go('home')
        row = pg.locator('a.row[href="#diary"]')
        check('a «Дневник малыша» row on Главная', await row.count() == 1 and 'Дневник малыша' in await row.inner_text(), await text('main'))
        await row.click(); await pg.wait_for_timeout(300)
        check('the diary opens', (await pg.evaluate('location.hash')) == '#diary' and 'Дневник малыша' in await text('h1'), await text('h1'))
        check('it says the records stay on this phone', 'только на этом телефоне' in await text('main'), (await text('main'))[:300])
        chips = await pg.evaluate("[...document.querySelectorAll('[data-act=\"dz-kid\"]')].map(c => [c.innerText.trim(), c.getAttribute('aria-pressed')])")
        check('one chip per child, by age, the first chosen, no names', chips == [['Сын, 6 мес', 'true'], ['Дочка, 2 года', 'false']], chips)
        check('an empty day says what to tap', 'Записей за этот день пока нет' in await text('#dz-feed'), await text('#dz-feed'))

        print('Sleep: a tap to start, the timer runs, a tap to stop')
        await act('[data-act="dz-sleep"]')
        check('«Спит» right away', 'Спит' in await text('#dz-now'), await text('#dz-now'))
        await later(40)
        check('after 40 minutes: «Спит 40 мин»', 'Спит 40 мин' in await text('#dz-now'), await text('#dz-now'))
        await act('[data-act="dz-wake"]')
        check('the sleep is in the day: 08:00–08:40, 40 мин', any('Сон' in r and '08:00–08:40' in r and '40 мин' in r for r in await feed()), await feed())
        now = await text('#dz-now')
        check('awake, with the usual window for 6 months', 'Не спит' in now and 'обычно 2–3 ч' in now, now)
        check('…and a walk hint while there is time before the next sleep', 'Хорошее время для прогулки' in now, now)

        print('Breastfeeding: sides, a switch, the last side remembered')
        await later(10)
        await act('[data-act="dz-feed"]')
        sh = await sheet()
        check('the feeding sheet: left, right, bottle', all(t in sh for t in ('Левая грудь', 'Правая грудь', 'Бутылочка')), sh)
        await act('.sheet [data-act="dz-breast"][data-side="L"]')
        check('«Кормит: левая грудь»', 'Кормит: левая грудь' in await text('#dz-now'), await text('#dz-now'))
        await later(8)
        await act('[data-act="dz-switch"]')
        check('switched to the right', 'Кормит: правая грудь' in await text('#dz-now'), await text('#dz-now'))
        await later(6)
        await act('[data-act="dz-stop"]')
        check('the feed: left 8 мин, right 6 мин', any('Грудь' in r and 'левая 8 мин' in r and 'правая 6 мин' in r for r in await feed()), await feed())
        await act('[data-act="dz-feed"]')
        check('next time the sheet says the last side was the right one', 'В прошлый раз — правая' in await sheet(), await sheet())

        print('Bottle: millilitres, milk or formula, checked')
        await act('.sheet [data-act="dz-bottle"]')
        await pg.fill('#dz-ml', '600'); await pg.press('#dz-ml', 'Tab'); await pg.wait_for_timeout(150)
        check('600 ml is flagged when leaving the field', 'от 1 до 500 мл' in await sheet() and await pg.get_attribute('#dz-ml', 'aria-invalid') == 'true', await sheet())
        await pg.fill('#dz-ml', '0'); await act('.sheet [data-act="dz-bottle-save"]')
        check('0 ml is refused with how to fix it', 'от 1 до 500 мл' in await sheet(), await sheet())
        await pg.fill('#dz-ml', '120'); await pg.click('.sheet label:has-text("Смесь")')
        await act('.sheet [data-act="dz-bottle-save"]')
        check('the feed: Бутылочка 120 мл, смесь', any('Бутылочка' in r and '120 мл' in r and 'смесь' in r for r in await feed()), await feed())

        await act('#dz-feed [data-act="dz-edit"][data-kind="breast"]')
        await pg.fill('#dz-left', ''); await pg.press('#dz-left', 'Tab'); await pg.wait_for_timeout(150)
        check('empty minutes of a side are not an error (they are 0)', await pg.get_attribute('#dz-left', 'aria-invalid') != 'true', await sheet())
        await act('.sheet [data-act="close-sheet"]')

        print('Diaper: one tap in the sheet')
        await act('[data-act="dz-diaper"]')
        await act('.sheet [data-act="dz-diaper-log"][data-v="wet"]')
        check('the feed: Подгузник мокрый', any('Подгузник' in r and 'мокрый' in r for r in await feed()), await feed())
        tot = await text('#dz-totals')
        check('the day\'s total: sleep, two feeds, 120 мл, one diaper', all(t in tot for t in ('Сон 40 мин', '2 кормления', '120 мл', '1 подгузник')), tot)

        print('Starting a sleep while breastfeeding closes the feed')
        await act('[data-act="dz-feed"]'); await act('.sheet [data-act="dz-breast"][data-side="R"]')
        await later(5)
        await act('[data-act="dz-sleep"]')
        d = await diary()
        running_feed = [e for e in d['entries'] if e['kind'] == 'breast' and any(s.get('end') is None for s in e['sides'])]
        check('no feed left running, the sleep runs', not running_feed and 'Спит' in await text('#dz-now'), d['entries'][-2:])
        await act('[data-act="dz-wake"]')

        print('Editing: a sleep across midnight, a time she forgot to stop')
        await act('#dz-feed [data-act="dz-edit"][data-kind="sleep"] >> nth=0')
        check('the entry sheet has start and end', await pg.locator('.sheet #dz-start').count() == 1 and await pg.locator('.sheet #dz-end').count() == 1, await sheet())
        await pg.fill('#dz-start', '23:30'); await pg.fill('#dz-end', '06:10')
        await act('.sheet [data-act="dz-save"]')
        rows = await feed()
        check('the night sleep: 23:30–06:10, 6 ч 40 мин', any('23:30–06:10' in r and '6 ч 40 мин' in r for r in rows), rows)
        check('today counts the part after midnight', 'Сон 6 ч 50 мин' in await text('#dz-totals'), await text('#dz-totals'))
        await act('[data-act="dz-day"][data-v="1"]')
        check('yesterday counts the 30 minutes before midnight', 'Сон 30 мин' in await text('#dz-totals'), await text('#dz-totals'))
        await act('[data-act="dz-day"][data-v="0"]')
        await act('#dz-feed [data-act="dz-edit"][data-kind="sleep"] >> nth=0')
        await pg.fill('#dz-end', '23:00'); await act('.sheet [data-act="dz-save"]')
        check('an end later than now is refused', 'позже, чем сейчас' in await sheet(), await sheet())
        await act('.sheet [data-act="close-sheet"]')

        print('Deleting asks first and names the entry')
        await act('#dz-feed [data-act="dz-edit"][data-kind="diaper"]')
        await act('.sheet [data-act="dz-del"]')
        check('«Удалить запись «Подгузник, …»?»', 'Удалить запись «Подгузник, мокрый' in await sheet(), await sheet())
        await act('.sheet [data-act="dz-del-confirm"]')
        check('the diaper is gone', not any('Подгузник' in r for r in await feed()), await feed())

        print('The second child has her own day')
        await act('[data-act="dz-kid"][data-v="1"]')
        check('her day is empty', 'Записей за этот день пока нет' in await text('#dz-feed'), await text('#dz-feed'))
        await act('[data-act="dz-sleep"]'); await later(3); await act('[data-act="dz-wake"]')
        check('…with the usual window for 2 years (5,5–7 ч, as in the design)', 'обычно 5,5–7 ч' in await text('#dz-now'), await text('#dz-now'))
        await act('[data-act="dz-kid"][data-v="0"]')
        check('the son\'s day is unchanged', any('Бутылочка' in r for r in await feed()), await feed())

        print('A sleep during «Гуляю сейчас» is a sleep on the walk')
        until = int((await pg.evaluate('Date.now()'))) + 60 * MIN
        await pg.evaluate(f"() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.walking = {{ zone: 'park', until: {until} }}; s.visibility = 'now'; localStorage.setItem('{KEY}', JSON.stringify(s)); }}")
        await go('diary')
        await act('[data-act="dz-sleep"]'); await later(20); await act('[data-act="dz-wake"]')
        check('the feed says «Сон на прогулке»', any('Сон на прогулке' in r for r in await feed()), await feed())
        check('no walk hint while she is walking', 'Хорошее время для прогулки' not in await text('#dz-now'), await text('#dz-now'))

        print('Home shows the baby\'s now')
        await go('home')
        line = await pg.locator('a.row[href="#diary"]').inner_text()
        check('«Не спит …» on Главная', 'Не спит' in line, line)

        print('Storage: only the phone, kept on sign-out')
        s = await st(); d = await diary()
        check('records live in their own key, not in the profile', 'diary' not in s and len(d['entries']) >= 5, list(s.keys())[:5])
        for w in (375, 1280):
            await pg.set_viewport_size({'width': w, 'height': 820}); await go('diary')
            check(f'no sideways scroll at {w}', await pg.evaluate('document.documentElement.scrollWidth') <= w)
        await pg.set_viewport_size({'width': 375, 'height': 812}); await pg.wait_for_timeout(400)  # the app redraws on a width change
        await pg.evaluate("() => document.querySelector('[data-act=\"dz-kid\"]').focus()")
        await later(1)
        fa = await pg.evaluate("document.activeElement?.dataset?.act || document.activeElement?.outerHTML?.slice(0, 120)")
        check('a live redraw keeps the focus', fa == 'dz-kid', fa)

        check('no page errors', not errs, errs)
        await b.close()
    print(f'{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', fails)

if __name__ == '__main__':
    asyncio.run(main())
