# Регистрация с подтверждением профиля — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** в прототипе «Мама рядом» мама входит по телефону или через Госуслуги, даёт отдельное согласие, подтверждает профиль через Госуслуги, Сбер ID, Т-ID или ВТБ ID (с проверкой 18+ и пола) и только потом заполняет анкету; в профиле — выход и удаление аккаунта; требования к приложению дополнены.

**Architecture:** всё в существующем SPA без сборки. Данные сервисов подтверждения и документов — в `js/data.js` (`D.verifiers`, `D.docs`); логика шагов — одна функция `nextStep()` в `js/app.js`, которую использует маршрутизатор. Сервисы подтверждения — заглушки с одним интерфейсом: экран сервиса в листе и функция результата.

**Tech Stack:** HTML, CSS, JavaScript (ES2022) без зависимостей; проверки — Python + Playwright (Chromium) в `/home/claude/qa`, локальный сервер `python3 -m http.server 8766 --directory /home/claude/mams-tinder`.

**Spec:** `docs/superpowers/specs/2026-12-08-registration-design.md`

## Global Constraints

- Все тексты на русском, спокойный тон, глагол в кнопках, без «OK/Отправить»; отказ объясняет правило и не винит («Зарегистрироваться могут мамы старше 18 лет»).
- Лица мамы нет нигде: видеоселфи и всё, что с ним связано, удаляется.
- Сохраняем в состоянии только: `phone`, `verifyBy`, `verifiedAt`, `name`, `children` (месяц и год). Пол и дата рождения мамы в состояние не попадают никогда.
- Вход — только телефон (+7, 10 цифр, первая 9) или Госуслуги; Сбер ID, Т-ID, ВТБ ID — только подтверждение.
- Согласие — отдельный экран, флажок не отмечен, кнопка всегда нажимается и при пустом флажке показывает ошибку.
- Валидация: ошибка на blur, снимается при фокусе или вводе (как `showErr`/`requireValue`).
- Раскладка проходит 375 и 1280 px без горизонтальной прокрутки, цели нажатия по `--tap`.
- Перед новой страницей — паттерн из `page-patterns`: вход, код, согласие, подтверждение, ребёнок — Form (wizard); документы — Detail.
- Перед завершением — `ux-audit`; в PR нет строк о помощи ИИ.

## Review Focus

1. Мама на середине регистрации открывает ссылку на внутренний экран (`#moms`, `#city`, `#chat-anya`) — ожидается её текущий шаг, а не демо-профиль и не пропуск подтверждения.
2. Старое сохранение прототипа (онбординг пройден, `verifyBy: 'video'`, `kids` диапазонами, нет `phone`) — мама остаётся внутри, подтверждена через Госуслуги, видит просьбу указать месяц и год ребёнка.
3. Ребёнок, родившийся в текущем месяце (0 мес), и ребёнок ровно 35 мес — оба принимаются; будущий месяц и 36 мес — ошибка.
4. Номер с пробелами, скобками и «8» в начале (`8 (912) 345-67-89`) — принимается как +7 912 345-67-89; номер не на 9 — ошибка.
5. Отказ (возраст, пол) после входа через Госуслуги — в состоянии не остаются ни номер, ни флаг входа, ни имя.

---

### Task 1: Данные — сервисы, документы, ребёнок по месяцу и году, миграция

**Files:**
- Modify: `js/data.js` (экспорт `verifiers`, `docs`)
- Modify: `js/app.js` — `fresh()`, загрузка сохранения (строки ~80–91), `demoFill()`, новые помощники рядом с `matches`
- Test: `/home/claude/qa/reg.py` (новый), раздел `migration`

**Interfaces:**
- Produces: `D.verifiers: {id:'gos'|'sber'|'tid'|'vtb', name, via, login:boolean, gets:string}[]` (Госуслуги первые, `login:true` только у них); `D.docs: {id:'consent'|'policy'|'rules'|'rectech', title, sections:[heading, text][]}[]`; состояние `S.phone:string` (10 цифр), `S.signedIn:boolean`, `S.consentAt:string`, `S.verifiedAt:string`, `S.children:{m:1-12, y:number}[]`, `S.pending:{phone?:string, provider?:string}`; помощники `ageMonths(child) -> number`, `rangeOf(months) -> string` (одно из `D.ages`), `kidAgeText(child) -> 'N мес' | 'N год M мес'`, `syncKids()` (пересчитывает `S.kids` из `S.children`, если дети есть), `verifierName(id) -> 'через Госуслуги'…`.

- [ ] **Step 1: Write the failing test** `migration` в `reg.py`: записать в localStorage старое сохранение `{onboarded:true, verified:true, verifyBy:'video', kids:['6–12 мес'], name:'Ольга', city:{…}, area:'Заречный'}` → открыть `#home` → `S.signedIn === true`, `S.verifyBy === 'gos'`, на главной есть строка со ссылкой `#child` и текстом «Когда родился малыш». Второй случай: демо-заполнение по ссылке `#moms` для нового посетителя даёт `children.length === 1`, `kids[0] === '6–12 мес'`.
- [ ] **Step 2: Run** `python3 -I /home/claude/qa/reg.py migration` — FAIL (нет `signedIn`, нет строки).
- [ ] **Step 3: Implement.** Диапазоны: 0–2 мес → `'0–3 мес'`, 3–5 → `'3–6 мес'`, 6–11 → `'6–12 мес'`, 12–23 → `'1–2 года'`, 24–35 → `'2–3 года'`. Миграция: `verifyBy:'video'` → `'gos'`; есть `onboarded` → `signedIn:true`, `consentAt` = сегодня; `children` нет → `[]`, `kids` сохраняются. `demoFill` ставит `signedIn`, `consentAt`, `verifiedAt`, `children:[ребёнок 8 мес назад]`, вызывает `syncKids()`. Документы: тексты-заглушки по разделам из спеки, в каждом первая строка «Черновик для юриста: текст заполняет юрист до запуска».
- [ ] **Step 4: Run** `reg.py migration` — PASS.
- [ ] **Step 5: Commit** `git add js/data.js js/app.js && git commit -m "Keep the child's month and year and the sign-up state"`

### Task 2: Вход по телефону, код из SMS и маршрутизатор шагов

**Files:**
- Modify: `js/app.js` — новые `V.login`, `V.code`; `nextStep()`; `route()` (охрана шагов); `OPEN`; действия `login-send`, `code-check`, `code-resend`, `code-edit`; `V.welcome` и `landing()` (кнопки «Зарегистрироваться» и «Войти» → `#login`); слушатели `input`/`focusout` для `#phone` и `#sms`
- Modify: `css/styles.css` — поле телефона с префиксом «+7», поле кода
- Test: `reg.py` разделы `login`, `guards`

**Interfaces:**
- Consumes: состояние из Task 1.
- Produces: `nextStep() -> 'login'|'consent'|'verify'|'city'|'area'|'child'|'about'|null` (null — регистрация завершена); маршруты `#login`, `#code`. Прототипный код — `1234`.

- [ ] **Step 1: Write the failing tests.** `login`: `#login` → ввести `12` и уйти с поля → видна ошибка «Введите номер мобильного: 10 цифр после +7»; ввести `8 (812) 345-67-89` → та же ошибка (не мобильный); ввести `8 (912) 345-67-89` → ошибка снята, «Получить код» → `#code`, текст содержит «+7 912 345-67-89»; ввести `0000` → «Код не подошёл. Проверьте SMS или запросите новый код»; кнопка «Отправить код ещё раз» неактивна и показывает секунды; ввести `1234` → `#consent`, `S.signedIn === true`, `S.phone === '9123456789'`. `guards`: в состоянии «вошла, без согласия» открыть `#moms`, `#city`, `#chat-anya` → каждый раз `#consent`; «согласие есть, не подтверждена» → `#verify`; новый посетитель на `#code` → `#login`; `#moms` для нового посетителя по-прежнему даёт демо-профиль.
- [ ] **Step 2: Run** `reg.py login guards` — FAIL.
- [ ] **Step 3: Implement.** `nextStep` проверяет по порядку: `signedIn`, `consentAt`, `verified`, `city`, `area`, `children.length`, `name`. В `route()`: экраны регистрации и приложения при `signedIn && !onboarded` ведут на `nextStep()`; без `signedIn` экраны приложения — как сейчас через `demoFill`, экраны `consent…about` — на `#login`. Номер нормализуется: только цифры, ведущие `7`/`8` при 11 цифрах отбрасываются; верно, если 10 цифр и первая `9`. Повторный вход: тот же номер и уже `onboarded` → `#home`; другой номер при сохранённом → ошибка под полем «В этом браузере уже есть аккаунт с номером, который заканчивается на NN. Войдите с ним или удалите аккаунт в профиле». Таймер повтора — `setInterval`, очищается в `render()`. Подсказка на экране кода: «В прототипе SMS не приходит. Введите 1234».
- [ ] **Step 4: Run** `reg.py login guards` — PASS.
- [ ] **Step 5: Commit** `git commit -m "Sign in by phone with a code, and keep every step in order"`

### Task 3: Согласие и документы

**Files:**
- Modify: `js/app.js` — `V.consent`, `V.doc` (`#doc-<id>`, неизвестный id → `#welcome`/`#home`), действие `consent-next`; ссылки на документы со входа и согласия
- Test: `reg.py` раздел `consent`

**Interfaces:**
- Consumes: `D.docs`, `nextStep()`.
- Produces: маршруты `#consent`, `#doc-consent`, `#doc-policy`, `#doc-rules`, `#doc-rectech`.

- [ ] **Step 1: Write the failing test** `consent`: на `#consent` флажок не отмечен; «Согласиться и продолжить» без флажка → ошибка «Отметьте согласие, чтобы продолжить», фокус на флажке; отметить → ошибка снята → `#verify`, `S.consentAt` не пустой; на экране ссылки на все четыре документа; `#doc-policy` показывает заголовок «Политика обработки персональных данных» и кнопку «Назад»; `#doc-constructor` → не пустая страница.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Текст согласия на экране — 3–4 строки: что собираем (номер, имя, месяц и год рождения ребёнка, отметка подтверждения), разовая проверка пола и возраста без хранения, зачем, как отозвать (удалить аккаунт в профиле). Если согласие даётся на пути через Госуслуги (`S.pending.provider === 'gos'`), после него сразу открывается лист Госуслуг (Task 4).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "Ask for consent on its own screen and add the four documents"`

### Task 4: Подтверждение через сервисы с проверкой 18+ и пола

**Files:**
- Modify: `js/app.js` — `V.verify` переписан; удалить `verifyWay`, `record`, `verify-video`, `verify-back`, стили `.selfie`/`.meter`; новые действия `verify-start`, `provider-allow`, `provider-cancel`, `provider-demo` (сценарии отказа), `refused-exit`; `login-gos` на экране входа
- Modify: `css/styles.css` — убрать селфи, добавить строки сервисов
- Test: `reg.py` разделы `verify`, `refusals`, `gos-login`

**Interfaces:**
- Consumes: `D.verifiers`, `S.pending`, `nextStep()`.
- Produces: `checkPerson({gender, birth}) -> 'ok'|'age'|'gender'|'nodata'` (возраст считается на сегодня, 18 полных лет); результат пишет только `verified`, `verifyBy`, `verifiedAt`, `name` (если пусто).

- [ ] **Step 1: Write the failing tests.** `verify`: на `#verify` четыре сервиса, Госуслуги первые с «рекомендуем», нет кнопки пропуска, есть строка «Без подтверждения зарегистрироваться нельзя…» и про Т-ID; «Подтвердить через Сбер ID» → лист «Мама рядом запрашивает…» с упоминанием «пол и дату рождения — только для проверки»; «Отмена» → «Подтверждение отменено. Выберите другой способ»; «Разрешить» → `#city`, `S.verifyBy === 'sber'`, в JSON состояния нет ключей `gender`, `birth`, `birthDate`. `refusals`: через ссылки прототипа — «младше 18» → текст «Зарегистрироваться в «Маме рядом» могут мамы старше 18 лет», кнопка «Выйти» → `#welcome`, в состоянии `signedIn === false`, `phone === ''`, `name === ''`; «пол не женский» → «…могут только мамы»; «сервис не передал данные» → «Этот сервис не передал данные для проверки. Выберите другой способ.» и список остаётся; «ошибка сервиса» → сообщение и список остаётся. `gos-login`: `#login` → «Войти через Госуслуги» → `#consent` → отметить → лист Госуслуг → «Разрешить» → `#city`, `S.signedIn && S.verifyBy === 'gos'`, `S.phone === ''`; тот же путь со сценарием «младше 18» → экран отказа, в состоянии `signedIn === false`, `consentAt === ''`, `name === ''`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Заглушка возвращает `{name:'Ирина', gender:'f', birth: дата 29 лет назад}`; сценарии прототипа подменяют поля (`birth` 17 лет назад, `gender:'m'`, без `gender`/`birth`, ошибка). Задержка «Проверяем…» 1,2 с, как у нынешнего `verify-gos`. Отказ: `S = fresh()` и сохранение, экран отказа — отдельное состояние `V.verify`. Кто подтвердился при входе через Госуслуги и вернулся на `#verify`, видит «Профиль подтверждён через Госуслуги» и «Продолжить».
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "Verify through Gosuslugi or a bank, checking age and gender without keeping them"`

### Task 5: Анкета после подтверждения и шаг «Когда родился малыш?»

**Files:**
- Modify: `js/app.js` — `WIZ` (порядок: Подтверждение, Город, Район и видимость, Ребёнок, О себе), `steps()`, номера шагов в `V.city/area/child/about/verify`, `V.child` (месяц и год, несколько детей), действия `child-add`, `child-remove`, `child-next`, `about-next` (последний шаг ставит `onboarded` и ведёт на `#home` с подсказками), имя из сервиса в `#name`; экран ребёнка для уже зарегистрированных (из профиля и из строки миграции)
- Modify: `css/styles.css` — пара `select` месяц/год
- Test: `reg.py` раздел `child`

**Interfaces:**
- Consumes: `ageMonths`, `rangeOf`, `syncKids`, `kidAgeText` (Task 1).

- [ ] **Step 1: Write the failing test** `child`: шаг показывает «Шаг 4 из 5»; без выбора → «Укажите месяц и год рождения»; будущий месяц → «Этот месяц ещё не наступил»; 36 мес назад → «Подбираем мам с детьми до трёх лет»; текущий месяц и 35 мес — принимаются; «Добавить ещё ребёнка» добавляет вторую пару полей, «Убрать» удаляет; после «Сохранить» `S.kids` содержит диапазоны обоих детей; на `#about` имя уже «Ирина»; «Перейти на главную» → `#home`, `S.onboarded === true`; в профиле строка «Малыш: 8 мес» (для демо-ребёнка).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Месяцы — «январь…декабрь»; годы — текущий и три предыдущих. Другие мамы видят только `rangeOf`; в своём профиле и на главной — `kidAgeText`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "Move the profile after verification and ask the child's month and year"`

### Task 6: Профиль: аккаунт, выход, удаление; уведомление о подборе; экраны прототипа

**Files:**
- Modify: `js/app.js` — `V.profile` (раздел «Аккаунт»: номер с маской `+7 ••• •••-••-NN`, «Подтверждён через …, дата», «Документы», «Выйти»; «Удалить аккаунт» вместо сброса в опасной зоне), действия `logout`, `delete-account`, `delete-confirm`; `V.home` (подписи подтверждения и ребёнка); `momsResults`/`V.moms` — строка «Подбор мам работает по правилам рекомендательных технологий» со ссылкой `#doc-rectech`; `SCREENS` (вход, код, согласие, подтверждение, документы)
- Test: `reg.py` раздел `account`

**Interfaces:**
- Consumes: всё выше.

- [ ] **Step 1: Write the failing test** `account`: в профиле номер заканчивается на «89», «Подтверждён через Сбер ID»; «Выйти» → `#welcome`, `S.signedIn === false`, данные на месте; вход тем же номером и `1234` → `#home`; «Удалить аккаунт» → лист с заголовком «Удалить аккаунт и все данные?», текстом про 30 дней и кнопкой «Удалить аккаунт»; «Отмена» ничего не меняет; подтверждение → `#welcome`, localStorage без профиля; на `#moms` есть ссылка на `#doc-rectech`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** по спеке; «Сбросить данные прототипа» остаётся только в листе «Экраны прототипа».
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "Add sign-out and account deletion, and show the recommendation notice"`

### Task 7: Проверка целиком и документы проекта

**Files:**
- Modify: `/home/claude/qa/p0.py`, `plat.py`, `devices.py`, `/tmp/audit/xss.py` — регистрация по новому пути
- Modify: `README.md` — описание регистрации, новые скриншоты по необходимости
- Modify: Claude Doc «Мама рядом — требования к настоящему приложению» — раздел «Регистрация и вход», таблица сервисов (ВТБ ID), таблица данных (месяц и год ребёнка), открытые решения (видеоселфи, «только мамы 18+», срок удаления неподтверждённых)

- [ ] **Step 1: Run** `reg.py` целиком, `p0.py`, `plat.py`, `devices.py`, `xss.py` (в нём маршруты `login`, `code`, `consent`, `doc-policy`) — всё PASS, `pageerror` пуст.
- [ ] **Step 2:** снимки 375 и 1280 для `#login`, `#code`, `#consent`, `#verify` (лист сервиса и отказ), `#child`, `#doc-policy`, `#profile`; горизонтальной прокрутки нет.
- [ ] **Step 3:** `ux-audit` по рабочему набору; провалы жёстких правил исправить и перепроверить.
- [ ] **Step 4:** обновить README и требования; коммит, пуш, PR (Summary, Evidence, Merge danger), без строк о помощи ИИ.
