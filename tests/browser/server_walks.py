"""Walks and own places on our server: a walk at an address shows the street to every mom of the city and the house
only to those who signed up; sign-ups arrive without a reload; a walk at an own place is seen by name in another district.
Needs the server in development mode (port 8787). Usage: python3 -I server_walks.py"""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from server_lib import Checks, Phone, phone, RUN

check = Checks()
PLACE = 'Сквер ' + ''.join('абвгдежзик'[int(c)] for c in str(RUN))  # no digits: a place name has no numbers


async def new_walk(x, title, pick):
    """The «Новая прогулка» form: tomorrow at 11:30, the place picked by pick(x), then «Создать прогулку»."""
    await x.go('new-walk')
    await x.pg.click('[data-act="wd-day"][data-v="1"]')
    await x.pg.fill('#nw-time', '11:30'); await x.pg.fill('#nw-title', title)
    await x.pg.click('[data-act="pick-place"][data-for="new"]'); await x.pg.wait_for_timeout(400)
    await pick(x)
    await x.pg.click('.sheet [data-act="pl-done"]'); await x.pg.wait_for_timeout(400)
    await x.pg.click('[data-act="create-walk"]'); await x.pg.wait_for_timeout(1200)


async def pick_address(x):
    await x.pg.fill('#pl-street', 'Ворошилова'); await x.pg.wait_for_timeout(300)
    await x.pg.click('#pl-street-list button >> nth=0'); await x.pg.wait_for_timeout(300)
    await x.pg.fill('#pl-house', '5'); await x.pg.wait_for_timeout(300)
    await x.pg.click('#pl-house-list button:text-is("5")'); await x.pg.wait_for_timeout(300)


async def add_own_place(x):
    """«+ Своё место» on the district's scheme: a name and a tap on the scheme."""
    await x.go('moms'); await x.pg.click('[data-act="mview"][data-v="scheme"]'); await x.pg.wait_for_timeout(300)
    await x.pg.click('[data-act="place-new"]'); await x.pg.wait_for_timeout(300)
    await x.pg.fill('#place-name', PLACE)
    await x.pg.click('#place-map svg', position={'x': 120, 'y': 90}); await x.pg.wait_for_timeout(300)
    await x.pg.click('.sheet [data-act="place-add"]'); await x.pg.wait_for_timeout(800)


async def pick_own_place(x):
    await x.pg.click(f'.sheet [data-act="pl-pick"]:has-text("{PLACE}")'); await x.pg.wait_for_timeout(300)


def walk_card(text, title):
    """The lines of one walk in the list: from its title to the next time."""
    i = text.find(title)
    return text[i:i + 260] if i >= 0 else ''


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        a, m, o = [await Phone.open(b) for _ in range(3)]
        print('Three moms sign up: two in Советский, one in Центральный')
        await a.sign_up(phone(50, 1), 'Аня')
        await m.sign_up(phone(50, 2), 'Мария')
        await o.sign_up(phone(50, 3), 'Ольга', district='Центральный')
        check('all three finished the profile', all(x.id for x in (a, m, o)), [x.id for x in (a, m, o)])

        print('Аня creates a walk at an address')
        title = f'Коляски {RUN}'
        await new_walk(a, title, pick_address)
        check('the walks list opened with a toast', (await a.hash()) == '#walks' and 'Прогулка создана' in await a.toast(), [await a.hash(), await a.toast()])
        mine = [w for w in (await a.api('walks'))['body']['walks'] if w['title'] == title]
        check('the walk is on the server with the house', len(mine) == 1 and mine[0]['addr']['n'] == '5' and mine[0]['addr']['s'].endswith('Ворошилова'), mine)
        t = walk_card(await a.text(), title)
        check('Аня sees the house, «вы организатор» and «Отменить прогулку»', 'Ворошилова, 5' in t and 'вы организатор' in t and 'Отменить прогулку' in t, t)

        print('Мария sees the street, the house only after signing up')
        await m.go('walks'); await m.pg.click('[data-act="wtab"][data-v="soon"]'); await m.pg.wait_for_timeout(300)
        t = walk_card(await m.text(), title)
        check('the walk is listed with the street', 'Ворошилова' in t and 'Номер дома откроется после записи' in t, t)
        check('…without the house number', 'Ворошилова, 5' not in t, t)
        await a.go('walks'); await a.pg.click('[data-act="wtab"][data-v="mine"]'); await a.pg.wait_for_timeout(300)
        await m.pg.click(f'[data-act="go-walk"][data-id="{mine[0]["id"]}"]'); await m.pg.wait_for_timeout(1000)
        t = walk_card(await m.text(), title)
        check('after signing up: the house, the map button, «вы тоже»', 'Ворошилова, 5' in t and 'Показать на карте' in t and 'вы тоже' in t, t)
        await a.pg.wait_for_timeout(1500)
        t = walk_card(await a.text(), title)
        check('Аня sees «2 идут» without reloading', '2 идут' in t, t)

        print('Ольга from Центральный: the same walk, the house as text only')
        await o.go('walks'); await o.pg.click('[data-act="wtab"][data-v="soon"]'); await o.pg.wait_for_timeout(300)
        t = walk_card(await o.text(), title)
        check('she sees it with the street only', 'Ворошилова' in t and 'Ворошилова, 5' not in t, t)
        await o.pg.click(f'[data-act="go-walk"][data-id="{mine[0]["id"]}"]'); await o.pg.wait_for_timeout(1000)
        t = walk_card(await o.text(), title)
        check('after signing up: the house as text, no map of another district', 'Ворошилова, 5' in t and 'Показать на карте' not in t, t)
        await o.pg.click(f'[data-act="go-walk"][data-id="{mine[0]["id"]}"]'); await o.pg.wait_for_timeout(1000)
        t = walk_card(await o.text(), title)
        check('cancelling hides the house again', 'Ворошилова, 5' not in t and 'Записаться' in t, t)

        print('Мария adds her own place and a walk there')
        title2 = f'У сквера {RUN}'
        await add_own_place(m)
        check('the place is added', 'Место добавлено' in await m.toast(), await m.toast())
        await new_walk(m, title2, pick_own_place)
        places = (await a.api('places'))['body']['places']
        check('Аня gets the place, named by Мария', any(x['name'] == PLACE and x['byName'] == 'Мария' for x in places), places)
        await a.go('walks'); await a.pg.click('[data-act="wtab"][data-v="soon"]'); await a.pg.wait_for_timeout(300)
        t = walk_card(await a.text(), title2)
        check('Аня sees the walk at the place', PLACE in t, t)
        await o.go('walks'); await o.pg.click('[data-act="wtab"][data-v="soon"]'); await o.pg.wait_for_timeout(300)
        t = walk_card(await o.text(), title2)
        check('Ольга from another district sees it by name', PLACE in t and 'Место не выбрано' not in t, t)
        check('…but not the place itself in her district', not any(x['name'] == PLACE for x in (await o.api('places'))['body']['places']))

        print('Аня cancels her walk; Мария, who signed up, learns it without reloading')
        await m.go('walks'); await m.pg.click('[data-act="wtab"][data-v="mine"]'); await m.pg.wait_for_timeout(300)
        check('Мария has the walk in «Мои»', title in await m.text(), (await m.text())[:300])
        await a.go('walks'); await a.pg.click('[data-act="wtab"][data-v="mine"]'); await a.pg.wait_for_timeout(300)
        await a.pg.click(f'[data-act="walk-cancel"][data-id="{mine[0]["id"]}"]'); await a.pg.wait_for_timeout(300)
        check('the confirmation names it and says who signed up', f'Отменить прогулку «{title}»?' in await a.sheet() and 'Записалась ещё 1 мама' in await a.sheet(), await a.sheet())
        await a.pg.click('.sheet [data-act="walk-cancel-confirm"]'); await a.pg.wait_for_timeout(1000)
        on_server = [w for w in (await a.api('walks'))['body']['walks'] if w['id'] == mine[0]['id']]
        check('Аня: «Прогулка отменена»; on the server it is marked', 'Прогулка отменена' in await a.toast() and on_server and on_server[0]['cancelled'], [await a.toast(), on_server])
        await m.pg.wait_for_timeout(1500)
        t = walk_card(await m.text(), title)
        check('Мария is told «отменили», with the chat', f'Прогулку «{title}» отменили' in await m.toast() and 'Открыть чат' in await m.toast(), await m.toast())
        check('…her card says it is cancelled and offers «Убрать из списка»', 'Организатор отменила прогулку' in t and 'Убрать из списка' in t and 'Отменить запись' not in t, t)
        check('Ольга, who left before, does not see it', not any(w['id'] == mine[0]['id'] for w in (await o.api('walks'))['body']['walks']))
        await m.go(f'chat-g-{mine[0]["id"]}')
        t = await m.pg.inner_text('main')
        check('the walk chat stays open: «Прогулка отменена», agree on another day', 'Прогулка отменена' in t and 'договориться о другом дне' in t, t[:300])
        await m.go('walks'); await m.pg.click('[data-act="wtab"][data-v="mine"]'); await m.pg.wait_for_timeout(300)
        await m.pg.click(f'[data-act="walk-hide"][data-id="{mine[0]["id"]}"]'); await m.pg.wait_for_timeout(1000)
        check('«Убрать из списка» takes it off her list', title not in await m.text() and 'убрана' in await m.toast(), [await m.toast(), (await m.text())[:300]])

        print('A mom walking at a point of the same scheme shows as «Двор», never the point')
        await m.go('moms'); await m.pg.click('[data-act="mview"][data-v="list"]'); await m.pg.wait_for_timeout(300)
        r = await a.api('walking', 'PUT', {'pin': {'x': 120, 'y': 90}, 'minutes': 60})
        check('Аня walks at a point', r['status'] == 200, r)
        await m.pg.wait_for_timeout(1500)
        t = await m.text()
        check('Мария sees «Гуляет сейчас: Двор»', 'Гуляет сейчас: Двор' in t, t[:400])
        await a.api('walking', 'DELETE')

        for x, n in ((a, 'Аня'), (m, 'Мария'), (o, 'Ольга')):
            check(f'no page errors for {n}', not x.errs, x.errs)
        await b.close()
    check.report()
    sys.exit(1 if check.fails else 0)

asyncio.run(main())
