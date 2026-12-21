"""Shared steps for the tests of the prototype on our server (MF_DEV=1, port 8787): a «phone» per browser context."""
import random

BASE = 'http://127.0.0.1:8787/index.html'
KEY = 'mama-ryadom-proto-v1'
RUN = random.randint(100, 999)  # numbers of this run, so the tests can run again on the same database
_n = [0]


def phone(prefix, i):
    return f'9{prefix}{RUN}{i:04d}'


class Checks:
    def __init__(self):
        self.fails, self.passes = [], 0

    def __call__(self, name, ok, detail=''):
        if ok: self.passes += 1
        else: self.fails.append(name)
        print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {str(detail)[:300]}'))

    def report(self):
        print(f'\n{self.passes} passed, {len(self.fails)} failed')
        if self.fails: print('FAILED:', *self.fails, sep='\n  ')


class Phone:
    """One phone: its own browser context, so its own cookies and localStorage."""
    def __init__(self, ctx, pg):
        self.ctx, self.pg, self.errs = ctx, pg, []
        pg.on('pageerror', lambda e: self.errs.append(str(e)[:200]))

    @classmethod
    async def open(cls, browser, width=375):
        ctx = await browser.new_context(viewport={'width': width, 'height': 812})
        return cls(ctx, await ctx.new_page())

    async def go(self, h, wait=900):
        _n[0] += 1
        await self.pg.goto(BASE.replace('index.html', f'index.html?v={_n[0]}') + '#' + h); await self.pg.wait_for_timeout(wait)

    async def hash(self): return await self.pg.evaluate('location.hash')
    async def text(self, sel='#view'): return await self.pg.evaluate(f"(document.querySelector('{sel}')||document.body).innerText")
    async def sheet(self): return await self.pg.evaluate("document.querySelector('.sheet')?.innerText || ''")
    async def toast(self): return await self.pg.evaluate("document.querySelector('#toast-root')?.innerText || ''")
    async def api(self, path, method='GET', body=None):
        return await self.pg.evaluate("""([p, m, b]) => fetch('api/' + p, { method: m, headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined })
          .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))""", [path, method, body])

    async def sign_up(self, number, name, district='Советский', city='Воронеж', vid='sber'):
        """Sign-in by phone, consent, verification with this name, city, district, a child of 8 months, finish."""
        await self.go('login')
        await self.pg.fill('#phone', number); await self.pg.click('[data-act="login-send"]'); await self.pg.wait_for_timeout(500)
        hint = await self.pg.inner_text('#sms-hint')
        code = ''.join(c for c in hint.split('код —')[-1] if c.isdigit())[:4]
        await self.pg.fill('#sms', code); await self.pg.click('[data-act="code-check"]'); await self.pg.wait_for_timeout(600)
        await self.pg.check('#consent-ok'); await self.pg.click('[data-act="consent-next"]'); await self.pg.wait_for_timeout(500)
        await self.pg.click(f'[data-act="verify-start"][data-id="{vid}"]'); await self.pg.wait_for_timeout(300)
        await self.pg.fill('#prov-name', name); await self.pg.click('.sheet [data-act="provider-allow"]'); await self.pg.wait_for_timeout(900)
        await self.pg.fill('#city-q', city); await self.pg.wait_for_timeout(300)
        await self.pg.click('#city-list button'); await self.pg.wait_for_timeout(400)
        await self.pg.click(f'#district-list label:has-text("{district}")'); await self.pg.click('[data-act="area-next"]'); await self.pg.wait_for_timeout(700)
        await self.pg.select_option('#kid-a-0', '8'); await self.pg.click('[data-act="kid-sex"][data-v="boy"]')
        await self.pg.click('[data-act="child-next"]'); await self.pg.wait_for_timeout(600)
        await self.pg.click('#interests [data-act="interest"] >> nth=0'); await self.pg.click('[data-act="about-next"]'); await self.pg.wait_for_timeout(1200)
        for _ in range(3):
            if await self.pg.locator('[data-act="intro-next"]').count(): await self.pg.click('[data-act="intro-next"]'); await self.pg.wait_for_timeout(150)
        me = await self.api('me')
        self.id = me['body']['me']['id'] if me['status'] == 200 else None
        return me

    async def mom_ids(self):
        """Ids of the moms listed in «Поблизости» (names can repeat between runs on one database; ids cannot)."""
        return await self.pg.evaluate("[...document.querySelectorAll('#moms-list a.row')].map(r => r.getAttribute('href').replace('#mom-', ''))")
