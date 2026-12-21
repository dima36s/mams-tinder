"""The prototype on our server: sign-in, consent, verification and the profile live on the server, not in the browser.
Two moms on two «phones» (browser contexts) of one server. Needs the server in development mode:
  MF_DEV=1 DATABASE_URL=postgres://… bun server/src/main.ts      (port 8787)
Usage: python3 -I server_auth.py"""
import asyncio, random
from playwright.async_api import async_playwright

BASE = 'http://127.0.0.1:8787/index.html'
KEY = 'mama-ryadom-proto-v1'
fails, passes, n = [], 0, 0
RUN = random.randint(100, 999)  # numbers of this run, so the test can run again on the same database


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {str(detail)[:300]}'))


def phone(i):
    return f'93{RUN}{i:05d}'


class Phone:
    """One phone: its own browser context, so its own cookies and localStorage."""
    def __init__(self, ctx, pg):
        self.ctx, self.pg, self.errs = ctx, pg, []
        pg.on('pageerror', lambda e: self.errs.append(str(e)[:200]))

    async def go(self, h, wait=700):
        global n; n += 1
        await self.pg.goto(BASE.replace('index.html', f'index.html?v={n}') + '#' + h); await self.pg.wait_for_timeout(wait)

    async def hash(self): return await self.pg.evaluate('location.hash')
    async def text(self): return await self.pg.evaluate("document.querySelector('#view').innerText")
    async def toast(self): return await self.pg.evaluate("document.querySelector('#toast-root')?.innerText || ''")
    async def local(self): return await self.pg.evaluate(f"localStorage.getItem('{KEY}') || ''")
    async def me(self):
        return await self.pg.evaluate("fetch('api/me').then(r => r.ok ? r.json() : r.status)")

    async def sign_in(self, number):
        await self.go('login')
        await self.pg.fill('#phone', number); await self.pg.click('[data-act="login-send"]'); await self.pg.wait_for_timeout(500)
        hint = await self.pg.inner_text('#sms-hint')
        code = ''.join(c for c in hint.split('код —')[-1] if c.isdigit())[:4]
        await self.pg.fill('#sms', code); await self.pg.click('[data-act="code-check"]'); await self.pg.wait_for_timeout(600)
        return hint, code

    async def consent(self):
        await self.pg.check('#consent-ok'); await self.pg.click('[data-act="consent-next"]'); await self.pg.wait_for_timeout(500)

    async def verify(self, name, vid='sber', case=None):
        await self.pg.click(f'[data-act="verify-start"][data-id="{vid}"]'); await self.pg.wait_for_timeout(300)
        await self.pg.fill('#prov-name', name)
        if case: await self.pg.click(f'.sheet [data-act="provider-demo"][data-case="{case}"]')
        else: await self.pg.click('.sheet [data-act="provider-allow"]')
        await self.pg.wait_for_timeout(900)

    async def profile(self, district='Советский'):
        await self.pg.fill('#city-q', 'Воронеж'); await self.pg.wait_for_timeout(300)
        await self.pg.click('#city-list button'); await self.pg.wait_for_timeout(400)
        await self.pg.click(f'#district-list label:has-text("{district}")'); await self.pg.click('[data-act="area-next"]'); await self.pg.wait_for_timeout(600)
        await self.pg.select_option('#kid-a-0', '8'); await self.pg.click('[data-act="kid-sex"][data-v="boy"]')
        await self.pg.click('[data-act="child-next"]'); await self.pg.wait_for_timeout(600)
        await self.pg.click('#interests [data-act="interest"] >> nth=0'); await self.pg.click('[data-act="about-next"]'); await self.pg.wait_for_timeout(800)
        for _ in range(3):
            if await self.pg.locator('[data-act="intro-next"]').count(): await self.pg.click('[data-act="intro-next"]'); await self.pg.wait_for_timeout(150)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        async def new_phone():
            ctx = await b.new_context(viewport={'width': 375, 'height': 812})
            return Phone(ctx, await ctx.new_page())

        print('Sign-up of mom A on her phone')
        a = await new_phone()
        hint, code = await a.sign_in(phone(1))
        check('the development code is shown instead of a real SMS', 'Режим разработки' in hint and len(code) == 4, hint)
        check('after the code: the consent screen', await a.hash() == '#consent', await a.hash())
        await a.consent()
        check('then verification', await a.hash() == '#verify', await a.hash())
        await a.verify('Аня')
        check('verified: the city step', await a.hash() == '#city', (await a.hash(), await a.toast()))
        await a.profile()
        me = await a.me()
        check('the server keeps her profile', isinstance(me, dict) and me['me']['onboarded'] and me['me']['name'] == 'Аня' and me['me']['district'] == 'voronezh/sovetskiy'
              and me['me']['children'][0].get('sex') == 'boy' and me['me']['interests'], me)

        print('Her profile is on the server, not only in this browser')
        await a.pg.evaluate(f"localStorage.removeItem('{KEY}')")
        await a.go('profile')
        t = await a.text()
        check('after the browser forgets everything, the profile comes back from the server', 'Аня' in t and 'Советский' in t, t[:300])
        a2 = await new_phone()
        await a2.go('login'); await a2.pg.fill('#phone', phone(1)); await a2.pg.click('[data-act="login-send"]'); await a2.pg.wait_for_timeout(500)
        err = await a2.pg.inner_text('#phone-err')
        check('a second code within a minute: «too often», told on the field', 'Слишком часто' in err, err)
        await asyncio.sleep(61)
        await a2.sign_in(phone(1))
        check('signing in on another phone opens her finished profile', await a2.hash() == '#home', await a2.hash())
        await a2.go('profile')
        check('…with her name and district', 'Аня' in await a2.text() and 'Советский' in await a2.text(), (await a2.text())[:300])

        print('A wrong code, a refusal')
        c = await new_phone()
        await c.go('login'); await c.pg.fill('#phone', phone(3)); await c.pg.click('[data-act="login-send"]'); await c.pg.wait_for_timeout(500)
        await c.pg.fill('#sms', '0000' if '0000' not in await c.pg.inner_text('#sms-hint') else '1111'); await c.pg.click('[data-act="code-check"]'); await c.pg.wait_for_timeout(500)
        err = await c.pg.inner_text('#sms-err')
        check('a wrong code is told on the field', 'Код не подошёл' in err, err)
        hint = await c.pg.inner_text('#sms-hint'); code = ''.join(ch for ch in hint.split('код —')[-1] if ch.isdigit())[:4]
        await c.pg.fill('#sms', code); await c.pg.click('[data-act="code-check"]'); await c.pg.wait_for_timeout(600)
        await c.consent(); await c.verify('Пётр', case='male')
        check('not a woman: the refusal screen', await c.hash() == '#refused', await c.hash())
        check('…and the account is gone from the server', await c.me() == 401, await c.me())
        check('…and from the browser', 'Пётр' not in await c.local() and phone(3) not in await c.local(), await c.local())

        print('Mom B, then signing out and deleting')
        bb = await new_phone()
        await bb.sign_in(phone(2)); await bb.consent(); await bb.verify('Мария', vid='tid'); await bb.profile('Центральный')
        me = await bb.me()
        check('mom B has her own account and name', me['me']['name'] == 'Мария' and me['me']['id'] != (await a.me())['me']['id'], me)
        await a.go('profile'); await a.pg.click('[data-act="logout"]'); await a.pg.wait_for_timeout(600)
        check('signing out: back to the start', await a.hash() == '#welcome', await a.hash())
        check('…the session is over on the server', await a.me() == 401, await a.me())
        check('…and the browser no longer holds her name', 'Аня' not in await a.local(), (await a.local())[:200])
        check('the other phone of mom A stays signed in', isinstance(await a2.me(), dict), await a2.me())
        await bb.go('profile'); await bb.pg.click('[data-act="delete-account"]'); await bb.pg.wait_for_timeout(300)
        await bb.pg.click('.sheet [data-act="delete-confirm"]'); await bb.pg.wait_for_timeout(700)
        check('deleting: back to the start, the account is gone', await bb.hash() == '#welcome' and await bb.me() == 401, (await bb.hash(), await bb.me()))
        await asyncio.sleep(61)
        await bb.sign_in(phone(2))
        check('the same number again is a new account: consent first', await bb.hash() == '#consent', await bb.hash())

        print('Госуслуги sign-in')
        g = await new_phone()
        await g.go('login'); await g.pg.click('[data-act="login-gos"]'); await g.pg.wait_for_timeout(400)
        await g.consent()
        await g.pg.fill('#prov-name', 'Ольга'); await g.pg.click('.sheet [data-act="provider-allow"]'); await g.pg.wait_for_timeout(900)
        check('Госуслуги: verified at once, the city step with a suggestion', await g.hash() == '#city' and 'Воронеж' in await g.text(), (await g.hash(), (await g.text())[:200]))
        check('…signed in on the server, without a phone number', (await g.me())['me']['phone'] is None, await g.me())

        for ph in (a, a2, c, bb, g):
            check('no page errors', not ph.errs, ph.errs)
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
