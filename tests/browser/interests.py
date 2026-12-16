"""Own interests in «Расскажите о себе»: add, limits, safety, matching by meaning. Usage: python3 -I interests.py"""
import asyncio, sys
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 375, 'height': 800})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:150]))

        async def go(h):
            global n; n += 1
            await pg.goto(f'{URL}?i={n}#{h}'); await pg.wait_for_timeout(250)
        st = lambda: pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
        err = lambda: pg.evaluate("(() => { const e = document.getElementById('own-err'); return e && !e.hidden ? e.innerText : ''; })()")

        async def add(text):
            if not await pg.locator('#own-int').count():
                await pg.click('[data-act="interest-new"]'); await pg.wait_for_timeout(100)
            await pg.fill('#own-int', text); await pg.click('[data-act="interest-add"]'); await pg.wait_for_timeout(150)

        await pg.goto(URL + '#welcome'); await pg.evaluate('localStorage.clear()')
        await go('home'); await go('about')  # an app link gives a new visitor the demo profile; then edit «О себе»
        check('button sits after the list', await pg.evaluate("(() => { const c = document.querySelector('#interests'); const last = c && c.lastElementChild; return !!last && last.dataset.act === 'interest-new'; })()"), 'not last')
        check('button reads «+ Свой интерес»', 'Свой интерес' in await pg.inner_text('[data-act="interest-new"]'), await pg.inner_text('[data-act="interest-new"]'))
        await pg.click('[data-act="interest-new"]'); await pg.wait_for_timeout(100)
        check('field has a visible label', await pg.evaluate("!!document.querySelector('label[for=\"own-int\"]') && document.querySelector('label[for=\"own-int\"]').offsetParent !== null"), 'no label')
        check('field takes at most 50 characters', await pg.evaluate("document.getElementById('own-int').maxLength") == 50, await pg.evaluate("document.getElementById('own-int').maxLength"))
        check('field gets focus', await pg.evaluate("document.activeElement.id") == 'own-int', await pg.evaluate("document.activeElement.id"))

        await add('')
        check('empty explains', 'Напишите интерес' in await err(), await err())
        for bad in ['мой канал t.me/mamaclub', 'пишите +7 912 345-67-89', 'сайт www.example.ru', 'инстаграм @mama_voronezh', 'звоните 89123456789', 'https://vk.com/club1']:
            await add(bad)
            e = await err()
            check(f'blocked: {bad}', 'ссылки' in e.lower() and 'телефон' in e.lower(), e)
        s = await st()
        check('nothing unsafe saved', not any(x for x in s['interests'] if any(k in x for k in ['t.me', '+7', 'www', '@', 'http', '8912'])), s['interests'])

        await add('Вязание спицами')
        s = await st()
        check('own interest added and selected', 'Вязание спицами' in s['interests'], s['interests'])
        check('error cleared after a good add', await err() == '', await err())
        chip = pg.locator('#interests .chip.own', has_text='Вязание спицами')
        check('own chip shows ticked, like the list', await chip.count() == 1 and await chip.get_attribute('aria-pressed') == 'true', await chip.count())

        await add('вязание  спицами')
        check('same text again explains', 'уже' in (await err()).lower(), await err())
        await add('кофе с собой')
        s = await st()
        check('a preset typed by hand selects the preset', 'Кофе с собой' in s['interests'] and sum(1 for x in s['interests'] if x.lower() == 'кофе с собой') == 1, s['interests'])

        for t in ['Скандинавская ходьба', 'Плавание', 'Настолки', 'Сад и огород']:
            await add(t)
        s = await st()
        own = [x for x in s['interests'] if x not in ['Долгие прогулки', 'Кофе с собой', 'Слинг', 'Спорт с коляской', 'Книги', 'Развивашки', 'Йога после родов', 'Готовка', 'Фото', 'Работа в декрете', 'Двойняшки', 'Особые дети']]
        check('five own interests kept', len(own) == 5, own)
        check('no add button after five', await pg.locator('[data-act="interest-new"]').count() == 0, 'still there')
        body = await pg.inner_text('#view')
        check('says why the button is gone', 'пять своих интересов' in body, body[-300:])

        # Tapping an own interest unticks it like any other interest: it stays on screen and can be ticked again.
        swim = '#interests .chip.own[data-v="Плавание"]'
        await pg.click(swim); await pg.wait_for_timeout(150)
        s = await st()
        check('tapping an own interest unticks it', 'Плавание' not in s['interests'], s['interests'])
        check('unticked own interest stays on screen', await pg.locator(swim).count() == 1 and await pg.get_attribute(swim, 'aria-pressed') == 'false', await pg.locator(swim).count())
        check('add button returns below five ticked', await pg.locator('[data-act="interest-new"]').count() == 1, 'missing')
        await pg.click(swim); await pg.wait_for_timeout(150)
        s = await st()
        check('tapping it again ticks it back', 'Плавание' in s['interests'] and await pg.get_attribute(swim, 'aria-pressed') == 'true', s['interests'])
        await pg.click(swim); await pg.wait_for_timeout(150)
        await go('profile'); await go('about')
        check('an unticked own interest is gone after leaving', await pg.locator(swim).count() == 0, await pg.locator(swim).count())
        s = await st()
        check('the other own interests stay', all(x in s['interests'] for x in ['Скандинавская ходьба', 'Настолки', 'Сад и огород']), s['interests'])

        # matching: same text, or the same meaning
        await pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.interests = ['Скандинавская ходьба', 'Йога для мам']; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
        await go('mom-anya')
        t = await pg.inner_text('#view')
        check('ходьба matches Долгие прогулки (Аня)', 'Общее с вами: долгие прогулки' in t, t[:600])
        await go('mom-marina')
        t = await pg.inner_text('#view')
        check('йога matches Йога после родов (Марина)', 'йога после родов' in t.split('Общее с вами:')[-1] if 'Общее с вами:' in t else False, t[:600])
        await go('mom-katya')
        t = await pg.inner_text('#view')
        check('no false match (Катя: развивашки, работа в декрете)', 'Общее с вами' not in t, t[:600])
        await go('moms')
        row = await pg.inner_text('#view a.row[href="#mom-anya"]')
        check('list row counts the shared interest', 'интерес' in row and 'Общее с вами' in row, row)

        # own interest text is shown as text
        await pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.interests = ['<img src=x id=pwn onerror=\"window.__x=1\">']; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
        for h in ['about', 'profile', 'moms', 'mom-anya']:
            await go(h)
            bad = await pg.evaluate("document.querySelectorAll('#pwn').length + (window.__x ? 1 : 0)")
            check(f'own interest stays text on #{h}', bad == 0, bad)

        check('no page errors', not errs, errs[:2])
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    sys.exit(1 if fails else 0)

asyncio.run(main())
