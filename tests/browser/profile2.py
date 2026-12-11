"""Profile «О вас», name from verification, phone change, join opens the chat, live scheme with own places.
Usage: python3 -I profile2.py [section ...]"""
import asyncio, json, sys
from playwright.async_api import async_playwright

URL = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
fails, passes, n = [], 0, 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


class T:
    def __init__(self, pg): self.pg = pg
    async def go(self, h):
        global n; n += 1
        await self.pg.goto(f'{URL}?p={n}#{h}'); await self.pg.wait_for_timeout(300)
    async def demo(self, **over):
        await self.pg.goto(URL + '#welcome'); await self.pg.evaluate('localStorage.clear()')
        await self.go('home')
        if over: await self.patch(**over)
    async def patch(self, **over):
        await self.pg.evaluate(f"o => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); Object.assign(s, o); localStorage.setItem('{KEY}', JSON.stringify(s)); }}", over)
    async def st(self): return await self.pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}') || 'null')")
    async def sheet(self): return await self.pg.evaluate("document.querySelector('.sheet')?.innerText || ''")
    async def hash(self): return await self.pg.evaluate('location.hash')
    async def toast(self): return await self.pg.evaluate("document.querySelector('.toast')?.innerText || ''")


async def profile(t):
    print('profile: «О вас» first, name from verification')
    await t.demo(name='Оля')
    await t.go('profile')
    first = await t.pg.evaluate("document.querySelector('.settings h2.sec')?.id")
    check('«О вас» is the first section', first == 'set-about' and 'О вас' in await t.pg.inner_text('#set-about'), first)
    grp = t.pg.locator('#set-about + .group')
    names = await grp.evaluate("g => [...g.querySelectorAll('.row h3')].map(h => h.textContent.trim())")
    check('rows: Имя, Ребёнок, Интересы и время прогулок', names == ['Имя', 'Ребёнок', 'Интересы и время прогулок'], names)
    check('child row opens #child', await grp.locator('a.row[href="#child"]').count() == 1, 'no link')
    check('interests row opens #about', await grp.locator('a.row[href="#about"]').count() == 1, 'no link')
    await grp.locator('[data-act="name-info"]').click(); await t.pg.wait_for_timeout(200)
    sh = await t.sheet()
    check('name row explains where the name comes from', 'Госуслуг' in sh and 'заново' in sh, sh[:200])
    await t.pg.click('.sheet [data-act="reverify"]'); await t.pg.wait_for_timeout(300)
    check('re-verification shows the services', '#verify' in t.pg.url and await t.pg.locator('[data-act="verify-start"][data-id="sber"]').count() == 1, t.pg.url)
    await t.pg.click('[data-act="verify-start"][data-id="sber"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('.sheet [data-act="provider-allow"]'); await t.pg.wait_for_timeout(1700)
    s = await t.st()
    check('after re-verification the name comes from the service', s.get('name') == 'Ирина' and s.get('verifyBy') == 'sber' and '#profile' in t.pg.url, (s.get('name'), s.get('verifyBy'), t.pg.url))
    await t.go('about')
    check('#about has no name field, shows the name as text', await t.pg.locator('#name').count() == 0 and 'Ирина' in await t.pg.inner_text('main'), await t.pg.locator('#name').count())
    await t.pg.click('[data-act="about-next"]'); await t.pg.wait_for_timeout(200)
    check('saving #about works without a name field', '#profile' in t.pg.url, t.pg.url)


async def phone(t):
    print('phone: change and add')
    await t.demo(phone='9123456789', verifyBy='sber')
    await t.go('profile')
    row = t.pg.locator('#set-account + .group a.row[href="#phone"]')
    check('phone row opens the change page', await row.count() == 1 and '89' in await row.inner_text(), await row.count())
    await row.click(); await t.pg.wait_for_timeout(250)
    check('change page has a way back to the profile', await t.pg.locator('.bar a[href="#profile"]').count() == 1, 'no cancel')
    await t.pg.fill('#phone', '912 345-67-89'); await t.pg.click('[data-act="phone-send"]'); await t.pg.wait_for_timeout(150)
    err = await t.pg.inner_text('#phone-err') if await t.pg.is_visible('#phone-err') else ''
    check('the current number is refused', 'текущий' in err, err)
    await t.pg.fill('#phone', '900 111-22-33'); await t.pg.click('[data-act="phone-send"]'); await t.pg.wait_for_timeout(200)
    check('a new number asks for its SMS code', '#code' in t.pg.url, t.pg.url)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(250)
    s = await t.st()
    check('number changed, back in the profile', s.get('phone') == '9001112233' and '#profile' in t.pg.url and 'изменён' in await t.toast(), (s.get('phone'), t.pg.url))
    # Госуслуги account without a phone can add one, then sign in by it
    await t.demo()
    await t.go('profile')
    row = t.pg.locator('#set-account + .group a.row[href="#phone"]')
    check('Госуслуги account: «Добавить номер»', 'Добавить' in await row.inner_text(), await row.inner_text())
    await row.click(); await t.pg.wait_for_timeout(200)
    await t.pg.fill('#phone', '900 111-22-33'); await t.pg.click('[data-act="phone-send"]'); await t.pg.wait_for_timeout(200)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(250)
    check('number added', (await t.st()).get('phone') == '9001112233', (await t.st()).get('phone'))
    await t.pg.click('[data-act="logout"]'); await t.pg.wait_for_timeout(200)
    await t.go('login'); await t.pg.fill('#phone', '900 111-22-33'); await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(200)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(250)
    check('then signs in by that number', '#home' in t.pg.url and (await t.st()).get('signedIn'), t.pg.url)
    await t.pg.goto(URL + '#welcome'); await t.pg.evaluate('localStorage.clear()'); await t.go('phone')
    check('#phone without an account does not open', '#phone' not in t.pg.url, t.pg.url)


async def join(t):
    print('join opens the chat with a draft')
    await t.demo()
    before = len((await t.st())['chats'].get('anya', []))
    await t.go('mom-anya')
    await t.pg.click('[data-act="join-now"]'); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('«Присоединиться» opens the chat', '#chat-anya' in t.pg.url, t.pg.url)
    check('the message waits in the field', 'буду минут через 10' in await t.pg.input_value('#msg'), await t.pg.input_value('#msg'))
    check('nothing is sent by itself', len(s['chats'].get('anya', [])) == before and 'anya' not in s.get('joined', []), (len(s['chats'].get('anya', [])), s.get('joined')))
    await t.pg.press('#msg', 'Enter'); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('sending it means she is going', len(s['chats']['anya']) == before + 1 and s['chats']['anya'][-1]['text'].startswith('Иду к вам') and 'anya' in s['joined'], (len(s['chats']['anya']), s.get('joined')))


async def hits(t):
    return await t.pg.evaluate("[...document.querySelectorAll('#zone-map .zone-hit')].map(b => b.getAttribute('aria-label'))")


async def tap_map(t, sel, vx, vy):
    await t.pg.locator(sel).evaluate("e => e.scrollIntoView({ block: 'center' })"); await t.pg.wait_for_timeout(100)
    box = await t.pg.locator(sel).bounding_box()
    await t.pg.mouse.click(box['x'] + box['width'] * vx / 360, box['y'] + box['height'] * vy / 290)
    await t.pg.wait_for_timeout(250)


async def scheme(t):
    print('scheme: zones open, places are added on it')
    await t.demo(momsView='scheme')
    await t.go('moms')
    h = await hits(t)
    check('every zone is a button, the mom-added one and the yard too', len(h) == 6 and any('Парк у пруда' in x for x in h) and any('Сквер у ДК' in x for x in h), h)
    check('zone buttons say how many walk there', any('Парк у пруда' in x and 'гуляют 2 мамы' in x for x in h), h)
    check('one mom: «гуляет 1 мама»', any(x.startswith('Двор:') and 'гуляет 1 мама' in x for x in h), h)
    await t.pg.click('#zone-map .zone-hit[data-id="park"]'); await t.pg.wait_for_timeout(250)
    sh = await t.sheet()
    check('zone sheet: who walks there now', 'Парк у пруда' in sh and 'Аня' in sh and await t.pg.locator('.sheet a[href="#mom-anya"]').count() == 1, sh[:200])
    check('zone sheet: walk here and show as a list', await t.pg.locator('.sheet [data-act="zone-walk"]').count() == 1 and await t.pg.locator('.sheet [data-act="zone-list"]').count() == 1, 'no buttons')
    await t.pg.click('.sheet [data-act="zone-list"]'); await t.pg.wait_for_timeout(250)
    s = await t.st()
    check('«Показать списком» filters the list by the place', s['momsView'] == 'list' and s['filters']['zones'] == ['park'] and await t.pg.locator('#moms-list').count() == 1, (s['momsView'], s['filters']['zones']))
    await t.patch(momsView='scheme', filters={'wide': False, 'ages': [], 'interests': [], 'zones': [], 'times': [], 'q': ''}); await t.go('moms')
    await tap_map(t, '#zone-map svg', 335, 272)
    check('tap on an empty spot opens «Новое место» with a mark', 'Новое место' in await t.sheet() and await t.pg.locator('.sheet #place-pin').count() == 1, (await t.sheet())[:120])
    await t.pg.fill('#place-name', 'ул. Ленина, д. 5'); await t.pg.click('.sheet [data-act="place-add"]'); await t.pg.wait_for_timeout(150)
    err = await t.pg.inner_text('#place-err') if await t.pg.is_visible('#place-err') else ''
    check('an address is refused', 'адрес' in err, err)
    await t.pg.fill('#place-name', 'Площадка у фонтана'); await t.pg.wait_for_timeout(50)
    check('typing clears the error', not await t.pg.is_visible('#place-err'), 'still shown')
    await t.pg.click('.sheet [data-act="place-add"]'); await t.pg.wait_for_timeout(250)
    s = await t.st()
    check('the place is added and shown on the scheme', len(s.get('places', [])) == 1 and any('Площадка у фонтана' in x for x in await hits(t)), (s.get('places'), await hits(t)))
    await tap_map(t, '#zone-map svg', 128, 196)
    await t.pg.fill('#place-name', 'сквер у дк'); await t.pg.click('.sheet [data-act="place-add"]'); await t.pg.wait_for_timeout(250)
    check('the same name picks the existing place', len((await t.st()).get('places', [])) == 1 and 'уже есть' in await t.toast(), ((await t.st()).get('places'), await t.toast()))
    await t.pg.click('[data-act="filters"]'); await t.pg.wait_for_timeout(200)
    check('filters say the place is chosen on the scheme', 'схем' in await t.sheet() and await t.pg.locator('#f-zones-lbl + .chips .chip').count() == 0, (await t.sheet())[:300])
    await t.pg.click('.sheet [data-act="close-sheet"]:not(.backdrop)'); await t.pg.wait_for_timeout(200)

    print('scheme: a point in «Место встречи» becomes a place')
    await t.pg.click('[data-act="start-walk"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('.sheet [data-act="pick-place"]'); await t.pg.wait_for_timeout(200)
    await tap_map(t, '#pl-map svg', 120, 270)
    await t.pg.click('.sheet [data-act="pl-name"]'); await t.pg.wait_for_timeout(200)
    check('«Назвать и добавить» opens «Новое место» with the point', 'Новое место' in await t.sheet() and await t.pg.locator('.sheet #place-pin').count() == 1, (await t.sheet())[:100])
    await t.pg.fill('#place-name', 'Лавочки у горки'); await t.pg.click('.sheet [data-act="place-add"]'); await t.pg.wait_for_timeout(250)
    check('back in the picker with the new place chosen', 'Лавочки у горки' in await t.pg.inner_text('#pl-sel'), await t.pg.inner_text('#pl-sel') if await t.pg.locator('#pl-sel').count() else (await t.sheet())[:80])
    await t.pg.click('.sheet [data-act="pl-done"]'); await t.pg.wait_for_timeout(250)
    check('«Гуляю сейчас» shows it as the meeting place', 'Гуляю сейчас' in await t.sheet() and 'Лавочки у горки' in await t.pg.inner_text('.sheet [data-act="pick-place"]'), (await t.sheet())[:160])
    await t.pg.click('.sheet [data-act="pick-place"]'); await t.pg.wait_for_timeout(200)
    await tap_map(t, '#pl-map svg', 40, 20)
    await t.pg.click('.sheet [data-act="pl-name"]'); await t.pg.wait_for_timeout(200)
    await t.pg.fill('#place-name', 'Сухой фонтан'); await t.pg.click('.sheet [data-act="place-add"]'); await t.pg.wait_for_timeout(250)
    await tap_map(t, '#pl-map svg', 150, 20)
    check('three own places at most: a point can no longer be added', await t.pg.locator('.sheet [data-act="pl-name"]').count() == 0 and 'максимум' in await t.sheet(), (await t.sheet())[-300:])
    await t.pg.click('.sheet [data-act="pl-cancel"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('.sheet [data-act="close-sheet"]:not(.backdrop)'); await t.pg.wait_for_timeout(200)

    print('scheme: own and mom-added places')
    await t.go('moms')
    check('places stay after reload', len(await hits(t)) == 9, await hits(t))
    own = (await t.st())['places'][0]['id']
    await t.pg.click(f'#zone-map .zone-hit[data-id="{own}"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('.sheet [data-act="place-delete"]'); await t.pg.wait_for_timeout(200)
    check('delete asks first, with the place named', 'Удалить место «Площадка у фонтана»?' in await t.sheet(), (await t.sheet())[:120])
    await t.pg.click('.sheet [data-act="place-delete-confirm"]'); await t.pg.wait_for_timeout(250)
    check('own place deleted', len((await t.st())['places']) == 2 and len(await hits(t)) == 8, len(await hits(t)))
    await t.pg.click('#zone-map .zone-hit[data-id="dk"]'); await t.pg.wait_for_timeout(200)
    check('a mom-added place says who added it', 'добавила' in await t.sheet(), (await t.sheet())[:160])
    await t.pg.click('.sheet [data-act="place-report"]'); await t.pg.wait_for_timeout(250)
    check('report hides the place', len(await hits(t)) == 7 and 'Спасибо' in await t.toast(), (len(await hits(t)), await t.toast()))


async def bottom(t):
    print('bottom of the screen on phones')
    await t.demo(); await t.go('moms')
    sh = await t.pg.evaluate("getComputedStyle(document.getElementById('tabbar')).boxShadow")
    check('tab bar covers the strip under it', sh != 'none' and 'px' in sh, sh)


SECTIONS = {'profile': profile, 'phone': phone, 'join': join, 'scheme': scheme, 'bottom': bottom}


async def main():
    names = sys.argv[1:] or list(SECTIONS)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for name in names:
            pg = await b.new_page(viewport={'width': 375, 'height': 812})
            await pg.route('**/data/places/*', lambda r: r.fulfill(status=404, body=''))  # the example places: no district file
            errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            try: await SECTIONS[name](T(pg))
            except Exception as e: check(f'{name} ran to the end', False, str(e)[:200])
            check(f'{name}: no page errors', not errs, errs)
            await pg.close()
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
