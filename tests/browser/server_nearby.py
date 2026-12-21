"""«Рядом» on our server: moms of one district see each other, «Гуляю сейчас» arrives without a reload,
a block works both ways at once, a report with a block hides her. Needs the server in development mode (port 8787).
Usage: python3 -I server_nearby.py"""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from server_lib import Checks, Phone, phone

check = Checks()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        a, m, o, e = [await Phone.open(b) for _ in range(4)]
        print('Four moms sign up: two in Советский, one in Центральный, one in Moscow')
        await a.sign_up(phone(40, 1), 'Аня')
        await m.sign_up(phone(40, 2), 'Мария')
        await o.sign_up(phone(40, 3), 'Ольга', district='Центральный')
        await e.sign_up(phone(40, 4), 'Ирина', city='Москва', district='Арбат')
        check('all four finished the profile', all(x.id for x in (a, m, o, e)), [x.id for x in (a, m, o, e)])

        print('They see each other')
        await m.go('moms')
        rows = await m.mom_ids()
        names = await m.text()
        check('Мария sees Аня in «Поблизости», no demo moms', a.id in rows and 'Катя' not in names and 'Марина' not in names, rows)
        check('…not the mom from Moscow, not the neighbouring district by default', e.id not in rows and o.id not in rows, rows)
        await e.go('moms')
        rows = await e.mom_ids()
        check('the mom from Moscow sees none of them', not any(x.id in rows for x in (a, m, o)), rows)
        await m.go(f'mom-{a.id}')
        t = await m.text()
        check('her profile: name, the child\'s age range, since when', 'Аня' in t and 'Сын, 6–12 мес' in t and 'с декабря' in t, t[:300])
        check('…not the exact month of the child', '8 мес' not in t, t[:300])

        print('«Гуляю сейчас» arrives without a reload')
        await m.go('moms')
        await a.go('moms'); await a.pg.click('[data-act="mview"][data-v="scheme"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.live button[data-act="start-walk"]'); await a.pg.wait_for_timeout(400)
        await a.pg.fill('#walk-note', 'иду к горке'); await a.pg.click('.sheet [data-act="confirm-walk"]'); await a.pg.wait_for_timeout(500)
        mine = await a.api('walking')
        check('the walk is on the server', mine['body']['mine'] and mine['body']['mine']['note'] == 'иду к горке', mine)
        await m.pg.wait_for_timeout(1500)
        t = await m.text()
        check('Мария sees «Гуляет сейчас» next to Аня without reloading', 'Гуляет сейчас' in t and 'Аня' in t, t[:400])
        await m.pg.click('[data-act="mview"][data-v="scheme"]'); await m.pg.wait_for_timeout(400)
        counts = await m.pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => b.getAttribute('aria-label'))")
        check('…and a count on the scheme', any('гуляет 1 мама' in c for c in counts), counts)
        await m.pg.click('[data-act="mview"][data-v="list"]'); await m.pg.wait_for_timeout(300)
        await a.go('moms'); await a.pg.click('.live button[data-act="stop-walk"]'); await a.pg.wait_for_timeout(600)
        if await a.pg.locator('.sheet [data-act="stop-walk"]').count(): await a.pg.click('.sheet [data-act="stop-walk"]'); await a.pg.wait_for_timeout(600)
        await m.pg.wait_for_timeout(1500)
        check('the walk ends for Мария too', 'Гуляет сейчас' not in await m.text(), (await m.text())[:300])

        print('A block works both ways at once')
        await a.go(f'mom-{m.id}'); await a.pg.click('[data-act="mom-menu"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.sheet [data-act="block"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.sheet [data-act="block-confirm"]'); await a.pg.wait_for_timeout(800)
        check('Аня no longer sees Мария', m.id not in await a.mom_ids(), await a.mom_ids())
        await m.pg.wait_for_timeout(1200)
        check('Мария no longer sees Аня, without reloading', a.id not in await m.mom_ids(), await m.mom_ids())
        await a.go('moms'); await a.pg.click('[data-act="mview"][data-v="list"]'); await a.pg.wait_for_timeout(300)
        await a.go('profile'); await a.pg.click('[data-act="unblock"]'); await a.pg.wait_for_timeout(800)
        await m.pg.wait_for_timeout(1200)
        check('unblocking brings them back', a.id in await m.mom_ids(), await m.mom_ids())

        print('A report with a block')
        await m.go(f'mom-{a.id}'); await m.pg.click('[data-act="mom-menu"]'); await m.pg.wait_for_timeout(300)
        await m.pg.click('.sheet [data-act="report"]'); await m.pg.wait_for_timeout(300)
        await m.pg.click('.sheet [data-act="draft"][data-k="reason"] >> nth=0'); await m.pg.click('.sheet [data-act="send-report"]'); await m.pg.wait_for_timeout(900)
        rows = await m.mom_ids()
        check('the report is sent and Аня is hidden', 'Жалоба отправлена' in await m.toast() and a.id not in rows, (await m.toast(), rows))
        blocks = await m.api('blocks')
        check('…blocked on the server', [x['id'] for x in blocks['body']['blocked']] == [a.id], blocks)

        print('Deleting the account')
        await m.go('profile'); await m.pg.click('[data-act="unblock"]'); await m.pg.wait_for_timeout(600)
        await o.go('moms'); await o.pg.click('[data-act="filters"]'); await o.pg.wait_for_timeout(300)
        await o.pg.click('.sheet [data-act="f-wide"][data-v="1"]'); await o.pg.wait_for_timeout(300)
        await o.pg.click('.sheet [data-act="close-sheet"]:not(.backdrop)'); await o.pg.wait_for_timeout(300)
        rows = await o.mom_ids()
        check('Ольга (Центральный) sees the Советский moms with «шире района»', a.id in rows and m.id in rows, rows)
        await a.go('profile'); await a.pg.click('[data-act="delete-account"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.sheet [data-act="delete-confirm"]'); await a.pg.wait_for_timeout(1000)
        await o.pg.wait_for_timeout(1200)
        check('a deleted mom disappears for others without a reload', a.id not in await o.mom_ids(), await o.mom_ids())

        for x in (a, m, o, e):
            check('no page errors', not x.errs, x.errs)
        await b.close()
    check.report()


asyncio.run(main())
