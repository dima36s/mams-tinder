"""Requests and chats on our server: Мария asks Аня, Аня accepts, they write in two windows without reloading;
an address is warned about and still sent; unread shows; a walk's chat opens for those who signed up; a block closes the chat.
Needs the server in development mode (port 8787). Usage: python3 -I server_chats.py"""
import asyncio, os, sys
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from server_lib import Checks, Phone, phone, RUN

check = Checks()


async def say(x, text):
    await x.pg.fill('#msg', text); await x.pg.press('#msg', 'Enter'); await x.pg.wait_for_timeout(700)


async def msgs(x):
    return await x.pg.evaluate("[...document.querySelectorAll('#msgs .msg')].map(m => m.innerText)")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        a, m = await Phone.open(b, 1280), await Phone.open(b)
        print('Two moms of Советский sign up')
        await a.sign_up(phone(60, 1), 'Аня')
        await m.sign_up(phone(60, 2), 'Мария')
        check('both finished the profile', a.id and m.id, [a.id, m.id])

        print('Мария asks Аня; Аня sees it without reloading and accepts')
        await a.go('chats')
        await m.go(f'mom-{a.id}')
        await m.pg.click(f'[data-act="req-open"][data-id="{a.id}"]'); await m.pg.wait_for_timeout(300)
        await m.pg.fill('#req-text', f'Привет! Погуляем? {RUN}'); await m.pg.click('.sheet [data-act="req-send"]'); await m.pg.wait_for_timeout(800)
        check('Мария sees her request as sent', await m.pg.locator(f'[data-act="req-cancel"][data-id="{a.id}"]').count() == 1, (await m.text())[:300])
        await a.pg.wait_for_timeout(1500)
        t = await a.text()
        check('Аня sees «Запросы на знакомство» with the text, no reload', 'Запросы на знакомство' in t and f'Погуляем? {RUN}' in t, t[:400])
        await a.pg.click(f'[data-act="req-accept"][data-id="{m.id}"]'); await a.pg.wait_for_timeout(800)
        check('Аня: «Теперь можно переписываться»', 'Теперь можно переписываться' in await a.toast(), await a.toast())
        await m.pg.wait_for_timeout(1500)
        check('Мария is told without reloading that Аня accepted', 'Аня приняла запрос' in await m.toast(), await m.toast())

        print('They write in two windows')
        await a.go(f'chat-{m.id}'); await m.go(f'chat-{a.id}')
        check('the chat starts with the request', any(f'Погуляем? {RUN}' in x for x in await msgs(a)), await msgs(a))
        await say(m, 'Завтра в 11 у пруда?')
        await a.pg.wait_for_timeout(1500)
        check('Аня gets the message without reloading', any('Завтра в 11 у пруда?' in x for x in await msgs(a)), await msgs(a))
        await say(a, 'Давай!')
        await m.pg.wait_for_timeout(1500)
        check('…and Мария gets the answer', any('Давай!' in x for x in await msgs(m)), await msgs(m))

        print('An address is warned about, then sent as is')
        await m.pg.fill('#msg', 'Заходи, кв. 5'); await m.pg.press('#msg', 'Enter'); await m.pg.wait_for_timeout(400)
        check('the warning «Похоже, это адрес»', 'Похоже, это адрес' in await m.sheet(), await m.sheet())
        await m.pg.click('.sheet [data-act="send-check"]'); await m.pg.wait_for_timeout(1500)
        check('sent anyway, Аня has it', any('кв. 5' in x for x in await msgs(a)), await msgs(a))

        print('Unread while she is elsewhere')
        await a.go('home')
        await say(m, 'Ты тут?')
        await a.go('chats'); await a.pg.wait_for_timeout(500)
        t = await a.pg.inner_text('#chat-list')
        check('Аня\'s list says «1 новое сообщение»', '1 новое сообщение' in t, t)
        await a.go(f'chat-{m.id}'); await a.pg.wait_for_timeout(800)
        await a.go('chats'); await a.pg.wait_for_timeout(500)
        check('…and it is read once she opened the chat', 'новое сообщение' not in await a.pg.inner_text('#chat-list'), await a.pg.inner_text('#chat-list'))

        print('A walk\'s chat')
        r = await a.api('walks', 'POST', {'at': (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(), 'title': f'Чат {RUN}', 'zone': 'w462551242', 'age': '6–12 мес'})
        wid = r['body']['walk']['id'] if r['status'] == 200 else None
        check('Аня created a walk', wid, r)
        await m.go('walks'); await m.pg.wait_for_timeout(300)
        await m.pg.click(f'[data-act="go-walk"][data-id="{wid}"]'); await m.pg.wait_for_timeout(1200)
        check('Мария signed up; the toast leads to the walk\'s chat', 'Открыть чат прогулки' in await m.toast(), await m.toast())
        await m.go(f'chat-g-{wid}')
        await say(m, 'Я приду!')
        await a.go(f'chat-g-{wid}'); await a.pg.wait_for_timeout(800)
        check('Аня sees it with Мария\'s name', any('Мария' in x and 'Я приду!' in x for x in await msgs(a)), await msgs(a))

        print('A block closes the chat at once')
        await m.go('chats')
        await a.go(f'chat-{m.id}'); await a.pg.click(f'[data-act="chat-menu"][data-id="{m.id}"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.sheet [data-act="block"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click('.sheet [data-act="block-confirm"]'); await a.pg.wait_for_timeout(800)
        await m.pg.wait_for_timeout(1500)
        rows = await m.pg.evaluate("[...document.querySelectorAll('#chat-list a.row')].map(r => r.getAttribute('href'))")
        check('Мария\'s list no longer has the chat with Аня', f'#chat-{a.id}' not in rows, rows)
        await a.api('blocks', 'DELETE')

        for x, n in ((a, 'Аня'), (m, 'Мария')):
            check(f'no page errors for {n}', not x.errs, x.errs)
        await b.close()
    check.report()
    sys.exit(1 if check.fails else 0)

asyncio.run(main())
