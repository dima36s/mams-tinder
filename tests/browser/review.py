"""Owner review 16.12, second message: walking mark instead of the verified tick, no yellow, dates for today and
tomorrow, equal sign-up buttons, bigger profile text, hints from the profile return to it. Usage: python3 -I review.py"""
import asyncio, sys
from datetime import date
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


# Lamp yellow and its soft tint, as the browser reports them.
YELLOW = "(() => { const bad = ['rgb(255, 197, 49)', 'rgb(255, 244, 209)', 'rgb(201, 148, 0)']; const hits = [];" \
         " document.querySelectorAll('#view *, .sheet *, #view, .demo-bar').forEach(e => { const s = getComputedStyle(e);" \
         " for (const p of ['backgroundColor', 'borderTopColor', 'color', 'fill']) if (bad.includes(s[p]) && e.closest('.hero-art, .art') === null && s.display !== 'none' && (p !== 'borderTopColor' || parseFloat(s.borderTopWidth) > 0)) hits.push(e.className.baseVal ?? e.className); }); return hits.slice(0, 5); })()"


async def main():
    global n
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for w in [375, 1280]:
            pg = await b.new_page(viewport={'width': w, 'height': 900})
            errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:150]))

            async def go(h, wait=350):
                global n; n += 1
                await pg.goto(f'{URL}?r={n}#{h}'); await pg.wait_for_timeout(wait)
            await pg.goto(URL + '#welcome'); await pg.evaluate('localStorage.clear()')
            print(f'-- {w}px')

            # «Поблизости»: everyone is verified, so no tick; walking moms get a green mark next to the name.
            await go('moms')
            ticks = await pg.locator('#view .row .ok').count()
            check('no verified tick in the moms list', ticks == 0, ticks)
            rows = await pg.evaluate("[...document.querySelectorAll('#moms-results a.row')].map(r => ({ name: r.querySelector('h3').innerText, mark: !!r.querySelector('h3 .walk-mark'), live: !!r.querySelector('.live-line') }))")
            check('walking moms have a mark next to the name', rows and all(r['mark'] == r['live'] for r in rows) and any(r['mark'] for r in rows), rows[:4])
            label = await pg.evaluate("document.querySelector('#moms-results h3 .walk-mark')?.getAttribute('aria-label') || ''")
            check('the mark says what it means', label == 'Гуляет сейчас', label)
            check('no yellow on «Поблизости»', not await pg.evaluate(YELLOW), await pg.evaluate(YELLOW))
            await pg.click('[data-act="mview"][data-v="scheme"]'); await pg.wait_for_timeout(250)
            check('no yellow on the scheme', not await pg.evaluate(YELLOW), await pg.evaluate(YELLOW))
            await pg.click('[data-act="mview"][data-v="list"]'); await pg.wait_for_timeout(150)

            await go('mom-anya')
            check('no verified tick on a mom profile', await pg.locator('#view .ok').count() == 0, await pg.locator('#view .ok').count())
            check('no yellow on a walking mom profile', not await pg.evaluate(YELLOW), await pg.evaluate(YELLOW))
            await go('chat-anya')
            check('no verified tick in a chat', await pg.locator('#view .ok').count() == 0, 'tick')

            # A walk of my own: the status, the home row and the start sheet stay green, not yellow.
            await go('home')
            await pg.click('[data-act="status"]'); await pg.wait_for_timeout(200)
            check('no yellow in the status sheet', not await pg.evaluate(YELLOW), await pg.evaluate(YELLOW))
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
            await pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.walking = {{ zone: 'park', pin: null, detail: '', until: Date.now() + 3600000, note: '' }}; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
            for h in ['home', 'moms', 'profile']:
                await go(h)
                check(f'no yellow while walking on #{h}', not await pg.evaluate(YELLOW), await pg.evaluate(YELLOW))
            check('no yellow demo bar', not await pg.evaluate(YELLOW), 'demo bar')

            # Dates for today and tomorrow too.
            t = date.today()
            await go('walks')
            days = await pg.evaluate("[...document.querySelectorAll('#view p.day')].map(e => e.innerText)")
            check('«Сегодня» carries the date', f'Сегодня, {t.day} {MONTHS[t.month - 1]}' in days, days[:3])
            check('every day heading has a date', days and all(any(m in d for m in MONTHS) for d in days), days)
            # Sign up and cancel are the same size.
            sizes = await pg.evaluate("[...document.querySelectorAll('[data-act=\"go-walk\"]')].map(b => { const r = b.getBoundingClientRect(); return [b.innerText, Math.round(r.width), Math.round(r.height)]; })")
            texts = {s[0] for s in sizes}
            check('both kinds of button are on the page', {'Записаться', 'Отменить запись'} <= texts, texts)
            check('«Записаться» and «Отменить запись» are one size', len({(s[1], s[2]) for s in sizes}) == 1, sizes)
            await go('new-walk')
            chips = await pg.evaluate("[...document.querySelectorAll('#nw-day .chip')].map(e => e.innerText)")
            check('new walk: today and tomorrow chips carry dates', len(chips) == 4 and chips[0].startswith('Сегодня, ') and chips[1].startswith('Завтра, ') and all(any(c.isdigit() for c in x) for x in chips), chips)

            # The profile reads a step larger.
            await go('profile')
            fs = await pg.evaluate("(() => { const r = document.querySelector('.settings .group .row'); const f = e => parseFloat(getComputedStyle(e).fontSize); return [f(r.querySelector('h3')), f(r.querySelector('p')), f(document.querySelector('.settings h2.sec'))]; })()")
            check('profile rows: title above 16 px, note at least 16 px', fs[0] > 16 and fs[1] >= 16, fs)
            check('profile section headings stay larger than rows', fs[2] > fs[0], fs)

            # Hints opened from the profile come back to the profile.
            await pg.click('[data-act="intro-again"]'); await pg.wait_for_timeout(300)
            check('hints open over the profile', await pg.evaluate('location.hash') == '#profile' and await pg.locator('.sheet').count() == 1, await pg.evaluate('location.hash'))
            for _ in range(3):
                await pg.click('.sheet [data-act="intro-next"]'); await pg.wait_for_timeout(200)
            check('after the last hint we are still on the profile', await pg.evaluate('location.hash') == '#profile' and await pg.locator('.sheet').count() == 0, await pg.evaluate('location.hash'))
            check('focus is back on «Как пользоваться приложением»', await pg.evaluate("document.activeElement?.dataset.act") == 'intro-again', await pg.evaluate("document.activeElement?.outerHTML.slice(0, 80)"))
            await pg.click('[data-act="intro-again"]'); await pg.wait_for_timeout(300)
            await pg.click('.sheet [data-act="intro-skip"]'); await pg.wait_for_timeout(200)
            check('skipping the hints also stays on the profile', await pg.evaluate('location.hash') == '#profile', await pg.evaluate('location.hash'))
            s = await pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")
            check('section hints are shown again', s.get('tips') == {}, s.get('tips'))

            check('no page errors', not errs, errs[:2])
            await pg.close()
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    sys.exit(1 if fails else 0)

asyncio.run(main())
