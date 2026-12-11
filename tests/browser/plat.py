import asyncio
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8766/index.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # Android back closes sheets, and the history stays usable afterwards
        ctx = await b.new_context(**p.devices['Pixel 7']); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:150]))
        h = lambda: pg.evaluate('location.hash'); sheet = lambda: pg.evaluate("!!document.querySelector('.sheet')")
        await pg.goto(URL + '#home'); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(300)
        await pg.evaluate("location.hash='#moms'"); await pg.wait_for_timeout(200)
        await pg.click('[data-act="filters"]'); await pg.wait_for_timeout(150)
        await pg.go_back(); await pg.wait_for_timeout(250)
        print('back on filters: sheet', await sheet(), '| hash', await h(), '| focus', await pg.evaluate('document.activeElement.dataset.act'))
        await pg.click('[data-act="status"]'); await pg.click('.sheet [data-act="set-vis"][data-v="hidden"]'); await pg.wait_for_timeout(300)
        await pg.go_back(); await pg.wait_for_timeout(250)
        print('after choosing in a sheet, back goes to:', await h())
        await pg.evaluate("location.hash='#mom-katya'"); await pg.wait_for_timeout(200)
        await pg.click('[data-act="mom-menu"]'); await pg.click('.sheet [data-act="report"]'); await pg.click('.sheet .chip >> nth=0'); await pg.click('[data-act="send-report"]'); await pg.wait_for_timeout(400)
        print('report sent ->', await h(), '| back ->', end=' '); await pg.go_back(); await pg.wait_for_timeout(250); print(await h())
        await pg.evaluate("location.hash='#profile'"); await pg.wait_for_timeout(200)
        await pg.click('[data-act="delete-account"]'); await pg.click('[data-act="delete-confirm"]'); await pg.wait_for_timeout(400)
        print('delete account ->', await h())
        print('invite label on touch:', await pg.evaluate("location.hash='#moms'") or '', end='')
        await pg.wait_for_timeout(250); print(await pg.evaluate("document.querySelector('[data-act=invite]').textContent"))
        print('tap size on touch:', await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--tap')"), await pg.evaluate("Math.round(document.querySelector('[data-act=filters]').getBoundingClientRect().height)"))
        print('errors', errs)
        await ctx.close()
        await b.close()
asyncio.run(main())
