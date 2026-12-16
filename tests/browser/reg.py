"""Registration with profile verification — Playwright checks.
Usage: python3 -I reg.py [section ...]   (no sections = all)
Sections: migration login guards consent verify refusals gos-login child account
"""
import asyncio, json, sys
from datetime import date
from playwright.async_api import async_playwright

BASE = 'http://127.0.0.1:8766/index.html'
KEY = 'mama-ryadom-proto-v1'
fails, passes = [], 0


def check(name, ok, detail=''):
    global passes
    if ok:
        passes += 1
    else:
        fails.append(f'{name}: {detail}')
    print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else f'  -> {detail}'))


def months_ago(n):
    t = date.today()
    y, m = t.year, t.month - n
    while m <= 0:
        m += 12; y -= 1
    return str(m), str(y)


class T:
    n = 0

    def __init__(self, pg):
        self.pg = pg

    async def st(self):
        return await self.pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}') || 'null')")

    async def raw(self):
        return await self.pg.evaluate(f"localStorage.getItem('{KEY}') || ''")

    async def put(self, obj):
        await self.pg.goto(BASE + '#welcome')
        await self.pg.evaluate("s => localStorage.setItem('%s', JSON.stringify(s))" % KEY, obj)

    async def clear(self):
        await self.pg.goto(BASE + '#welcome')
        await self.pg.evaluate('localStorage.clear()')

    async def go(self, h, wait=250):
        # A new query string forces a full load: a hash-only change would let the running page act on stale state first.
        T.n += 1
        await self.pg.goto(BASE.replace('index.html', f'index.html?v={T.n}') + '#' + h)
        await self.pg.wait_for_timeout(wait)

    async def hash(self):
        return await self.pg.evaluate('location.hash')

    async def text(self, sel='#view'):
        return await self.pg.evaluate(f"(document.querySelector('{sel}')||document.body).innerText")

    async def sheet(self):
        return await self.pg.evaluate("document.querySelector('.sheet')?.innerText || ''")

    async def visible(self, sel):
        return await self.pg.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !!e && !e.hidden && e.offsetParent !== null; }})()")

    async def signup_phone(self, phone='9123456789'):
        await self.clear(); await self.go('login')
        await self.pg.fill('#phone', phone); await self.pg.click('[data-act="login-send"]'); await self.pg.wait_for_timeout(200)
        await self.pg.fill('#sms', '1234'); await self.pg.click('[data-act="code-check"]'); await self.pg.wait_for_timeout(200)

    async def consent(self):
        await self.pg.check('#consent-ok'); await self.pg.click('[data-act="consent-next"]'); await self.pg.wait_for_timeout(250)

    async def verify(self, vid='sber', case=None):
        await self.pg.click(f'[data-act="verify-start"][data-id="{vid}"]'); await self.pg.wait_for_timeout(200)
        if case:
            await self.pg.click(f'.sheet [data-act="provider-demo"][data-case="{case}"]')
        else:
            await self.pg.click('.sheet [data-act="provider-allow"]')
        await self.pg.wait_for_timeout(1600)


async def migration(t):
    print('migration')
    old = {'onboarded': True, 'verified': True, 'verifyBy': 'video', 'kids': ['6–12 мес'], 'name': 'Ольга', 'introSeen': True,
           'city': {'name': 'Тюмень', 'region': 'Тюменская область', 'lat': 57.15, 'lon': 65.53}, 'area': 'Заречный', 'interests': [], 'times': []}
    await t.put(old); await t.go('home')
    s = await t.st()
    check('old save stays signed in', s.get('signedIn') is True, s.get('signedIn'))
    check('video verification becomes Госуслуги', s.get('verifyBy') == 'gos', s.get('verifyBy'))
    check('old save lands on home', await t.hash() == '#home', await t.hash())
    note = await t.pg.evaluate("[...document.querySelectorAll('#view a[href=\"#child\"]')].map(a => a.innerText).join(' | ')")
    check('home asks the baby\'s age', 'Сколько малышу' in note, note)
    await t.clear(); await t.go('moms')
    s = await t.st()
    check('demo fill has one child by month', len(s.get('children') or []) == 1, s.get('children'))
    check('demo child is in 6–12 мес', (s.get('kids') or [None])[0] == '6–12 мес', s.get('kids'))
    check('demo fill is signed in and verified', s.get('signedIn') and s.get('verified') and bool(s.get('consentAt')), {k: s.get(k) for k in ('signedIn', 'verified', 'consentAt')})


async def login(t):
    print('login')
    await t.clear(); await t.go('login')
    await t.pg.fill('#phone', '12'); await t.pg.click('h1'); await t.pg.wait_for_timeout(100)
    err = await t.text('#phone-err') if await t.visible('#phone-err') else ''
    check('short number shows error on blur', 'Введите номер мобильного: 10 цифр после +7' in err, err)
    await t.pg.fill('#phone', '8 (812) 345-67-89'); await t.pg.click('h1'); await t.pg.wait_for_timeout(100)
    check('landline number shows the same error', await t.visible('#phone-err'), 'no error')
    await t.pg.fill('#phone', '8 (912) 345-67-89'); await t.pg.wait_for_timeout(50)
    check('typing clears the error', not await t.visible('#phone-err'), 'error still shown')
    await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(200)
    check('code screen opens', await t.hash() == '#code', await t.hash())
    body = await t.text()
    check('code screen shows the number', '+7 912 345-67-89' in body, body[:200])
    check('code screen explains the prototype code', '1234' in body, body[:300])
    resend = await t.pg.evaluate("(() => { const b = document.querySelector('[data-act=\"code-resend\"]'); return b ? [b.disabled || b.getAttribute('aria-disabled') === 'true', b.innerText] : null; })()")
    check('resend waits with a countdown', bool(resend) and resend[0] and any(ch.isdigit() for ch in resend[1]), resend)
    await t.pg.fill('#sms', '0000'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(150)
    err = await t.text('#sms-err') if await t.visible('#sms-err') else ''
    check('wrong code explains what to do', 'Код не подошёл. Проверьте SMS или запросите новый код' in err, err)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(200)
    s = await t.st()
    check('right code goes to consent', await t.hash() == '#consent', await t.hash())
    check('signed in with the phone', s.get('signedIn') is True and s.get('phone') == '9123456789', {k: s.get(k) for k in ('signedIn', 'phone')})


async def guards(t):
    print('guards')
    await t.signup_phone()
    for h in ['moms', 'city', 'chat-anya', 'verify']:
        await t.go(h)
        check(f'no consent yet: #{h} -> #consent', await t.hash() == '#consent', await t.hash())
    await t.consent()
    for h in ['moms', 'city', 'about', 'home']:
        await t.go(h)
        check(f'not verified: #{h} -> #verify', await t.hash() == '#verify', await t.hash())
    s = await t.st()
    check('mid-registration is not demo-filled', not s.get('onboarded') and s.get('name', '') == '', {k: s.get(k) for k in ('onboarded', 'name')})
    await t.clear(); await t.go('code')
    check('new visitor on #code -> #login', await t.hash() == '#login', await t.hash())
    await t.clear(); await t.go('consent')
    check('new visitor on #consent -> #login', await t.hash() == '#login', await t.hash())


async def consent(t):
    print('consent')
    await t.signup_phone()
    check('consent box starts unchecked', not await t.pg.is_checked('#consent-ok'), 'checked')
    await t.pg.click('[data-act="consent-next"]'); await t.pg.wait_for_timeout(100)
    err = await t.text('#consent-err') if await t.visible('#consent-err') else ''
    check('unchecked consent explains', 'Отметьте согласие, чтобы продолжить' in err, err)
    check('focus moves to the box', await t.pg.evaluate('document.activeElement.id') == 'consent-ok', await t.pg.evaluate('document.activeElement.id'))
    links = await t.pg.evaluate("[...document.querySelectorAll('#view a[href^=\"#doc-\"]')].map(a => a.getAttribute('href'))")
    check('four documents are linked', all(f'#doc-{d}' in links for d in ['consent', 'policy', 'rules', 'rectech']), links)
    await t.pg.check('#consent-ok'); await t.pg.wait_for_timeout(50)
    check('checking clears the error', not await t.visible('#consent-err'), 'still shown')
    await t.pg.click('[data-act="consent-next"]'); await t.pg.wait_for_timeout(200)
    s = await t.st()
    check('consent goes to verify', await t.hash() == '#verify', await t.hash())
    check('consent date kept', bool(s.get('consentAt')), s.get('consentAt'))
    await t.go('doc-policy')
    body = await t.text()
    check('policy page opens', 'Политика обработки персональных данных' in body, body[:120])
    check('policy page has a way back', await t.pg.locator('#view .back, #view a.btn.ghost, #view [data-act="doc-back"]').count() > 0, 'no back')
    await t.go('doc-constructor')
    body = (await t.text()).strip()
    check('unknown document is not a blank page', len(body) > 20 and await t.hash() != '#doc-constructor', [await t.hash(), body[:60]])


async def verify(t):
    print('verify')
    await t.signup_phone(); await t.consent()
    ids = await t.pg.evaluate("[...document.querySelectorAll('[data-act=\"verify-start\"]')].map(b => b.dataset.id)")
    check('six services: Госуслуги first, then MAX, banks, Альфа ID', ids == ['gos', 'max', 'sber', 'tid', 'vtb', 'alfa'], ids)
    body = await t.text()
    check('Госуслуги recommended', 'рекомендуем' in body, body[:300])
    check('no skip button', await t.pg.locator('#view :is(a,button):has-text("Пропустить")').count() == 0, 'skip found')
    check('explains there is no other way', 'Без подтверждения зарегистрироваться нельзя' in body, body[:500])
    check('mentions T-ID without a bank account', 'Т-ID' in body and 'без счёта' in body, body[:600])
    check('no video selfie anywhere', 'видеоселфи' not in body.lower(), 'selfie text found')
    await t.pg.click('[data-act="verify-start"][data-id="sber"]'); await t.pg.wait_for_timeout(200)
    sh = await t.sheet()
    check('service sheet says what is requested', 'MommyFlow запрашивает' in sh and 'только для проверки' in sh, sh[:300])
    await t.pg.click('.sheet [data-act="provider-cancel"]'); await t.pg.wait_for_timeout(200)
    msg = await t.text()
    check('cancel explains the next step', 'Подтверждение отменено. Выберите другой способ' in msg, msg[:400])
    await t.verify('sber')
    s, raw = await t.st(), await t.raw()
    check('allow goes to city', await t.hash() == '#city', await t.hash())
    check('verified via Сбер ID', s.get('verified') is True and s.get('verifyBy') == 'sber' and bool(s.get('verifiedAt')), {k: s.get(k) for k in ('verified', 'verifyBy', 'verifiedAt')})
    check('no gender or birth date kept', not any(k in raw for k in ['"gender"', '"birth', '"sex"']), raw[:200])
    check('name taken from the service', s.get('name') == 'Ирина', s.get('name'))
    check('a bank suggests no city', await t.pg.locator('#city-hint').count() == 0 and not s.get('cityHint'), s.get('cityHint'))


async def refusals(t):
    print('refusals')
    cases = [('young', 'Зарегистрироваться в MommyFlow могут мамы с 18 лет', True),
             ('male', 'могут только мамы', True),
             ('nodata', 'Этот сервис не передал данные для проверки. Выберите другой способ.', False),
             ('error', 'Выберите другой способ', False)]
    for case, words, final in cases:
        await t.signup_phone(); await t.consent(); await t.verify('tid', case)
        body = await t.text()
        check(f'{case}: explains the rule', words in body, body[:300])
        check(f'{case}: does not blame', 'не прошли' not in body, body[:300])
        if final:
            s = await t.st() or {}
            check(f'{case}: nothing kept', not s.get('signedIn') and not s.get('phone') and not s.get('name') and not s.get('verified'), {k: s.get(k) for k in ('signedIn', 'phone', 'name', 'verified')})
            check(f'{case}: no services offered', await t.pg.locator('[data-act="verify-start"]').count() == 0, 'services shown')
            await t.pg.click('[data-act="refused-exit"]'); await t.pg.wait_for_timeout(200)
            check(f'{case}: exit goes to welcome', await t.hash() == '#welcome', await t.hash())
        else:
            check(f'{case}: services still offered', await t.pg.locator('[data-act="verify-start"]').count() == 6, 'list gone')


async def gos_login(t):
    print('gos-login')
    await t.clear(); await t.go('login')
    await t.pg.click('[data-act="login-gos"]'); await t.pg.wait_for_timeout(200)
    check('Госуслуги asks consent first', await t.hash() == '#consent', await t.hash())
    await t.pg.check('#consent-ok'); await t.pg.click('[data-act="consent-next"]'); await t.pg.wait_for_timeout(250)
    sh = await t.sheet()
    check('then opens the Госуслуги sheet', 'Госуслуги' in sh and 'MommyFlow запрашивает' in sh, sh[:200])
    check('Госуслуги sheet asks for the city, not the address', 'город из адреса' in sh and 'Улицу и дом не сохраняем' in sh, sh[:400])
    await t.pg.click('.sheet [data-act="provider-allow"]'); await t.pg.wait_for_timeout(1600)
    s = await t.st()
    check('Госуслуги: verified and in', await t.hash() == '#city' and s.get('signedIn') and s.get('verifyBy') == 'gos', [await t.hash(), s.get('signedIn'), s.get('verifyBy')])
    check('Госуслуги: no phone needed', s.get('phone', '') == '', s.get('phone'))
    hint = await t.text('#city-hint') if await t.pg.locator('#city-hint').count() else ''
    check('city step offers the city from Госуслуги', 'По адресу из Госуслуг ваш город — Воронеж' in hint, hint)
    check('only the city name is kept', s.get('cityHint') == {'by': 'gos', 'name': 'Воронеж'}, s.get('cityHint'))
    await t.pg.click('#city-hint [data-act="pick-city"]'); await t.pg.wait_for_timeout(200)
    s = await t.st()
    check('one tap picks it and the hint is forgotten', await t.hash() == '#area' and (s.get('city') or {}).get('name') == 'Воронеж' and 'cityHint' not in s, [await t.hash(), s.get('city'), s.get('cityHint')])
    await t.go('verify')
    body = await t.text()
    check('verify step shows done', 'Профиль подтверждён через Госуслуги' in body, body[:200])
    await t.clear(); await t.go('login')
    await t.pg.click('[data-act="login-gos"]'); await t.pg.wait_for_timeout(200)
    await t.pg.check('#consent-ok'); await t.pg.click('[data-act="consent-next"]'); await t.pg.wait_for_timeout(250)
    await t.pg.click('.sheet [data-act="provider-demo"][data-case="young"]'); await t.pg.wait_for_timeout(1600)
    s = await t.st() or {}
    check('Госуслуги refusal keeps nothing', not s.get('signedIn') and not s.get('consentAt') and not s.get('name'), {k: s.get(k) for k in ('signedIn', 'consentAt', 'name')})


async def child(t):
    print('child')
    await t.signup_phone(); await t.consent(); await t.verify('sber')
    await t.pg.click('#city-list button'); await t.pg.wait_for_timeout(150)
    await t.pg.click('#district-list label >> nth=0'); await t.pg.click('[data-act="area-next"]'); await t.pg.wait_for_timeout(200)
    check('child step is 4 of 5', 'Шаг 4 из 5' in await t.pg.evaluate("document.querySelector('.steps')?.getAttribute('aria-label') || ''"), await t.pg.evaluate("document.querySelector('.steps')?.getAttribute('aria-label')"))
    # The privacy note sits on top, right under the heading.
    order = await t.pg.evaluate("(() => { const n = [...document.querySelectorAll('#view .note')].find(e => e.innerText.includes('Имя и фото ребёнка')); const k = document.getElementById('kids'); return n && k ? !!(n.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING) : null; })()")
    check('child name/photo note is above the fields', order is True, order)
    await t.pg.click('[data-act="child-next"]'); await t.pg.wait_for_timeout(100)
    err = await t.text('#kids-err') if await t.visible('#kids-err') else ''
    check('empty child explains', 'Укажите возраст малыша' in err, err)
    ages = await t.pg.evaluate("[...document.querySelectorAll('#kid-a-0 option')].map(o => o.value)")
    check('age is one list from 0 to 35 months', ages == [''] + [str(i) for i in range(36)], ages[:5] + ['…'] + ages[-2:])
    labels = await t.pg.evaluate("[...document.querySelectorAll('#kid-a-0 option')].map(o => o.textContent)")
    check('ages read like people say them', labels[1:3] == ['до месяца', '1 месяц'] and '1 год 6 месяцев' in labels, labels[:3])
    await t.pg.select_option('#kid-a-0', '0')
    await t.pg.click('.kid-row >> nth=0 >> [data-act="kid-sex"][data-v="girl"]'); await t.pg.wait_for_timeout(100)
    check('sex chip ticks', await t.pg.get_attribute('.kid-row >> nth=0 >> [data-act="kid-sex"][data-v="girl"]', 'aria-pressed') == 'true', 'not pressed')
    await t.pg.click('[data-act="child-add"]'); await t.pg.wait_for_timeout(100)
    check('second child row added', await t.pg.locator('.kid-row').count() == 2, await t.pg.locator('.kid-row').count())
    check('first child keeps age and sex after adding a row', await t.pg.input_value('#kid-a-0') == '0' and await t.pg.get_attribute('.kid-row >> nth=0 >> [data-act="kid-sex"][data-v="girl"]', 'aria-pressed') == 'true', await t.pg.input_value('#kid-a-0'))
    await t.pg.select_option('#kid-a-1', '35')
    await t.pg.click('[data-act="child-next"]'); await t.pg.wait_for_timeout(200)
    s = await t.st()
    check('0 and 35 months accepted', await t.hash() == '#about', await t.hash())
    check('ranges for both children', sorted(s.get('kids') or []) == sorted(['0–3 мес', '2–3 года']), s.get('kids'))
    kids = s.get('children') or [{}, {}]
    check('sex saved for the first child only', kids[0].get('sex') == 'girl' and not kids[1].get('sex'), kids)
    note = await t.pg.evaluate("(() => { const n = [...document.querySelectorAll('#view .note')].find(e => e.innerText.includes('Это увидят только проверенные мамы')); return n ? !!n.querySelector('svg') : null; })()")
    check('«only verified moms» is a note with the shield, like the child note', note is True, note)
    check('name comes from the service, shown as text', await t.pg.locator('#name').count() == 0 and 'Ирина' in await t.pg.inner_text('main'), await t.pg.locator('#name').count())
    await t.pg.click('[data-act="about-next"]'); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('last step lands on home', await t.hash() == '#home' and s.get('onboarded') is True, [await t.hash(), s.get('onboarded')])
    await t.clear(); await t.go('profile')
    body = await t.text()
    check('profile shows the demo baby in months', 'Малыш: 8 мес' in body, body[:300])


async def account(t):
    print('account')
    await t.signup_phone('9123456789'); await t.consent(); await t.verify('sber')
    await t.pg.click('#city-list button'); await t.pg.wait_for_timeout(150)
    await t.pg.click('#district-list label >> nth=0'); await t.pg.click('[data-act="area-next"]'); await t.pg.wait_for_timeout(200)
    await t.pg.select_option('#kid-a-0', '8'); await t.pg.click('[data-act="kid-sex"][data-v="boy"]')
    await t.pg.click('[data-act="child-next"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('[data-act="about-next"]'); await t.pg.wait_for_timeout(300)
    for _ in range(3):
        if await t.pg.locator('[data-act="intro-next"]').count(): await t.pg.click('[data-act="intro-next"]'); await t.pg.wait_for_timeout(100)
    await t.go('profile')
    body = await t.text()
    check('profile shows the phone ending', '89' in body and '+7' in body, body[:400])
    check('profile shows the service', 'Подтверждён через Сбер ID' in body, body[:400])
    check('profile shows the baby as son and age', 'Малыш: сын, 8 мес' in body, body[:400])
    await t.go('child')
    check('editing shows the saved age', await t.pg.input_value('#kid-a-0') == '8', await t.pg.input_value('#kid-a-0'))
    await t.pg.click('[data-act="child-cancel"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('[data-act="logout"]'); await t.pg.wait_for_timeout(200)
    s = await t.st()
    check('logout -> welcome, data kept', await t.hash() == '#welcome' and not s.get('signedIn') and s.get('onboarded'), [await t.hash(), s.get('signedIn'), s.get('onboarded')])
    await t.go('login'); await t.pg.fill('#phone', '9001112233'); await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(150)
    check('other number: nothing told before the SMS code', await t.hash() == '#code' and not await t.visible('#phone-err'), await t.hash())
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(200)
    err = await t.text('#sms-err') if await t.visible('#sms-err') else ''
    check('other number: after the code, one account per browser, no digits of the other number', 'другим номером' in err and '89' not in err and not (await t.st()).get('signedIn'), err)
    await t.go('login')
    await t.pg.fill('#phone', '9123456789'); await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(150)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(250)
    check('same number goes home', await t.hash() == '#home', await t.hash())
    await t.go('profile')
    await t.pg.click('[data-act="delete-account"]'); await t.pg.wait_for_timeout(200)
    sh = await t.sheet()
    check('delete asks with the action named', 'Удалить аккаунт и все данные?' in sh and '30 дней' in sh, sh[:300])
    await t.pg.click('.sheet [data-act="close-sheet"]:not(.backdrop)'); await t.pg.wait_for_timeout(200)
    check('cancel keeps the account', (await t.st() or {}).get('onboarded') is True, 'gone')
    await t.pg.click('[data-act="delete-account"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('.sheet [data-act="delete-confirm"]'); await t.pg.wait_for_timeout(250)
    s = await t.st()
    check('delete -> welcome and nothing kept', await t.hash() == '#welcome' and (not s or (not s.get('onboarded') and not s.get('phone'))), [await t.hash(), s and {k: s.get(k) for k in ('onboarded', 'phone')}])
    await t.clear(); await t.go('moms')
    check('moms links the recommendation rules', await t.pg.locator('#view a[href="#doc-rectech"]').count() > 0, 'no link')


async def finish_profile(t):
    await t.pg.click('#city-list button'); await t.pg.wait_for_timeout(150)
    await t.pg.click('#district-list label >> nth=0'); await t.pg.click('[data-act="area-next"]'); await t.pg.wait_for_timeout(200)
    await t.pg.select_option('#kid-a-0', '8')
    await t.pg.click('[data-act="child-next"]'); await t.pg.wait_for_timeout(200)
    await t.pg.click('[data-act="about-next"]'); await t.pg.wait_for_timeout(300)


async def relogin(t):
    print('relogin')
    # account made through Госуслуги: a phone number must not open it
    await t.clear(); await t.go('login')
    await t.pg.click('[data-act="login-gos"]'); await t.pg.wait_for_timeout(200)
    await t.consent(); await t.pg.click('.sheet [data-act="provider-allow"]'); await t.pg.wait_for_timeout(1600)
    await finish_profile(t)
    await t.go('profile'); await t.pg.click('[data-act="logout"]'); await t.pg.wait_for_timeout(200)
    await t.go('login'); await t.pg.fill('#phone', '9001112233'); await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(200)
    check('Госуслуги account: nothing told before the SMS code', await t.hash() == '#code' and not await t.visible('#phone-err'), await t.hash())
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(200)
    err = await t.text('#sms-err') if await t.visible('#sms-err') else ''
    check('Госуслуги account: phone login explains after the code', 'через Госуслуги' in err, [err, await t.hash()])
    check('Госуслуги account: phone does not open it', not (await t.st()).get('signedIn'), (await t.st()).get('signedIn'))
    # account made with a phone and a bank: Госуслуги must not open it
    await t.signup_phone('9123456789'); await t.consent(); await t.verify('sber'); await finish_profile(t)
    await t.go('profile'); await t.pg.click('[data-act="logout"]'); await t.pg.wait_for_timeout(200)
    await t.go('login'); await t.pg.click('[data-act="login-gos"]'); await t.pg.wait_for_timeout(250)
    check('phone account: Госуслуги asks first, tells nothing before', await t.pg.locator('.sheet [data-act="provider-allow"]').count() == 1 and not await t.pg.evaluate("document.querySelector('.toast')?.innerText || ''"), 'no provider sheet')
    if await t.pg.locator('.sheet [data-act="provider-allow"]').count():
        await t.pg.click('.sheet [data-act="provider-allow"]'); await t.pg.wait_for_timeout(1600)
    s = await t.st()
    check('phone account: Госуслуги does not open it', not s.get('signedIn') and s.get('verifyBy') == 'sber', {k: s.get(k) for k in ('signedIn', 'verifyBy')})
    toast = await t.pg.evaluate("document.querySelector('.toast')?.innerText || ''")
    check('phone account: explains to use the number', 'по номеру телефона' in toast, toast)


async def kept_interests(t):
    print('interests kept')
    # Owner, 16.12: interests chosen during sign-up were gone after entering the app.
    await t.signup_phone('9123456789'); await t.consent(); await t.verify('sber')
    await t.pg.click('#city-list button'); await t.pg.wait_for_timeout(150)
    await t.pg.click('#district-list label >> nth=0'); await t.pg.click('[data-act="area-next"]'); await t.pg.wait_for_timeout(200)
    await t.pg.select_option('#kid-a-0', '8'); await t.pg.click('[data-act="child-next"]'); await t.pg.wait_for_timeout(200)
    for v in ['Книги', 'Слинг']:
        await t.pg.click(f'#interests [data-act="interest"][data-v="{v}"]'); await t.pg.wait_for_timeout(80)
    await t.pg.click('[data-act="interest-new"]'); await t.pg.fill('#own-int', 'Вязание'); await t.pg.click('[data-act="interest-add"]'); await t.pg.wait_for_timeout(150)
    await t.pg.click('[data-act="time"][data-v="Утром"]')
    await t.pg.click('[data-act="about-next"]'); await t.pg.wait_for_timeout(300)
    want = ['Книги', 'Слинг', 'Вязание']
    s = await t.st()
    check('interests saved when sign-up ends', all(x in (s.get('interests') or []) for x in want), s.get('interests'))
    for _ in range(4):
        if await t.pg.locator('[data-act="intro-next"]').count(): await t.pg.click('[data-act="intro-next"]'); await t.pg.wait_for_timeout(150)
    for h in ['home', 'moms', 'walks', 'chats', 'profile']:
        await t.go(h)
    s = await t.st()
    check('interests still there after walking around the app', all(x in (s.get('interests') or []) for x in want), s.get('interests'))
    body = await t.text()
    check('profile lists the interests', all(x in body for x in want), body[:500])
    await t.go('about')
    on = await t.pg.evaluate("[...document.querySelectorAll('#interests .chip.on')].map(b => b.dataset.v)")
    check('«О себе» shows them ticked', all(x in on for x in want), on)
    # A tick in «О себе» is kept even if the mom leaves by the sidebar (wide screens) or Back instead of the save button.
    await t.pg.click('#interests [data-act="interest"][data-v="Фото"]'); await t.pg.wait_for_timeout(100)
    await t.pg.evaluate("location.hash = '#moms'"); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('an interest ticked in «О себе» stays after leaving without the button', 'Фото' in (s.get('interests') or []), s.get('interests'))
    await t.go('about'); await t.pg.click('#interests [data-act="interest"][data-v="Фото"]'); await t.pg.wait_for_timeout(100)
    await t.pg.click('[data-act="about-cancel"]'); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('«Отменить» still undoes the change', 'Фото' in (s.get('interests') or []), s.get('interests'))
    await t.go('profile'); await t.pg.click('[data-act="logout"]'); await t.pg.wait_for_timeout(200)
    await t.go('login'); await t.pg.fill('#phone', '9123456789'); await t.pg.click('[data-act="login-send"]'); await t.pg.wait_for_timeout(200)
    await t.pg.fill('#sms', '1234'); await t.pg.click('[data-act="code-check"]'); await t.pg.wait_for_timeout(300)
    s = await t.st()
    check('interests still there after signing in again', s.get('signedIn') and all(x in (s.get('interests') or []) for x in want), [s.get('signedIn'), s.get('interests')])


SECTIONS = {'interests': kept_interests, 'relogin': relogin, 'migration': migration, 'login': login, 'guards': guards, 'consent': consent, 'verify': verify,
            'refusals': refusals, 'gos-login': gos_login, 'child': child, 'account': account}


async def main():
    names = sys.argv[1:] or list(SECTIONS)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for n in names:
            pg = await b.new_page(viewport={'width': 375, 'height': 800})
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            try:
                await SECTIONS[n](T(pg))
            except Exception as e:
                check(f'{n} ran to the end', False, str(e).split('\n')[0][:200])
            check(f'{n}: no page errors', not errs, errs[:2])
            await pg.close()
        await b.close()
    print(f'\n{passes} passed, {len(fails)} failed')
    sys.exit(1 if fails else 0)

asyncio.run(main())
