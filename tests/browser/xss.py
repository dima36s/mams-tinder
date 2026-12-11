import asyncio, json
from playwright.async_api import async_playwright
BASE = 'http://127.0.0.1:8766/index.html'
P = '<img src=x id=pwn onerror="window.__x=1">"\'><b id=pwn2>'
CHECK = "(() => ({inj: document.querySelectorAll('#pwn,#pwn2').length, ran: !!window.__x, csp: window.__csp || 0}))()"
ROUTES = ['welcome','login','consent','doc-policy','city','area','child','about','verify','home','moms','walks','new','chats','chat-anya','chat-g-w2','checklist','profile','mom-anya','mom-marina','mom-katya']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:140]))
        await pg.add_init_script("window.__csp=0; document.addEventListener('securitypolicyviolation', () => { window.__csp++; });")
        await pg.goto(BASE + '#welcome'); await pg.evaluate('localStorage.clear()')
        await pg.goto(BASE + '#home'); await pg.wait_for_timeout(300)
        # A. tampered saved state: payload in every user-content string
        await pg.evaluate("""P => { const k='mama-ryadom-proto-v1'; const s = JSON.parse(localStorage.getItem(k));
          s.name=P; s.area=P; s.city.name=P; s.city.region=P; s.kids=[P]; s.interests=[P]; s.times=[P];
          for (const c of Object.values(s.chats)) for (const m of c) { m.text=P; m.t=P; }
          s.requestsIn.forEach(r => { r.text=P; r.t=P; }); s.filters.q=P;
          s.requestsOut = {katya: {text: P, t: P}};
          localStorage.setItem(k, JSON.stringify(s)); }""", P)
        res = {}
        for r in ROUTES:
            await pg.goto(BASE + '#' + r); await pg.reload(); await pg.wait_for_timeout(250)
            res[r] = await pg.evaluate(CHECK)
        bad = {k: v for k, v in res.items() if v['inj'] or v['ran'] or v['csp']}
        print('A tampered state, routes checked:', len(res), '| injected/ran/csp on:', bad or 'none')
        # B. live typing into every input
        await pg.goto(BASE + '#welcome'); await pg.evaluate('localStorage.clear()'); await pg.goto(BASE + '#home'); await pg.wait_for_timeout(300)
        steps = []
        async def typed(route, sel, after=None):
            await pg.goto(BASE + '#' + route); await pg.wait_for_timeout(200)
            if not await pg.locator(sel).count(): steps.append((route, sel, 'no field')); return
            await pg.fill(sel, P)
            if after: await after()
            await pg.wait_for_timeout(300)
            steps.append((route, sel, await pg.evaluate(CHECK)))
        await typed('chat-anya', '#msg', lambda: pg.keyboard.press('Enter'))
        await typed('moms', '#moms-q')
        await typed('city', '#city-q')
        await typed('login', '#phone', lambda: pg.click('[data-act="login-send"]'))
        await typed('area', '#area', lambda: pg.click('[data-act="area-next"]'))
        await typed('about', '#name', lambda: pg.click('[data-act="about-next"]'))
        await pg.goto(BASE + '#mom-katya'); await pg.wait_for_timeout(200)
        if await pg.locator('[data-act="req-open"]').count():
            await pg.click('[data-act="req-open"]'); await pg.wait_for_timeout(150)
            if await pg.locator('#req-text').count():
                await pg.fill('#req-text', P); await pg.click('[data-act="req-send"]'); await pg.wait_for_timeout(300)
                steps.append(('mom-katya', '#req-text', await pg.evaluate(CHECK)))
        await pg.goto(BASE + '#new-walk'); await pg.wait_for_timeout(250)
        for sel in ['#nw-title', '#where-input', '#walk-note']:
            if await pg.locator(sel).count(): await pg.fill(sel, P)
        await pg.wait_for_timeout(200)
        steps.append(('new-walk', 'title/where/note', await pg.evaluate(CHECK)))
        pub = pg.locator('[data-act="publish"], [data-act="walk-publish"], [data-act="nw-publish"]')
        if await pub.count(): await pub.first.click(); await pg.wait_for_timeout(300); steps.append(('new-walk', 'published', await pg.evaluate(CHECK)))
        for route in ['home', 'walks', 'profile', 'chats', 'moms']:
            await pg.goto(BASE + '#' + route); await pg.wait_for_timeout(200); steps.append((route, 'after typing', await pg.evaluate(CHECK)))
        for s in steps: print('B', s)
        # C. hash with Object.prototype names
        for h in ['constructor-%D0%A1%D1%82%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B0', 'constructor-&#x412;&#x430;&#x448; &#x430;&#x43A;&#x43A;&#x430;&#x443;&#x43D;&#x442; &#x437;&#x430;&#x431;&#x43B;&#x43E;&#x43A;&#x438;&#x440;&#x43E;&#x432;&#x430;&#x43D;', '__proto__', 'valueOf', 'hasOwnProperty-x', 'toString', 'constructor-<b>x</b>']:
            errs.clear(); await pg.goto(BASE + '#' + h); await pg.reload(); await pg.wait_for_timeout(250)
            txt = await pg.evaluate("document.getElementById('view')?.innerText.slice(0,80) || document.querySelector('main')?.innerText.slice(0,80)")
            print('C #%s -> hash=%s | view text=%r | errors=%s' % (h[:30], (await pg.evaluate('location.hash'))[:40], txt, errs[:1]))
        print('page errors total:', len(errs))
        await b.close()
asyncio.run(main())
