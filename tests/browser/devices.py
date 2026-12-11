import asyncio, sys
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8766/index.html'
ROUTES = ['welcome', 'area', 'verify', 'home', 'moms', 'walks', 'new-walk', 'chats', 'chat-anya', 'mom-katya', 'checklist', 'profile']
DEVS = ['Galaxy S8', 'Pixel 7', 'iPhone SE', 'iPhone 15 Pro Max', 'Pixel 7 landscape', 'iPhone 15 landscape', 'iPad Mini']
CHECK = """(scale) => {
  const out = {overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: [], cut: []};
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden], details:not([open]) > :not(summary)'); };
  document.querySelectorAll('a[href], button, summary, input, [role=switch]').forEach(el => {
    if (!vis(el) || el.closest('.land-links, .msg, .row h3 a.name-link') ) return;
    const r = el.getBoundingClientRect();
    if (r.height < 47.5 && !el.matches('.chip-x')) out.small.push((el.textContent.trim() || el.getAttribute('aria-label') || el.tagName).slice(0, 22) + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  document.querySelectorAll('.tab, .btn, .chip, .fchip, h1, .status-btn').forEach(el => { if (vis(el) && el.scrollWidth > el.clientWidth + 1) out.cut.push(el.textContent.trim().slice(0, 24)); });
  return out;
}"""
async def main():
    scale = float(sys.argv[1]) if len(sys.argv) > 1 else 1
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for d in DEVS:
            ctx = await b.new_context(**p.devices[d], locale='ru-RU', bypass_csp=scale != 1); pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:120]))
            await pg.goto(URL + '#home'); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(200)
            if scale != 1: await pg.add_style_tag(content=f'html{{font-size:{scale*100}%}}')
            for r in ROUTES:
                await pg.evaluate(f"location.hash='#{r}'"); await pg.wait_for_timeout(120)
                if scale != 1: await pg.add_style_tag(content=f'html{{font-size:{scale*100}%}}')
                res = await pg.evaluate(CHECK, scale)
                bad = {k: v for k, v in res.items() if v and v != 0}
                if bad: print(f'{d} {r}:', bad)
            await pg.screenshot(path=f'/tmp/dev-{d.replace(" ", "_")}-{scale}.png')
            if errs: print(d, 'ERR', errs)
            await ctx.close()
        await b.close()
    print('done', scale)
asyncio.run(main())
