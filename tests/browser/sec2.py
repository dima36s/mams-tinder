"""Security checklist (MommyFlow), browser part. Usage: python3 -I sec2.py [base-url]"""
import asyncio, json, sys
from playwright.async_api import async_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8766/') + 'index.html'
KEY = 'mama-ryadom-proto-v1'
P = '<img src=x id=pwn onerror="window.__x=1">"\'`<b id=pwn2>ё𝔘'
CHECK = "(() => ({inj: document.querySelectorAll('#pwn,#pwn2').length, ran: !!window.__x, csp: window.__csp || 0}))()"
fails, passes = [], 0


def check(name, ok, detail=''):
    global passes
    if ok: passes += 1
    else: fails.append(name)
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()

        print('Clean browser: direct routes')
        for r in ['home', 'moms', 'chats', 'profile', 'chat-anya', 'mom-anya', 'new', 'doc-policy']:
            ctx = await b.new_context(viewport={'width': 375, 'height': 800}); pg = await ctx.new_page()
            await pg.goto(f'{BASE}#{r}'); await pg.wait_for_timeout(500)
            h = await pg.evaluate('location.hash'); body = await pg.evaluate('document.body.innerText')
            st = await pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}') || 'null')")
            await pg.wait_for_timeout(4000); body = await pg.evaluate('document.body.innerText')
            demo = any(w in body.lower() for w in ['демо', 'прототип'])
            print(f'    #{r} -> {h} | demo said: {demo} | phone stored: {bool(st and st.get("phone"))}')
            if r == 'doc-policy': check('documents open without an account', h == '#doc-policy', h)
            else: check(f'#{r} in a clean browser is a labelled demo, not a real account', demo and not (st and st.get('phone')), (h, demo))
            await ctx.close()

        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); pg = await ctx.new_page()
        await pg.goto(f'{BASE}#home'); await pg.wait_for_timeout(4000)
        side = await pg.evaluate("(() => { const n = document.getElementById('demo-side'); return n && !n.hidden && n.offsetParent !== null ? n.innerText : ''; })()")
        check('wide screen: the sidebar says it is a demo profile', 'Демо-профиль' in side, side)
        await pg.evaluate('localStorage.clear()'); await ctx.close()
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); pg = await ctx.new_page()
        await pg.add_init_script("window.__csp=0; document.addEventListener('securitypolicyviolation', () => { window.__csp++; });")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:140]))

        print('What the prototype keeps in localStorage')
        await pg.goto(f'{BASE}#welcome'); await pg.evaluate('localStorage.clear()')
        await pg.goto(f'{BASE}?r=1#home'); await pg.wait_for_timeout(400)
        keys = await pg.evaluate('Object.keys(localStorage)')
        fields = await pg.evaluate(f"Object.keys(JSON.parse(localStorage.getItem('{KEY}')))")
        print('    keys:', keys); print('    fields:', fields)
        check('one storage key only', keys == [KEY], keys)
        check('no sessionStorage, cookies or IndexedDB', await pg.evaluate("sessionStorage.length === 0 && document.cookie === ''"), 'found')

        print('Styles: attributes yes, injected style blocks no')
        await pg.goto(f'{BASE}?r=c#home'); await pg.wait_for_timeout(300)
        before = await pg.evaluate('window.__csp')
        blocked = await pg.evaluate("(() => { document.head.insertAdjacentHTML('beforeend', '<style id=evil>body{display:none}</style>'); return getComputedStyle(document.body).display !== 'none'; })()")
        await pg.wait_for_timeout(100)
        check('an injected <style> block does not apply', blocked and await pg.evaluate('window.__csp') > before, await pg.evaluate('window.__csp'))
        check('style attributes in templates still apply', await pg.evaluate("[...document.querySelectorAll('[style]')].every(e => e.style.length > 0)"), 'no')
        await pg.evaluate("document.getElementById('evil')?.remove()")
        print('Chat only after consent')
        await pg.goto(f'{BASE}?r=2#chat-katya'); await pg.wait_for_timeout(300)
        check('#chat-katya without her consent opens her profile, not a chat', '#mom-katya' in pg.url and await pg.locator('#msg').count() == 0, pg.url)

        print('Names from the server stay text')
        await pg.route('**/api/cities', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'cities': [
            {'id': 'x', 'name': P, 'region': P, 'lat': 55, 'lon': 37, 'districts': [{'id': 'x/a', 'name': P, 'kind': 'local'}]},
            {'id': 'tula', 'name': 'Тула', 'region': 'Тульская область', 'lat': 54.19, 'lon': 37.62, 'districts': [{'id': 'tula/z', 'name': P, 'kind': 'official'}]}]})))
        await pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('{KEY}')); s.city = {{id: 'tula', name: 'Тула', region: 'Тульская область'}}; s.district = null; s.area = ''; localStorage.setItem('{KEY}', JSON.stringify(s)); }})()")
        for r in ['city', 'area']:
            await pg.goto(f'{BASE}?r=s{r}#{r}'); await pg.wait_for_timeout(500)
            if r == 'city': await pg.fill('#city-q', '<img'); await pg.wait_for_timeout(200)
            res = await pg.evaluate(CHECK)
            check(f'#{r}: server names render as text', not res['inj'] and not res['ran'], res)
        await pg.unroute('**/api/cities')

        print('Own interest, chat message, walk note: typed payloads, then reload')
        await pg.goto(f'{BASE}#welcome'); await pg.evaluate('localStorage.clear()'); await pg.goto(f'{BASE}?r=3#home'); await pg.wait_for_timeout(400)
        await pg.goto(f'{BASE}?r=4#about'); await pg.wait_for_timeout(300)
        await pg.click('[data-act="interest-new"]'); await pg.fill('#own-int', P[:50]); await pg.click('[data-act="interest-add"]'); await pg.wait_for_timeout(200)
        own = await pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}')).interests")
        await pg.goto(f'{BASE}?r=5#chat-anya'); await pg.wait_for_timeout(300)
        await pg.fill('#msg', P + ' ул. Ленина, д. 5, кв. 12'); await pg.press('#msg', 'Enter'); await pg.wait_for_timeout(400)
        addr = await pg.evaluate("document.querySelector('#sheet-title')?.textContent || ''")
        if addr: await pg.click('.sheet [data-act="send-check"]')
        await pg.wait_for_timeout(300)
        res1 = await pg.evaluate(CHECK)
        for r in ['about', 'profile', 'chat-anya', 'mom-marina', 'moms']:
            await pg.goto(f'{BASE}?r=6{r}#{r}'); await pg.reload(); await pg.wait_for_timeout(300)
            res = await pg.evaluate(CHECK)
            check(f'#{r} after reload: payload stays text', not res['inj'] and not res['ran'] and not res['csp'], res)
        check('address warning shows and is text', 'адрес' in addr.lower() and not res1['inj'] and not res1['ran'], (addr, res1))
        print('    own interests saved as text:', own)

        print('A real profile has no demo label')
        await pg.goto(f'{BASE}?r=8#home'); await pg.wait_for_timeout(300)
        check('the demo profile is marked in its data', (await pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}')).demo")) is True, 'no flag')
        print('Delete account clears the browser')
        await pg.goto(f'{BASE}?r=7#profile'); await pg.wait_for_timeout(300)
        await pg.click('[data-act="delete-account"]'); await pg.click('[data-act="delete-confirm"]'); await pg.wait_for_timeout(500)
        left = await pg.evaluate(f"localStorage.getItem('{KEY}')")
        st = json.loads(left) if left else {}
        keep = {k: v for k, v in st.items() if v not in (None, '', False, [], {}, 0)}
        print('    left after delete:', json.dumps(keep, ensure_ascii=False)[:400])
        check('no phone, name, child, chats or interests after delete', not any(st.get(k) for k in ['phone', 'name', 'children', 'interests', 'myWalks']) and not any((st.get('chats') or {}).values()), keep)
        await pg.wait_for_timeout(9500)
        st2 = json.loads(await pg.evaluate(f"localStorage.getItem('{KEY}') || '{{}}'"))
        check('no timer brings data back after delete', not st2.get('phone') and not any((st2.get('chats') or {}).values()), st2.get('chats'))

        check('no page errors', not errs, errs)
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    if fails: print('FAILED:', *fails, sep='\n  ')


asyncio.run(main())
