"""New name MommyFlow, the logo, and the section «Поблизости». Usage: python3 -I brand.py [base-url]"""
import asyncio, json, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8766/'
KEY = 'mama-ryadom-proto-v1'
fails, passes = [], 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


OLD = ['Мама рядом', 'Мамы рядом', 'Мам рядом']


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 375, 'height': 800}, has_touch=True, is_mobile=True)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:150]))
        await pg.goto(BASE + 'index.html#welcome'); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(300)
        check('page title', await pg.title() == 'Прототип MommyFlow', await pg.title())
        meta = await pg.evaluate("Object.fromEntries([...document.querySelectorAll('meta[property^=og], meta[name=apple-mobile-web-app-title]')].map(m => [m.getAttribute('property') || m.name, m.content]))")
        check('share and home-screen names', meta.get('og:site_name') == 'MommyFlow' and meta.get('apple-mobile-web-app-title') == 'MommyFlow' and 'MommyFlow' in meta.get('og:title', ''), meta)
        man = await (await pg.request.get(BASE + 'manifest.webmanifest')).json()
        check('manifest names', man['name'].startswith('MommyFlow') and man['short_name'] == 'MommyFlow', (man['name'], man['short_name']))
        icon = await pg.evaluate("document.querySelector('link[rel=icon]').getAttribute('href')")
        check('favicon is the logo file and it exists', icon == 'icons/favicon.svg' and (await pg.request.get(BASE + icon)).ok, icon)
        for f in ['icons/logo.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png']:
            check(f'{f} is there', (await pg.request.get(BASE + f)).ok, f)
        check('the logo symbol is in the page once', await pg.evaluate("document.querySelectorAll('symbol#logo').length") == 1, 'missing')

        check('welcome shows the logo above the name', await pg.evaluate("(() => { const l = document.querySelector('.welcome .logo-hero'), h = document.querySelector('.welcome h1'); return !!l && !!h && h.textContent.trim() === 'MommyFlow' && l.getBoundingClientRect().bottom <= h.getBoundingClientRect().top + 1 && l.getBoundingClientRect().width >= 56; })()"), 'no hero logo')

        async def text(): return await pg.evaluate('document.body.innerText')
        await pg.goto(BASE + 'index.html?b=1#home'); await pg.wait_for_timeout(300)  # demo profile
        for route in ['home', 'moms', 'walks', 'chats', 'profile', 'mom-anya', 'verify']:
            await pg.goto(BASE + f'index.html?b={route}#{route}'); await pg.wait_for_timeout(250)
            t = await text()
            check(f'no old name on #{route}', not any(o in t for o in OLD), [o for o in OLD if o in t])
        await pg.goto(BASE + 'index.html?b=m#moms'); await pg.wait_for_timeout(250)
        check('the section is called «Поблизости»', await pg.inner_text('main h1') == 'Поблизости', await pg.inner_text('main h1'))
        tab = pg.locator('#tabbar a[href="#moms"]')
        check('bottom tab: short «Рядом» on screen, «Поблизости» for screen readers', (await tab.inner_text()).strip() == 'Рядом' and await tab.get_attribute('aria-label') == 'Поблизости', (await tab.inner_text(), await tab.get_attribute('aria-label')))
        for w in (375, 360, 320):
            await pg.set_viewport_size({'width': w, 'height': 700}); await pg.wait_for_timeout(150)
            fit = await pg.evaluate("(() => { const s = document.querySelector('#tabbar a[href=\"#moms\"] .tl'); if (!s) return [1, 0, 0]; return [s.scrollWidth, s.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth]; })()")
            check(f'tab label fits at {w}px', fit[0] <= fit[1] + 1 and fit[2] == 0, fit)

        wide = await b.new_page(viewport={'width': 1280, 'height': 860})
        await wide.goto(BASE + 'index.html#welcome'); await wide.evaluate('localStorage.clear()')
        await wide.goto(BASE + 'index.html?w=1#welcome'); await wide.wait_for_timeout(300)
        t = await wide.evaluate('document.body.innerText')
        check('landing has the new name and no old one', 'MommyFlow' in t and not any(o in t for o in OLD), [o for o in OLD if o in t])
        await wide.goto(BASE + 'index.html?w=2#home'); await wide.wait_for_timeout(300)
        brand = await wide.evaluate("(() => { const a = document.querySelector('#side .brand'); const l = a.querySelector('svg.logo use'), svg = a.querySelector('svg.logo'); const r = svg ? svg.getBoundingClientRect() : { width: 0, height: 0 }; return [a.textContent.trim(), l && l.getAttribute('href'), Math.round(r.width), Math.round(r.height)]; })()")
        check('sidebar brand: logo 28px and the name', brand == ['MommyFlow', '#logo', 28, 28], brand)
        nav = await wide.evaluate("document.querySelector('#side-nav a[href=\"#moms\"]').textContent.trim()")
        check('sidebar item reads «Поблизости»', nav == 'Поблизости', nav)

        check('no page errors', not errs, errs)
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
