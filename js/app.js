// MommyFlow — кликабельный прототип. Без сборки и зависимостей: откройте index.html.
// Шаблоны экранов (page-patterns): первый вход и «Новая прогулка» — Form; «Главная» — Dashboard;
// «Поблизости» — List; «Прогулки», «30 дней» — Inbox A; «Чаты» — Split Pane; профиль мамы — Detail; мой профиль — Settings.
// Приоритеты P0 — из опроса 16 пользователей (декабрь 2026): поиск мам с фильтрами, статус видимости, запрос перед чатом.
{
  const D = window.MR_DATA;
  const R = window.MR_RULES; // правила, общие с сервером
  const GEO = window.MR_GEO;
  // Real places come from the district's OpenStreetMap file (data/places/). Without one the made-up places stay, as an example.
  // Demo moms and walks keep their slot (park, river…) so they can be moved into real places of any district.
  const ZONES0 = JSON.parse(JSON.stringify(D.zones));
  D.moms.forEach(m => { m.slot = m.zone; });
  D.walks.forEach(w => { w.slot = w.zone; w.pin0 = w.pin; w.addr0 = w.addr === true; w.addr = null; });
  let G = null;    // the district's file, checked by GEO.check
  let near = null; // «Рядом с …» in the search: a street or a place. Never saved.
  let booted = false; // the first screen is shown once the district's places are in (or 2.5 s passed)
  const KEY = 'mama-ryadom-proto-v1';
  const view = document.getElementById('view');
  const tabbar = document.getElementById('tabbar');
  const sheetRoot = document.getElementById('sheet-root');
  const toastRoot = document.getElementById('toast-root');
  const appEl = document.querySelector('.app');
  const side = document.getElementById('side');
  const sideNav = document.getElementById('side-nav');
  const mqWide = window.matchMedia('(min-width: 768px)');
  const mqSplit = window.matchMedia('(min-width: 1280px)');
  const isWide = () => mqSplit.matches; // the chat split pane needs the wide token: at medium the sidebar leaves too little room
  const scrollY = () => window.scrollY;
  const scrollToY = y => window.scrollTo(0, y);

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = s => String(s).toLowerCase().replace(/ё/g, 'е').trim();
  const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; };
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = () => new Date();
  const hhmm = d => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const momById = id => D.moms.find(m => m.id === id);
  // Where a walking mom is now: the server says it; in the demo she walks at her usual place.
  const walkZone = w => w.zone !== undefined ? w.zone : (momById(w.mom) || {}).zone;
  // A place's name, or '' when the place is not on this district's scheme (a mom from the server may have none).
  const zoneName = id => { if (!id) return ''; const z = D.zones.concat(S.places).find(x => x.id === id); return z ? z.name : ''; };
  // Places of the district: the set zones plus places moms added (yours are in S.places). Reported ones are hidden for you.
  const subActive = () => !!(S.sub && S.sub.active);
  const placeKey = () => S.district || (S.city && S.city.id) || '';
  const allZones = () => D.zones.concat(S.places.filter(p => !p.dist || p.dist === placeKey())).filter(z => !S.hiddenPlaces.includes(z.id));
  const zoneById = id => allZones().find(z => z.id === id) || D.zones.concat(S.places).find(z => z.id === id) || D.zones[0];
  // «Место встречи»: место района (zone) или точка на схеме (pin), плюс короткое уточнение. o — прогулка, черновик или выбор.
  // A meeting place is a place of the district (zone), an address (addr: street + house) or a point (pin).
  // full = false: the street without the house number — what moms see before they sign up for a walk.
  // A place of another district comes by its name (o.place); a point of another mom stays hidden until she signs up (o.hasPin).
  const placeName = (o, full = true) => o.zone ? zoneById(o.zone).name : o.place ? o.place : o.addr ? (full && o.addr.n ? `${o.addr.s}, ${o.addr.n}` : o.addr.s) : o.pin || o.hasPin ? 'Точка на карте' : '';
  const placeLabel = (o, full = true) => placeName(o, full) + (o.detail ? ' · ' + o.detail : '');
  // Places you can pick in a list: points (a yard) are not places of the map, so they are not listed.
  const listZones = () => allZones().filter(z => z.kind !== 'point').sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  // The second line of a place in the list: its type when the name doesn't already say it, who named it, who walks there now.
  const placeKind = z => {
    const kind = z.kind && !ikey(z.name).startsWith(ikey(z.kind)) ? z.kind : '';
    const who = z.by === 'me' ? 'добавили вы' : z.by ? `назвала ${(momById(z.by) || {}).name || z.byName || 'мама района'}` : '';
    const n = D.walkingNow.filter(w => !S.blocked.includes(w.mom) && momById(w.mom) && walkZone(w) === z.id).length;
    const live = n ? `сейчас ${plural(n, ['гуляет', 'гуляют', 'гуляют'])} ${n} ${plural(n, ['мама', 'мамы', 'мам'])}` : '';
    const s = [kind, who, live].filter(Boolean).join(' · ');
    return s && s.charAt(0).toUpperCase() + s.slice(1);
  };
  const ico = p => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    near: ico('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    walks: ico('<path d="M3 6h2.2l1.6 4"/><path d="M6.8 10H20a7 7 0 0 1-7 6H10a4 4 0 0 1-3.2-6z"/><path d="M13 10V4a6 6 0 0 1 6 6"/><circle cx="9" cy="19.5" r="1.6"/><circle cx="17" cy="19.5" r="1.6"/>'),
    chats: ico('<path d="M4 5h16v11H9.5L4 20z"/>'),
    list: ico('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>'),
    moon: ico('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
    user: ico('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
    check: ico('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    back: ico('<path d="M15 5l-7 7 7 7"/>'),
    chev: ico('<path d="M9 5l7 7-7 7"/>'),
    send: ico('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
    dots: ico('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    shield: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>'),
    lock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    locate: ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>'),
    plus: ico('<path d="M12 5v14M5 12h14"/>'),
    home: ico('<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/>'),
    filter: ico('<path d="M4 6h16M7 12h10M10 18h4"/>'),
    search: ico('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
    rows: ico('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h1M4 12h1M4 18h1"/>'),
    scheme: ico('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'),
    eye: ico('<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    info: ico('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
    x: ico('<path d="M7 7l10 10M17 7L7 17"/>'),
    face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="11" r="6.5"/><path d="M9.5 10v.5M14.5 10v.5M10 13.5c1.2 1 2.8 1 4 0"/><path d="M5.5 21c1-2.5 3.5-4 6.5-4s5.5 1.5 6.5 4"/></svg>'
  };
  const chev = `<span class="chev">${I.chev}</span>`;
  // Every mom in the app is verified, so no tick next to names (owner, 16.12). Next to the name goes «walking now».
  const walkMark = `<span class="walk-mark" role="img" aria-label="Гуляет сейчас"></span>`;
  const ava = (name, hue, cls = '') => `<span class="ava ${cls}" style="--ab:light-dark(hsl(${hue} 45% 86%),hsl(${hue} 32% 26%));--af:light-dark(hsl(${hue} 45% 24%),hsl(${hue} 50% 86%))" aria-hidden="true">${esc((name || '?').slice(0, 1).toUpperCase())}</span>`;
  const myAva = cls => ava(S.name || 'Я', 152, cls);
  const iconBtn = (act, label, icon, extra = '', cls = '') => `<button class="icon-btn ${cls}" data-act="${act}" aria-label="${esc(label)}" data-tip="${esc(label)}" ${extra}>${icon}</button>`;
  // Every day carries its date, today and tomorrow too (owner, 16.12): «Сегодня, 16 декабря», «Пятница, 18 декабря».
  // Short form for chips: «Сегодня, 16 дек», «Пт, 18 дек».
  const dayLabel = (off, short) => {
    const d = now(); d.setDate(d.getDate() + off);
    const date = d.toLocaleDateString('ru-RU', { day: 'numeric', month: short ? 'short' : 'long' }).replace(/\.$/, '');
    const day = off === 0 ? 'сегодня' : off === 1 ? 'завтра' : d.toLocaleDateString('ru-RU', { weekday: short ? 'short' : 'long' });
    return `${day.charAt(0).toUpperCase() + day.slice(1)}, ${date}`;
  };

  // ---------- state ----------
  const fresh = () => ({
    onboarded: false, city: null, area: '', district: null, kids: [], name: '', interests: [], times: [], verified: false,
    // Регистрация: вход, согласие и подтверждение до анкеты. Ребёнок — возраст (хранится как месяц и год рождения) и пол; другим мамам виден диапазон.
    phone: '', signedIn: false, consentAt: '', verifiedAt: '', children: [], pending: {},
    walking: null, answered: false, joined: [], going: ['w2'], myWalks: [], done: {},
    chats: clone(D.chats), unread: { anya: 1 }, blocked: [], safetySeen: {}, msgDraft: {}, walkDraft: null,
    // P0 из опроса: статус видимости (видны без адреса — 8 из 16, только на прогулке — 4, скрыто — для остальных),
    // уведомления выборочно (7 из 16 уходят от лишних), чат только после взаимного подтверждения.
    visibility: 'plan', verifyBy: '', contacts: ['anya'], requestsIn: clone(D.requestsIn), requestsOut: {},
    filters: { wide: false, ages: [], interests: [], zones: [], times: [], q: '' }, momsView: 'list', tips: {}, introSeen: false,
    settings: { invites: true, walkers: false }, meetAsk: null, walkTab: 'soon', todoTab: 'all', lastZone: 'park',
    places: [], hiddenPlaces: [], joinIntent: [], recentPlaces: [],
    sub: { active: false } // demo subscription: a map point for a new walk
  });
  // Ребёнок хранится как месяц и год рождения; диапазон для подбора считается на сегодня.
  const today = () => { const d = now(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const ageMonths = c => R.ageMonths(c, now());
  const rangeOf = R.rangeOf;
  const kidAgeText = c => {
    const n = ageMonths(c), y = Math.floor(n / 12), m = n % 12;
    const age = y ? `${y} ${plural(y, ['год', 'года', 'лет'])}${m ? ` ${m} мес` : ''}` : n ? `${n} мес` : 'до месяца';
    return (c.sex ? `${SEX[c.sex]}, ` : '') + age;
  };
  const SEX = { boy: 'сын', girl: 'дочка' };
  const syncKids = () => { if (S.children.length) S.kids = [...new Set(S.children.map(c => rangeOf(ageMonths(c))))]; };
  const kidsText = () => S.children.length ? S.children.map(kidAgeText).join(' и ') : S.kids.join(', ');
  const verifierName = id => (D.verifiers.find(v => v.id === id) || D.verifiers[0]).via;
  // Where the name came from, «из …»: the name is set by verification only, so moms can trust it.
  const nameSrc = id => (D.verifiers.find(v => v.id === id) || {}).from || 'сервиса подтверждения';
  // Район — только из списка города. district: id района, '' — весь город, null — ещё не выбран.
  const WHOLE = 'Весь город';
  const cityRec = c => c ? D.cities.find(x => (c.id && x.id === c.id) || x.name === c.name) : null;
  const districtsOf = c => {
    const list = (cityRec(c) || {}).districts || [];
    return list.slice().sort((a, b) => (a.kind === 'local') - (b.kind === 'local') || a.name.localeCompare(b.name, 'ru'));
  };
  const cityRef = c => ({ id: c.id, name: c.name, region: c.region, lat: c.lat, lon: c.lon });
  const placeText = () => S.district ? `${S.area}, ${cityName()}` : `${cityName()}, весь город`;
  const areaIn = () => S.district ? `в районе «${S.area}»` : `в городе ${cityName()}`;
  let S = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) {
      S = Object.assign(fresh(), saved);
      // Older saves: the on/off «Показывать меня» becomes a status; chats that already exist count as accepted contacts.
      if (saved.settings && saved.settings.visible === false && !saved.visibility) S.visibility = 'hidden';
      S.settings = { invites: true, walkers: false, ...(saved.settings && 'invites' in saved.settings ? saved.settings : {}) };
      S.filters = Object.assign(fresh().filters, saved.filters || {});
      if (!saved.contacts) S.contacts = Object.keys(S.chats).filter(k => !k.startsWith('g-'));
      if (saved.onboarded && !('introSeen' in saved)) S.introSeen = true;
      // Saves from before sign-up existed: a finished profile counts as signed in and verified through Госуслуги.
      // Video selfie is gone (it would be biometrics on our side), so those profiles move to Госуслуги too.
      if (saved.onboarded && !('signedIn' in saved)) Object.assign(S, { signedIn: true, verified: true, consentAt: today(), verifiedAt: today() });
      if (S.verifyBy === 'video' || (S.verified && !S.verifyBy)) S.verifyBy = 'gos';
      if (!Array.isArray(saved.children)) S.children = [];
      // Older saves: the city kept every field, the district was free text. Text that names a district in the list
      // becomes it; in a city without a list it becomes the whole city; anything else is asked again from the list.
      if (S.city && !S.city.custom && cityRec(S.city)) S.city = cityRef(cityRec(S.city));
      if (!('district' in saved) && S.area) {
        const hit = districtsOf(S.city).find(d => [d.name, d.name.replace(/ район$/, '')].some(n => norm(n) === norm(S.area)));
        if (hit) Object.assign(S, { district: hit.id, area: hit.name });
        else if (!districtsOf(S.city).length) Object.assign(S, { district: '', area: WHOLE });
        else Object.assign(S, { district: null, area: '' });
      }
    }
  } catch (e) { /* storage blocked: start fresh */ }
  // The search text is not saved: it can hold a street.
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...S, filters: { ...S.filters, q: '' } })); } catch (e) { /* ignore */ } };
  syncKids(); save();

  // ---------- Сервер ----------
  // Прототип открыт с нашего сервера (server/): вход, подтверждение и анкета идут через API, сервер проверяет всё заново.
  // На GitHub Pages сервера нет — прототип работает в браузере, как раньше. API.on решается при запуске по api/health.
  const API = { on: false, dev: false, code: '' };
  const CONSENT_V = '2026-12';
  const api = async (method, path, body) => {
    const res = await fetch('api/' + path, { method, credentials: 'same-origin', headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch (e) { /* empty answer */ }
    if (!res.ok) throw Object.assign(new Error(data.error || `http_${res.status}`), { status: res.status, code: data.error || '', data });
    return data;
  };
  // Texts for the server's answers; the rules behind them are the prototype's own (js/rules.js).
  const API_ERR = {
    bad_phone: 'Введите номер мобильного: 10 цифр после +7',
    sms_unavailable: 'Вход по SMS пока не подключён. Войдите через Госуслуги или попробуйте позже.',
    code_wrong: 'Код не подошёл. Проверьте SMS или запросите новый код',
    code_expired: 'Код устарел или попыток больше нет. Запросите новый код',
    phone_taken: 'Этот номер уже привязан к другому аккаунту. Войдите с ним или укажите другой номер.',
    same_phone: 'Это ваш текущий номер. Введите новый.',
    verify_unavailable: 'Подтверждение пока не подключено. Попробуйте позже.',
    signin: 'Войдите заново: сессия закончилась.',
    interest_unsafe: 'Ссылки, номера телефонов и контакты в интересах нельзя — так мы бережём безопасность мам.',
    about_unsafe: 'Без ссылок и номеров телефонов — так мы бережём безопасность мам.'
  };
  const apiErr = e => e && e.code === 'too_often'
    ? `Слишком часто. Попробуйте через ${Math.max(1, Math.ceil((e.data.retryAfter || 60) / 60))} мин.`
    : (e && API_ERR[e.code]) || (!e || !e.status || e.status >= 500 ? 'Сервер не отвечает. Проверьте интернет и попробуйте ещё раз.' : 'Не получилось сохранить. Попробуйте ещё раз.');
  // What the server knows about the mom goes into S; tabs, filters, tips and the checklist stay in this browser.
  const applyMe = me => {
    const city = !me.city ? null : me.city.custom ? { name: me.city.name, region: '', custom: true } : cityRef(cityRec(me.city) || me.city);
    Object.assign(S, {
      meId: me.id, signedIn: true, phone: me.phone || '', name: me.name || '', verified: !!me.verifiedBy, verifyBy: me.verifiedBy || '',
      verifiedAt: me.verifiedAt || '', consentAt: me.consentAt || '', city, district: me.district === undefined ? null : me.district,
      area: me.area || '', children: me.children || [], interests: me.interests || [], times: me.times || [],
      visibility: me.visibility === 'hidden' ? 'hidden' : 'plan', settings: { ...S.settings, ...(me.settings || {}) },
      onboarded: !!me.onboarded, sub: { active: !!(me.sub && me.sub.active) }
    });
    syncKids();
  };
  // Signed out or deleted: nothing about the mom stays in the browser; screen settings do.
  const signedOutLocal = () => {
    if (typeof liveClose === 'function') liveClose();
    const keep = { tips: S.tips, introSeen: S.introSeen, momsView: S.momsView, walkTab: S.walkTab, todoTab: S.todoTab };
    S = Object.assign(fresh(), keep);
    if (API.on) noDemo();
    save();
  };
  // The profile fields the server keeps. An empty list of children is not sent: the child step has not been passed yet.
  const profileOut = () => ({
    ...(S.city ? { city: S.city.custom ? { name: S.city.name, custom: true } : { id: S.city.id } } : {}),
    district: S.district === undefined ? null : S.district,
    ...(S.children.length ? { children: S.children } : {}),
    interests: S.interests, times: S.times, visibility: S.visibility, settings: { invites: !!S.settings.invites, walkers: !!S.settings.walkers }
  });
  // Saves the profile on the server. false — not saved, the mom has been told why.
  const pushProfile = async (extra = {}) => {
    if (!API.on) return true;
    try { applyMe((await api('PATCH', 'me', { ...profileOut(), ...extra })).me); save(); return true; }
    catch (e) { if (e.status === 401) { signedOutLocal(); go('welcome'); } toast(apiErr(e)); return false; }
  };
  // This browser's Госуслуги account in development: the same one every time, so signing in again finds the profile.
  const gosSub = () => {
    try { let v = localStorage.getItem('mf-gos-sub'); if (!v) { v = 'dev-' + crypto.randomUUID(); localStorage.setItem('mf-gos-sub', v); } return v; }
    catch (e) { return 'dev-' + Date.now(); }
  };
  // ---------- «Рядом» с сервера: мамы, кто гуляет, блокировки ----------
  // With the server there are no demo moms, walks or chats: everything about other moms comes from it.
  const noDemo = () => {
    D.moms = []; D.walkingNow = []; D.walks = []; D.chats = {}; D.requestsIn = [];
    chatIds = {}; fullChats = {}; chatTitles = {};
    Object.assign(S, { going: [], contacts: [], chats: {}, unread: {}, requestsIn: [], requestsOut: {}, joined: [], meetAsk: null, answered: false, myWalks: [] });
  };
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const sinceText = ym => {
    const [y, m] = String(ym || '').split('-').map(Number);
    if (!y || !m) return '';
    return `с ${MONTHS_GEN[m - 1]}${y !== now().getFullYear() ? ` ${y}` : ''}`;
  };
  const hueOf = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const KID_NOTE = { boy: 'сын', girl: 'дочь' };
  const knownZone = id => !!id && (D.zones.some(z => z.id === id) || S.places.some(p => p.id === id));
  // A mom from the server in the shape the screens know: name cases for «Позвать Аню», the child's age range only.
  const momFrom = u => {
    const c = R.cases(u.name);
    const kidNote = (u.kids || []).map(k => (k.sex ? `${KID_NOTE[k.sex]}, ` : '') + k.range).join(' и ') || 'малыш';
    return { id: u.id, name: c.name, gen: c.gen, dat: c.dat, acc: c.acc, ins: c.ins, kid: ((u.kids || [])[0] || {}).range || '', kidNote,
      zone: knownZone(u.zone) ? u.zone : null, hue: hueOf(u.id), about: u.about || '', interests: u.interests || [], times: u.times || [],
      walks: 0, since: sinceText(u.since), near: !!u.near };
  };
  // Where another mom walks now: a place of this scheme, or her area shown as «Двор» (never her point), or nothing.
  const walkerFrom = (x, areas) => {
    let zone = knownZone(x.zone) ? x.zone : null;
    if (!zone && x.area && G && x.scheme === G.id) { zone = `area-${x.mom}`; areas.push({ id: zone, name: 'Двор', kind: 'point', x: x.area.x, y: x.area.y, area: true }); }
    return { mom: x.mom, zone, ago: x.ago, left: x.left, note: x.note || '' };
  };
  const walkingFrom = mine => mine ? { zone: mine.zone, pin: mine.pin, detail: mine.detail || '', note: mine.note || '', until: mine.until } : null;
  // A walk from the server: its day and time in this phone's calendar, «me» for my own id.
  const dayOff = d => { const t = now(); return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000); };
  const walkFrom = x => {
    // A house or point is drawn only on the organiser's own scheme: on another district's scheme it would land in the wrong spot.
    const at = new Date(x.at), me = id => id === S.meId ? 'me' : id, here = !!G && x.scheme === G.id;
    return { id: x.id, day: dayOff(at), time: hhmm(at), title: x.title, zone: knownZone(x.zone) ? x.zone : null, place: knownZone(x.zone) ? '' : x.place || '',
      pin: here ? x.pin || null : null, hasPin: !!(x.pin || x.area), addr: x.addr ? (here ? x.addr : { s: x.addr.s, n: x.addr.n }) : null, detail: x.detail || '', host: me(x.host), age: x.age,
      going: (x.going || []).map(me), indoor: !!x.indoor, cancelled: !!x.cancelled };
  };
  const placeFrom = x => ({ id: x.id, name: x.name, x: x.x, y: x.y, by: x.mine ? 'me' : x.by, byName: x.byName || '', dist: placeKey() });
  // When a walk starts: the chosen day from today, at the chosen time, in this phone's time zone.
  const walkAt = (day, time) => { const [h, m] = time.split(':').map(Number), d = now(); d.setDate(d.getDate() + day); d.setHours(h, m, 0, 0); return d.toISOString(); };
  // Chats and requests in the prototype's keys: her id for a chat with a mom, «g-<walk>» for a walk's chat.
  // chatIds: key → the server's chat; fullChats: key → the last message of a chat loaded in full (others hold only their last).
  let chatIds = {}, fullChats = {}, chatTitles = {};
  const msgFrom = x => ({ id: x.id, who: x.from === S.meId ? 'me' : x.from, name: x.name || '', text: x.text, t: hhmm(new Date(x.at)) });
  const applyChats = (list, reqs) => {
    const asked = new Set(Object.keys(S.requestsOut)), chats = {}, unread = {};
    chatIds = {}; chatTitles = {};
    for (const c of list) {
      const k = c.kind === 'pair' ? c.with : 'g-' + c.walk, last = c.last ? c.last.id : '';
      chatIds[k] = c.id; unread[k] = c.unread; if (c.title) chatTitles[k] = c.title;
      if (fullChats[k] === last && S.chats[k]) chats[k] = S.chats[k];
      else { chats[k] = c.last ? [msgFrom(c.last)] : []; delete fullChats[k]; }
    }
    S.chats = chats; S.unread = unread;
    S.contacts = list.filter(c => c.kind === 'pair').map(c => c.with);
    S.requestsIn = reqs.in.map(r => ({ id: r.id, mom: r.from, text: r.text, t: hhmm(new Date(r.at)), join: r.join }));
    S.requestsOut = Object.fromEntries(reqs.out.map(r => [r.to, { id: r.id, text: r.text, t: hhmm(new Date(r.at)), join: r.join }]));
    return S.contacts.filter(id => asked.has(id)); // she accepted while you were away
  };
  let nearbyJob = null, blockedNames = {};
  const syncNearby = () => {
    if (!API.on || !S.onboarded) return Promise.resolve(false);
    nearbyJob ??= (async () => {
      try {
        const [m, w, b, wk, pl, rq, ch] = await Promise.all(['moms', 'walking', 'blocks', 'walks', 'places', 'requests', 'chats'].map(p => api('GET', p)));
        const areas = [];
        D.zones = D.zones.filter(z => !z.area);
        D.moms = m.moms.map(momFrom);
        D.walkingNow = w.walking.map(x => walkerFrom(x, areas)).filter(x => momById(x.mom));
        D.zones = D.zones.concat(areas);
        S.blocked = b.blocked.map(x => x.id); blockedNames = Object.fromEntries(b.blocked.map(x => [x.id, x.name]));
        S.walking = walkingFrom(w.mine);
        S.places = pl.places.map(placeFrom); // before the walks: a walk at an own place needs it known
        const was = D.walks.filter(x => S.going.includes(x.id)), walks = wk.walks.map(walkFrom).filter(x => x.day >= 0);
        D.walks = walks.filter(x => x.host !== 'me'); S.myWalks = walks.filter(x => x.host === 'me');
        S.going = walks.filter(x => x.going.includes('me')).map(x => x.id);
        const accepted = applyChats(ch.chats, rq);
        const gone = was.filter(x => !x.cancelled && !walks.some(y => y.id === x.id && !y.cancelled) && new Date(walkAt(x.day, x.time)) > now());
        save();
        for (const x of gone) toast(`Прогулку «${x.title}» отменили`, walks.some(y => y.id === x.id) ? { to: 'chat-g-' + x.id, label: 'Открыть чат' } : { to: 'walks', label: 'Открыть прогулки' });
        for (const id of accepted) { const mm = momById(id); if (mm) toast(`${mm.name} приняла запрос. Теперь можно писать.`, { to: 'chat-' + id, label: 'Открыть чат' }); }
        return true;
      } catch (e) { if (e.status === 401) { liveClose(); signedOutLocal(); go('welcome'); } return false; }
      finally { nearbyJob = null; }
    })();
    return nearbyJob;
  };
  // Live updates: the server only says what changed; the app asks again, and the server checks who may see what.
  let ws = null, wsTry = 0, wsWait = null, liveTimer = null;
  const LIVE_SCREENS = ['home', 'moms', 'walks', 'chats'];
  const onLive = () => {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(async () => {
      if (!(await syncNearby()) || sheetRoot.innerHTML) return;
      // An open chat with a new last message is loaded in full again; the rest only redraw.
      if (current.startsWith('chat-')) { const k = current.slice(5); if (fullChats[k] === undefined) loadChat(k); else rerenderChat(); return; }
      if (LIVE_SCREENS.includes(current) || current.startsWith('mom-')) rerender();
    }, 300);
  };
  const liveConnect = () => {
    if (!API.on || !S.onboarded || ws) return;
    clearTimeout(wsWait);
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}api/live`); }
    catch (e) { ws = null; return; }
    ws.onopen = () => { wsTry = 0; };
    ws.onmessage = () => onLive();
    ws.onclose = () => { ws = null; if (API.on && S.onboarded && S.signedIn) wsWait = setTimeout(liveConnect, Math.min(30000, 1000 * 2 ** wsTry++)); };
  };
  const liveClose = () => { clearTimeout(wsWait); if (ws) { const w = ws; ws = null; w.onclose = null; w.close(); } };
  // After signing in, finishing the profile or opening the app: other moms and live updates.
  const afterSignIn = async () => { if (!API.on || !S.onboarded) return; await syncNearby(); liveConnect(); };

  const detectServer = async () => {
    try {
      const res = await fetch('api/health', { headers: { accept: 'application/json' } });
      const h = res.ok ? await res.json() : null;
      if (!h || h.ok !== true) return;
      Object.assign(API, { on: true, dev: !!h.dev });
      noDemo();
      try { applyMe((await api('GET', 'me')).me); } catch (e) { if (S.signedIn || S.onboarded) signedOutLocal(); }
      save();
    } catch (e) { /* no server: the prototype works in the browser */ }
  };
  let current = 'welcome';
  let draft = {};
  let aboutSnap = null;
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  // iOS and Android open their own share sheet; a desktop browser copies the text instead.
  const canShare = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;
  const visibleMoms = () => D.moms.filter(m => !S.blocked.includes(m.id));
  const matches = m => S.kids.includes(m.kid);
  const liveOf = id => S.blocked.includes(id) ? null : D.walkingNow.find(w => w.mom === id) || null;
  // Интересы совпадают, если текст тот же или смысл тот же: общая тема из списка или общий корень слова у двух своих интересов.
  // В продукте сравнение по смыслу делает сервер; здесь — словарь тем, чтобы показать поведение.
  const ikey = R.ikey;
  const TOPICS = {
    'Долгие прогулки': ['прогул', 'гуля', 'ходьб', 'ходит', 'парк', 'лес', 'поход', 'пешк'],
    'Кофе с собой': ['кофе', 'кофей', 'чай', 'чаепит', 'капучин', 'латте'],
    'Слинг': ['слинг', 'переноск', 'эргорюкзак', 'ношени'],
    'Спорт с коляской': ['спорт', 'бег', 'фитнес', 'трениров', 'зарядк', 'скандинав', 'велосип', 'плаван'],
    'Книги': ['книг', 'чтени', 'читат', 'читаю', 'литератур', 'аудиокниг'],
    'Развивашки': ['развив', 'монтессори', 'занятия', 'игры', 'игра', 'творчеств', 'рисов', 'лепк', 'музык'],
    'Йога после родов': ['йог', 'пилатес', 'растяжк', 'восстановл', 'медитац'],
    'Готовка': ['готовк', 'готовл', 'готовит', 'рецепт', 'кулинар', 'выпеч', 'прикорм'],
    'Фото': ['фото', 'съемк', 'фотограф'],
    'Работа в декрете': ['работ', 'фриланс', 'удален', 'бизнес', 'карьер', 'подработ', 'заработ'],
    'Двойняшки': ['двойн', 'близнец', 'тройн', 'погодк'],
    'Особые дети': ['особые', 'особых', 'аутизм', 'дцп', 'инвалид', 'синдром']
  };
  const STOP = new Set(['после', 'перед', 'вместе', 'люблю', 'очень', 'интерес', 'детьми', 'детей', 'малыш', 'малыша', 'малышом', 'мамы', 'мама', 'для']);
  const topicsOf = t => { const k = ikey(t), ws = k.split(' '); return Object.keys(TOPICS).filter(p => ikey(p) === k || TOPICS[p].some(x => ws.some(w => w.startsWith(x)))); };
  const stems = t => ikey(t).split(' ').filter(w => w.length >= 4 && !STOP.has(w)).map(w => w.slice(0, 5));
  const sameInterest = (a, b) => {
    if (ikey(a) === ikey(b)) return true;
    const ta = topicsOf(a); if (topicsOf(b).some(x => ta.includes(x))) return true;
    // Две своих формулировки без темы из списка: общий корень слова («Вязание» и «Вязание спицами»).
    if (D.interests.includes(a) || D.interests.includes(b)) return false;
    const sa = stems(a); return stems(b).some(x => sa.includes(x));
  };
  const common = m => m.interests.filter(i => S.interests.some(j => sameInterest(i, j)));
  const status = () => S.walking ? 'now' : S.visibility;
  const VIS = {
    now: ['Гуляю сейчас', 'Мамы района видят зону, где вы гуляете, пока не закончите прогулку.'],
    plan: ['Планирую прогулку', 'Мамы района видят ваш профиль и прогулки, на которые вы записаны. Где вы сейчас, не видно.'],
    hidden: ['Скрыта', 'Вас нет в разделе «Поблизости». Вас видят только мамы из ваших чатов и прогулок.']
  };
  const isContact = id => S.contacts.includes(id);
  const relation = id => isContact(id) ? 'contact' : S.requestsOut[id] ? 'out' : S.requestsIn.some(r => r.mom === id) ? 'in' : 'none';
  const FILTERS = [['ages', 'Возраст ребёнка'], ['interests', 'Интересы'], ['zones', 'Место прогулки'], ['times', 'Время прогулки']];
  const filterCount = () => (S.filters.wide ? 1 : 0) + FILTERS.reduce((n, [k]) => n + S.filters[k].length, 0);
  // Five filters from the survey (район, возраст, интересы, место, время) stay free; anything beyond them is the paid P2 «расширенный поиск».
  const momsFiltered = () => {
    const f = S.filters, q = norm(f.q);
    return visibleMoms().filter(m => (f.wide || !m.near)
      && (!f.ages.length || f.ages.includes(m.kid))
      && (!f.interests.length || m.interests.some(i => f.interests.includes(i)))
      && (!f.zones.length || f.zones.includes(m.zone))
      && (!f.times.length || m.times.some(t => f.times.includes(t)))
      && (!q || norm([m.name, m.about, m.interests.join(' ')].join(' ')).includes(q)))
      .sort((a, b) => near ? nearM(a) - nearM(b) || (!!liveOf(b.id) - !!liveOf(a.id))
        : (!!liveOf(b.id) - !!liveOf(a.id)) || (matches(b) - matches(a)) || (common(b).length - common(a).length));
  };
  // Metres from the street or place in the search to the mom's usual place.
  const nearM = m => { const z = m.zone && zoneName(m.zone) ? zoneById(m.zone) : null; return z ? GEO.distM(geoK(), near.pts, z.x, z.y) : Infinity; };
  const cityName = () => S.city ? S.city.name : '';
  const region = () => S.city && S.city.region ? S.city.region : '';
  const allWalks = () => D.walks.concat(S.myWalks).filter(w => !S.blocked.includes(w.host));
  // Everything after #chat- or #mom- comes from a link anyone can send, so it is checked against real data.
  const openMom = id => !!momById(id) && !S.blocked.includes(id);
  const openChat = id => API.on && id.startsWith('g-') ? Object.hasOwn(chatIds, id)
    : id.startsWith('g-')
    ? allWalks().some(w => 'g-' + w.id === id && (Object.hasOwn(S.chats, id) || S.going.includes(w.id) || w.host === 'me'))
    : openMom(id) && isContact(id);
  // Drop chats planted by old links: before this check any id in a link created one. Chats with blocked moms stay hidden, not deleted.
  for (const k of Object.keys(S.chats)) if (!momById(k) && !D.walks.concat(S.myWalks).some(w => 'g-' + w.id === k)) delete S.chats[k];
  const defaultTime = () => S.times.includes('Утром') ? '10:00' : S.times.includes('Вечером') ? '17:00' : S.times.includes('Днём') ? '13:00' : '11:00';

  const DEMO_NOTE = 'Демо-профиль: имя, мамы и переписка вымышлены и хранятся только в этом браузере.';
  const demoFill = () => {
    if (S.onboarded) return;
    const born = now(); born.setDate(1); born.setMonth(born.getMonth() - 8);
    Object.assign(S, { demo: true, onboarded: true, signedIn: true, consentAt: today(), verified: true, verifyBy: 'gos', verifiedAt: today(), introSeen: true,
      city: cityRef(D.cities.find(c => c.name === 'Екатеринбург')), district: 'ekaterinburg/akademicheskiy', area: 'Академический район', children: [{ m: born.getMonth() + 1, y: born.getFullYear() }],
      name: 'Ирина', interests: ['Долгие прогулки', 'Кофе с собой'], times: ['Днём'] });
    syncKids(); save();
    toast('Заполнили демо-профиль, чтобы показать экран');
  };

  // ---------- pieces ----------
  const steps = n => `<div class="steps" role="img" aria-label="Шаг ${n} из 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const bar = (backTo, backLabel, primary) => `<div class="bar"><a class="btn ghost" href="#${backTo}">${backLabel}</a>${primary || ''}</div>`;
  const WIZ = [
    ['verify', 'Подтверждение', 'Подтверждённый профиль защищает от фейков: в приложении только настоящие мамы. Через Госуслуги, MAX, Сбер ID, Т-ID, ВТБ ID или Альфа ID.'],
    ['city', 'Город', 'Покажем мам и прогулки рядом с вами. Работает в любом городе России.'],
    ['area', 'Район и видимость', 'Другие мамы видят только район, а во время прогулки — зону: двор, парк или набережную. Адрес мы не спрашиваем, геопозиция не нужна.'],
    ['child', 'Ребёнок', 'С ровесниками проще гулять: похожий режим сна и одни и те же площадки. Достаточно возраста — дату рождения мы не спрашиваем.'],
    ['about', 'О себе', 'Имя и интересы помогают начать разговор. Их видят только проверенные мамы.']
  ];
  // Form (wizard): step list on the left from 768px, the form on the right. Edits after sign-up are a plain Form page.
  const wizard = (n, inner, cls = '') => {
    if (S.onboarded && [2, 3, 4, 5].includes(n)) return `<div class="scr form has-bar ${cls}">${inner}</div>`;
    const list = WIZ.map(([id, t], i) => {
      const k = i + 1, st = k < n ? 'done' : k === n ? 'now' : '';
      const body = `<span class="num">${k < n ? I.check : k}</span><span>${t}</span>`;
      return `<li class="${st}">${k < n ? `<a href="#${id}">${body}</a>` : `<span class="li" ${k === n ? 'aria-current="step"' : ''}>${body}</span>`}</li>`;
    }).join('');
    return `<div class="wiz"><aside class="wiz-side" aria-label="Шаги регистрации">
      <a class="brand" href="#welcome"><svg class="logo" aria-hidden="true" focusable="false"><use href="#logo"></use></svg>MommyFlow</a>
      <ol class="wiz-steps">${list}</ol>
      <div class="wiz-why"><h2>Зачем этот шаг</h2><p>${WIZ[n - 1][2]}</p></div>
      <p class="wiz-foot">${I.shield}<span>Без адреса и фото детей. Каждую маму проверяют Госуслуги, MAX или банк.</span></p>
    </aside><div class="wiz-main"><div class="scr wizard has-bar ${cls}">${inner}</div></div></div>`;
  };
  const barAct = (act, label, primary) => `<div class="bar"><button class="btn ghost" data-act="${act}">${label}</button>${primary}</div>`;
  const chipGroup = (id, label, items, isOn, act, req) => `<div class="field"><span class="lbl" id="${id}-lbl">${label}${req ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(необязательно)</span>'}</span>
    <div class="chips" role="group" aria-labelledby="${id}-lbl" id="${id}">${items.map(([v, l]) => `<button class="chip ${isOn(v) ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${isOn(v)}">${esc(l)}</button>`).join('')}</div></div>`;

  const welcomeArt = () => {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const block = (x, y, w, h) => {
      let win = '';
      for (let r = y + 14; r < y + h - 18; r += 22) for (let c = x + 10; c < x + w - 12; c += 18) win += `<rect x="${c}" y="${r}" width="9" height="12" rx="1.5" fill="${rnd() > 0.72 ? 'var(--lamp)' : 'var(--house-top)'}"/>`;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="var(--house)"/><rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="var(--scr)"/>${win}`;
    };
    const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-3" y="-6" width="6" height="12" fill="var(--house)"/><path d="M0 -92 L22 -52 H12 L30 -20 H17 L38 6 H-38 L-17 -20 H-30 L-12 -52 H-22 Z" fill="var(--tree)"/><path d="M0 -92 L10 -74 L4 -76 L0 -70 L-4 -76 L-10 -74 Z M-16 -40 H16 L12 -46 H-12 Z" fill="var(--scr)" opacity=".9"/></g>`;
    const stroller = (x, y, col) => `<g transform="translate(${x} ${y})"><path d="M-2 -30 A26 26 0 0 1 24 -56 V-30 Z" fill="${col}"/><rect x="-4" y="-34" width="50" height="20" rx="10" fill="${col}"/><path d="M44 -26 L60 -52 H68" stroke="var(--ink)" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M8 -14 L4 -6 M34 -14 L38 -6" stroke="var(--ink)" stroke-width="3"/><circle cx="4" cy="-4" r="7" fill="var(--ink)"/><circle cx="38" cy="-4" r="7" fill="var(--ink)"/><circle cx="4" cy="-4" r="2.5" fill="var(--scr)"/><circle cx="38" cy="-4" r="2.5" fill="var(--scr)"/></g>`;
    return `<svg viewBox="0 0 390 330" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Двор зимой: дома, ёлки, фонарь и две коляски рядом">
      ${block(14, 70, 112, 200)}${block(140, 34, 96, 236)}${block(252, 92, 124, 178)}
      <path d="M0 258 Q195 238 390 258 V330 H0 Z" fill="var(--scr)"/>
      <path d="M0 304 Q190 270 390 296 V330 H0 Z" fill="var(--house-top)"/>
      ${pine(44, 268, 1)}${pine(352, 266, 1.15)}${pine(318, 262, .7)}
      <circle cx="206" cy="182" r="54" fill="var(--lamp)" opacity=".22"/>
      <rect x="203" y="186" width="6" height="104" rx="3" fill="var(--ink)"/>
      <path d="M194 186 H218 L212 172 H200 Z" fill="var(--ink)"/>
      <circle cx="206" cy="190" r="7" fill="var(--lamp)"/>
      ${stroller(96, 306, 'var(--pine)')}${stroller(252, 300, 'hsl(205 38% 52%)')}
    </svg>`;
  };

  // The scheme is another view of the same list, so the same search and filters apply.
  const zoneCounts = () => {
    const counts = {}, shown = new Set(momsFiltered().map(m => m.id));
    D.walkingNow.filter(w => shown.has(w.mom)).forEach(w => { const z = walkZone(w); if (z) counts[z] = (counts[z] || 0) + 1; });
    if (S.walking && S.walking.zone) counts[S.walking.zone] = (counts[S.walking.zone] || 0) + 1;
    return counts;
  };
  const labelPos = z => { const l = GEO.labelAt(z.name, z.x, z.y); return [l.lx, l.ly]; };
  // o.pick — a scheme to choose on (no counts, no yard point); o.sel — the chosen place; o.pin — a point, drawn with id o.pinId; o.tap === false — not tappable.
  // Which places the scheme shows (owner, 21.12: «очень много точек … теряемся при ориентировании»). On a real district a
  // place gets a mark and a name only when it means something to the mom: moms walk there now, it is her walk or her own
  // place, she searched for it or chose it. A few big places stay as faint names to find the way: no mark, not a button.
  // Every place is still in the list and the search. The example drawing (no district file) shows its six places as before.
  const LANDMARKS = 4, LANDMARK_KINDS = ['Парк', 'Набережная', 'Сквер', 'Сад', 'Бульвар', 'Площадь', 'Стадион'];
  // avoid — points the landmarks keep clear of (a chosen point or address, her own walk, the searched street).
  const schemeZones = (pick, sel, avoid = []) => {
    const counts = pick ? {} : zoneCounts(), zs = pick ? listZones() : allZones();
    if (!G) return zs.map(z => ({ z, label: true, n: counts[z.id] || 0 }));
    const shown = z => z.id === sel || (!pick && (!!counts[z.id] || z.by === 'me' || (S.walking && S.walking.zone === z.id) || (near && near.id === z.id)));
    const on = zs.filter(shown);
    const taken = on.map(z => GEO.markBox(z.x, z.y)).concat(on.map(z => GEO.labelAt(z.name, z.x, z.y).box), avoid.map(([x, y]) => GEO.markBox(x, y)));
    const lms = new Set();
    // Landmarks are places people know by name: the biggest named ones, not the ones we named by a street.
    for (const z of zs.filter(z => !shown(z) && !z.g && LANDMARK_KINDS.includes(z.kind)).sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))) {
      if (lms.size >= LANDMARKS) break;
      const { box } = GEO.landmarkAt(z.name, z.x, z.y);
      if (taken.every(b => !GEO.overlap(box, b))) { lms.add(z.id); taken.push(box); }
    }
    return zs.map(z => ({ z, label: shown(z), lm: lms.has(z.id), n: counts[z.id] || 0 }));
  };
  // The example drawing, shown only when the district has no OpenStreetMap file.
  const exampleMap = () => {
    let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    let trees = '';
    for (let i = 0; i < 26; i++) {
      const x = 200 + rnd() * 145, y = 168 + rnd() * 112;
      if (((x - 262) / 56) ** 2 + ((y - 228) / 34) ** 2 < 1) continue;
      trees += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(5 + rnd() * 5).toFixed(1)}" fill="var(--tree)" opacity="${(0.65 + rnd() * 0.35).toFixed(2)}"/>`;
    }
    const house = (x, y, w, h) => `<rect x="${x}" y="${y + 4}" width="${w}" height="${h}" rx="3" fill="var(--house)"/><rect x="${x}" y="${y}" width="${w}" height="${h - 4}" rx="3" fill="var(--house-top)" stroke="var(--house)"/>`;
    return `      <path d="M176 0 C214 30 262 34 360 30 V0 Z" fill="var(--water)"/>
      <path d="M176 0 C214 30 262 34 360 30" fill="none" stroke="var(--road)" stroke-width="6"/>
      <rect x="0" y="146" width="360" height="12" fill="var(--road)"/>
      <rect x="166" y="0" width="12" height="290" fill="var(--road)"/>
      <rect x="192" y="166" width="160" height="118" rx="18" fill="var(--park)"/>
      <ellipse cx="262" cy="228" rx="46" ry="24" fill="var(--water)"/>
      ${trees}
      ${house(18, 58, 42, 70)}${house(124, 58, 34, 70)}${house(62, 40, 60, 24)}
      <circle cx="92" cy="112" r="16" fill="none" stroke="var(--house)" stroke-width="2" stroke-dasharray="3 3"/>
      ${house(20, 172, 86, 40)}
      <rect x="20" y="222" width="130" height="56" rx="10" fill="var(--park)" opacity=".7"/>
      <rect x="40" y="234" width="90" height="32" rx="16" fill="none" stroke="var(--road)" stroke-width="2"/>
      ${house(196, 52, 48, 36)}${house(258, 60, 40, 30)}${house(310, 54, 40, 40)}`;
  };
  const geoK = () => G ? G.k : 6; // metres per scheme unit; the example scheme is about two kilometres wide
  const mapSvg = (o = {}) => {
    const pick = !!o.pick;
    const counts = pick ? {} : zoneCounts();
    // The landing page shows an example with plain kinds of places, not names a real district would not have.
    const LANDING = { yard: 'Двор', park: 'Парк', river: 'Набережная', school: 'Стадион', raduga: 'Площадка', dk: 'Сквер' };
    const wp = !pick && S.walking && S.walking.pin;
    const avoid = [o.pin, o.addr, wp].filter(Boolean).map(p => [p.x, p.y]).concat(!pick && near ? near.pts : []);
    const list = o.landing ? ZONES0.map(z => ({ z: { ...z, name: LANDING[z.id] || z.name }, label: true, n: { yard: 1, park: 2 }[z.id] || 0 })) : schemeZones(pick, o.sel, avoid);
    const zones = list.map(({ z, label, lm, n }) => {
      // A landmark: a faint name where the place is, to find one's way. Other places without moms are not drawn.
      if (lm) { const l = GEO.landmarkAt(z.name, z.x, z.y); return `<text class="landmark" x="${l.lx}" y="${l.ly}" text-anchor="middle">${esc(l.text)}</text>`; }
      if (!label) return '';
      // A place a mom added, or a yard, is an area of about 200 m, never a point.
      const area = z.by || z.kind === 'point' ? `<circle cx="${z.x}" cy="${z.y}" r="24" fill="var(--live)" opacity=".14" stroke="var(--live-edge)" stroke-dasharray="3 4"/>` : '';
      const { lx, ly, text } = GEO.labelAt(z.name, z.x, z.y);
      const mine = pick ? o.sel === z.id : S.walking && S.walking.zone === z.id;
      const glow = n ? `<circle cx="${z.x}" cy="${z.y}" r="34" fill="var(--live)" opacity=".3" filter="url(#soft)"/>` : '';
      const ring = mine ? `<circle cx="${z.x}" cy="${z.y}" r="21" fill="none" stroke="var(--pine)" stroke-width="2.5" stroke-dasharray="4 4"/>` : '';
      const dot = n ? `<circle cx="${z.x}" cy="${z.y}" r="13" fill="var(--live)" stroke="var(--live-edge)"/><text class="count" x="${z.x}" y="${z.y + 4}" text-anchor="middle">${n}</text>`
        : `<circle cx="${z.x}" cy="${z.y}" r="5" fill="var(--muted)" opacity=".5"/>`;
      return `<g>${area}${glow}${ring}${dot}<text x="${lx}" y="${ly}" text-anchor="middle">${esc(text)}</text></g>`;
    }).join('');
    // «Рядом с …» from the search: the street's points, or a ring round the place.
    const nearMark = !pick && near ? `<g id="near-mark">${near.kind === 'street'
      ? near.pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="var(--card)" stroke="var(--pine)" stroke-width="2.5"/>`).join('')
      : `<circle cx="${near.pts[0][0]}" cy="${near.pts[0][1]}" r="24" fill="none" stroke="var(--pine)" stroke-width="2.5"/>`}</g>` : '';
    const addrMark = o.addr ? `<g id="${o.addrId}"><circle cx="${o.addr.x}" cy="${o.addr.y}" r="14" fill="var(--live)" opacity=".35" stroke="var(--pine)" stroke-width="2"/><circle cx="${o.addr.x}" cy="${o.addr.y}" r="4.5" fill="var(--pine)"/></g>` : '';
    const pin = o.pin ? `<circle id="${o.pinId}" cx="${o.pin.x}" cy="${o.pin.y}" r="22" fill="var(--live)" opacity=".35" stroke="var(--pine)" stroke-width="2" stroke-dasharray="4 4"/><circle cx="${o.pin.x}" cy="${o.pin.y}" r="4" fill="var(--pine)"/>` : '';
    // Your own walk at a point: others see an area around it, without the point itself.
    const me = wp ? `<g><circle cx="${wp.x}" cy="${wp.y}" r="24" fill="var(--live)" opacity=".14" stroke="var(--live-edge)" stroke-dasharray="3 4"/><circle cx="${wp.x}" cy="${wp.y}" r="21" fill="none" stroke="var(--pine)" stroke-width="2.5" stroke-dasharray="4 4"/><circle cx="${wp.x}" cy="${wp.y}" r="13" fill="var(--live)" stroke="var(--live-edge)"/><text class="count" x="${wp.x}" y="${wp.y + 4}" text-anchor="middle">1</text><text x="${Math.min(Math.max(wp.x, 40), 320)}" y="${wp.y > 250 ? wp.y - 20 : wp.y + 30}" text-anchor="middle">Вы гуляете</text></g>` : '';
    const total = Object.values(counts).reduce((a, b) => a + b, 0) + (wp ? 1 : 0);
    const say = pick ? (o.tap === false ? 'Схема района с точкой места встречи.' : G ? 'Схема района: выбранное место появится на ней. Нажмите на схему, чтобы поставить точку.' : 'Схема района: нажмите на место, чтобы выбрать его, или на пустое место, чтобы поставить точку.')
      : `Схема района: сейчас ${plural(total, ['гуляет', 'гуляют', 'гуляют'])} ${total} ${plural(total, ['мама', 'мамы', 'мам'])}. Точное место не показывается, только зона.`;
    return `<svg viewBox="0 0 360 290" ${o.tap === false ? '' : 'data-act="map-tap"'} role="img" aria-label="${say}">
      <defs><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
      <rect width="360" height="290" fill="var(--ground)"/>
      ${G && !o.landing ? GEO.layers(G.shape) : exampleMap()}
      ${zones}${nearMark}${me}${addrMark}${pin}
    </svg>`;
  };

  const zoneHits = () => {
    return schemeZones(false).filter(x => x.label).map(({ z, n }) => {
      const say = n ? `${plural(n, ['гуляет', 'гуляют', 'гуляют'])} ${n} ${plural(n, ['мама', 'мамы', 'мам'])}` : 'сейчас никто не гуляет';
      return `<button class="zone-hit" data-act="zone-open" data-id="${esc(z.id)}" style="left:clamp(48px,${(z.x / 3.6).toFixed(2)}%,calc(100% - 48px));top:clamp(38px,${((z.y + 12) / 2.9).toFixed(2)}%,calc(100% - 38px))" aria-label="${esc(z.name)}: ${say}. Открыть место" aria-haspopup="dialog"></button>`;
    }).join('');
  };
  const ownPlaces = () => S.places.filter(p => p.by === 'me');
  const { PLACES_MAX, PLACE_LEN } = R;
  const addPlaceBtn = back => ownPlaces().length < PLACES_MAX
    ? `<button class="chip add" data-act="place-new" data-back="${back}" aria-haspopup="dialog">+ Своё место</button>`
    : '<p class="hint">Вы добавили три своих места — это максимум. Удалить место можно в его карточке на схеме.</p>';

  // A walk at a point: the point itself is shown only to those who signed up (and the host); others see the detail.
  const walkItem = (w, preview) => {
    const mine = w.host === 'me', going = S.going.includes(w.id) || mine, off = !!w.cancelled && !preview;
    const others = (w.going || []).filter(id => id !== 'me'), people = others.map(momById).filter(Boolean);
    const n = others.length + (going ? 1 : 0);
    // Cancelled: the chat stays to agree on another day; a mom who signed up can take it off her list.
    const action = off ? (mine ? `<a class="btn sm ghost" href="#chat-g-${w.id}">Чат прогулки</a>` : `<button class="btn sm ghost" data-act="walk-hide" data-id="${w.id}">Убрать из списка</button>`)
      : mine ? (preview ? '<span class="small muted">Вы организатор</span>' : `<button class="btn sm danger-ghost" data-act="walk-cancel" data-id="${w.id}" aria-haspopup="dialog">Отменить прогулку</button>`)
      : going ? `<button class="btn sm ghost" data-act="go-walk" data-id="${w.id}">Отменить запись</button>`
        : `<button class="btn sm" data-act="go-walk" data-id="${w.id}">Записаться</button>`;
    const point = off ? '' : w.addr ? (preview ? '<p class="small muted">Номер дома увидят только записавшиеся.</p>'
        : going ? (w.addr.x != null ? `<button class="back pin-link" data-act="walk-pin" data-id="${w.id}" aria-haspopup="dialog">${I.near}Показать на карте</button>` : '')
          : '<p class="small muted">Номер дома откроется после записи.</p>')
      : !(w.pin || w.hasPin) || w.zone ? ''
      : preview ? '<p class="small muted">Точку увидят только записавшиеся.</p>'
        : going ? (w.pin ? `<button class="back pin-link" data-act="walk-pin" data-id="${w.id}" aria-haspopup="dialog">${I.near}Показать точку</button>` : '<p class="small muted">Точка отмечена на схеме другого района.</p>')
          : '<p class="small muted">Точное место откроется после записи.</p>';
    return `<div class="walk${off ? ' off' : ''}">
      <time>${esc(w.time)}</time>
      <div>
        ${off ? '<span class="off-mark">Отменена</span>' : ''}<h3>${esc(w.title)}</h3>
        <p>${esc(placeLabel(w, going) || 'Место не выбрано')}, дети ${esc(w.age)}${w.indoor ? ', в помещении' : ''}</p>
        ${point}
        <div class="meta">
          <span class="who"><span class="stack-ava">${people.slice(0, 4).map(m => ava(m.name, m.hue, 'xs')).join('')}${going ? myAva('xs') : ''}</span>${off ? (mine ? 'Вы отменили прогулку' : 'Организатор отменила прогулку') : `${n} ${plural(n, ['идёт', 'идут', 'идут'])}${mine && !preview ? ', вы организатор' : going && !mine ? ', вы тоже' : ''}`}</span>
          ${action}
        </div>
      </div>
    </div>`;
  };

  // Status options: pressed buttons, not radios, so Tab alone walks them.
  const visRows = keys => keys.map(k => `<button class="row link vis ${status() === k ? 'on' : ''}" data-act="set-vis" data-v="${k}" aria-pressed="${status() === k}">
    <span class="mark" aria-hidden="true"></span><span class="grow"><h3>${VIS[k][0]}</h3><p>${k === 'now' && S.walking ? `Сейчас: ${esc(placeLabel(S.walking))}, ещё ${walkLeft()} мин.` : VIS[k][1]}</p></span></button>`).join('');
  const walkLeft = () => S.walking ? Math.max(1, Math.round((S.walking.until - Date.now()) / 60000)) : 0;
  const statusBtn = () => `<button class="btn sm ghost status-btn ${status() === 'now' ? 'live' : ''}" data-act="status" aria-haspopup="dialog"><span class="sdot ${status()}" aria-hidden="true"></span>${VIS[status()][0]}</button>`;
  // Short navigation hints from the survey's P0: shown until the person hides them.
  const tip = (id, title, text) => S.tips[id] ? '' : `<div class="tip" role="note">${I.info}<div class="grow"><b>${title}.</b> ${text}</div><button class="btn sm ghost" data-act="tip-ok" data-id="${id}">Скрыть подсказку</button></div>`;
  const lc = t => t.charAt(0).toLowerCase() + t.slice(1);
  const usualLine = m => {
    const z = zoneName(m.zone), t = m.times.join(', ').toLowerCase();
    return `${m.kidNote}.${z ? ` Обычно: ${lc(z)}${t ? `, ${t}` : ''}` : t ? ` Гуляет ${t}` : ''}`;
  };
  const momRow = m => {
    const live = liveOf(m.id), same = matches(m), both = common(m), rel = relation(m.id);
    // Every filter has a visible value in the row: age (kidNote), place and time, district, interests.
    const ints = m.interests.map(x => x.toLowerCase()).join(', ');
    return `<a class="row link" href="#mom-${m.id}">${ava(m.name, m.hue)}<span class="grow"><h3>${esc(m.name)}${live ? ` ${walkMark}` : ''}</h3>
      <p>${esc(usualLine(m))}${m.near ? '. Соседний район' : ''}</p>
      ${rel === 'in' ? '<p class="match">Хочет познакомиться с вами</p>' : rel === 'out' ? '<p>Запрос отправлен, ждём ответа</p>' : ''}
      ${live ? `<p class="live-line">Гуляет сейчас${zoneName(walkZone(live)) ? `: ${esc(zoneName(walkZone(live)))}` : ''}, ещё ${live.left} мин</p>` : ''}
      ${near ? `<p class="near-line">${GEO.say(nearM(m))} от ${near.kind === 'street' ? 'выбранной улицы' : 'выбранного места'}</p>` : ''}
      <p>Интересы: ${esc(ints)}</p>
      ${same || both.length ? `<p class="match">Общее с вами: ${esc([same ? `дети ${m.kid}` : '', both.length ? `${both.length} ${plural(both.length, ['интерес', 'интереса', 'интересов'])}` : ''].filter(Boolean).join(', '))}</p>` : ''}</span>${chev}</a>`;
  };

  const chatTitle = id => {
    if (id.startsWith('g-')) { const w = allWalks().find(x => 'g-' + x.id === id); return { title: w ? w.title : chatTitles[id] || 'Прогулка', sub: w && w.cancelled ? 'Прогулка отменена · чат открыт ещё сутки' : 'Чат прогулки', to: 'в чат прогулки', hue: 45 }; }
    const m = momById(id); return { title: m ? m.name : 'Мама', sub: m ? [m.kidNote, zoneName(m.zone)].filter(Boolean).join(', ') : '', to: m ? 'для ' + m.gen : '', hue: m ? m.hue : 0 };
  };
  const groupPic = `<span class="ava" style="--ab:var(--pine-soft);--af:var(--pine)" aria-hidden="true">${I.walks}</span>`;

  const todoItem = it => {
    const done = !!S.done[it.id];
    const title = it.regional && region() ? `${it.title}: ${region()}` : it.title;
    return `<div class="todo ${done ? 'done' : ''}">
      <button class="box" data-act="todo" data-id="${it.id}" role="checkbox" aria-checked="${done}" aria-label="${esc(title)}"><i>${done ? I.check : ''}</i></button>
      <details><summary><span><span class="t">${esc(title)}</span><span class="where-to" style="display:block">${esc(it.where)}</span></span>${chev}</summary>
        <p>${esc(it.text)}</p>${it.link ? '<a href="https://www.gosuslugi.ru/" target="_blank" rel="noopener">Открыть Госуслуги</a>' : ''}
      </details>
    </div>`;
  };

  // ---------- city search ----------
  const cityRow = c => {
    const on = S.city && S.city.name === c.name;
    return `<button class="row link" data-act="pick-city" data-name="${esc(c.name)}" ${on ? 'aria-current="true"' : ''}><span class="grow"><h3>${esc(c.name)}</h3><p>${esc(c.region)}</p></span>${on ? `<span class="chev" style="color:var(--pine)">${I.check}</span>` : chev}</button>`;
  };
  const cityList = q => {
    const nq = norm(q);
    if (!nq) {
      const pop = D.popular.map(n => D.cities.find(c => c.name === n)).filter(Boolean);
      const rest = D.cities.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru'));
      return `<h2 class="sec">Популярные</h2><div class="group multi">${pop.map(cityRow).join('')}</div>
        <h2 class="sec">Все города <span>${D.cities.length}</span></h2><div class="group multi">${rest.map(cityRow).join('')}</div>
        <p class="hint" style="margin-top:16px">Нет вашего города? Введите его название в поиске, и его можно будет выбрать.</p>`;
    }
    const hits = D.cities.filter(c => norm(c.name).includes(nq) || norm(c.region).includes(nq))
      .sort((a, b) => (norm(b.name).startsWith(nq) - norm(a.name).startsWith(nq)) || a.name.localeCompare(b.name, 'ru'));
    const custom = `<button class="row link" data-act="pick-custom" data-name="${esc(q.trim())}"><span class="grow"><h3>Выбрать «${esc(q.trim())}»</h3><p>Другой город</p></span>${chev}</button>`;
    return hits.length
      ? `<h2 class="sec">Найдено <span>${hits.length}</span></h2><div class="group multi">${hits.map(cityRow).join('')}${custom}</div>`
      : `<div class="group"><div class="empty"><h3>Такого города нет в списке</h3><p>Выберите его вручную: мы покажем мам из вашего города, когда они появятся.</p>
          <div class="row-btns"><button class="btn sm" data-act="pick-custom" data-name="${esc(q.trim())}">Выбрать «${esc(q.trim())}»</button><button class="btn sm ghost" data-act="clear-search">Очистить поиск</button></div></div></div>`;
  };
  const nearestCity = (lat, lon) => {
    const r = x => x * Math.PI / 180;
    let best = null, bd = Infinity;
    D.cities.forEach(c => {
      const a = Math.sin(r(c.lat - lat) / 2) ** 2 + Math.cos(r(lat)) * Math.cos(r(c.lat)) * Math.sin(r(c.lon - lon) / 2) ** 2;
      const d = 12742 * Math.asin(Math.sqrt(a));
      if (d < bd) { bd = d; best = c; }
    });
    return { city: best, km: Math.round(bd) };
  };

  // ---------- views ----------
  const V = {};

  const HOW = [
    ['Найдите маму рядом', 'Мамы вашего района с детьми похожего возраста. Фильтры — по интересам, месту и времени прогулки.'],
    ['Познакомьтесь в чате', 'Отправьте запрос на знакомство. Чат откроется, когда мама его примет, — до встречи вы успеете списаться.'],
    ['Выходите гулять вместе', 'Включите «Гуляю сейчас» или запишитесь на прогулку. Мамы района видят только зону: двор, парк или набережную.']
  ];
  const SAFE = [
    [I.shield, 'Только подтверждённые мамы', 'Каждый профиль подтверждён через Госуслуги, MAX или банк. Фото и видео лица мы не просим.'],
    [I.lock, 'Никаких адресов', 'Мы не спрашиваем адрес. Видны только район и зона прогулки.'],
    [I.user, 'Дети не на виду', 'Имя и фото ребёнка не нужны: в профиле только возраст.'],
    [I.chats, 'Сначала чат, потом встреча', 'Писать можно после взаимного согласия. Пожаловаться и заблокировать — в одно касание.']
  ];
  const FAQ = [
    ['Кто увидит, где я живу?', 'Никто. Адрес мы не спрашиваем: другие мамы видят только район, а во время прогулки — место: двор, парк или набережную.'],
    ['Нужна ли геопозиция?', 'Нет. Зону прогулки вы выбираете сами, а геопозиция нужна только чтобы быстрее найти ваш город.'],
    ['Можно ли стать невидимой?', 'Да. Выберите статус «Скрыта»: вас не будет в разделе «Поблизости», видеть вас будут только мамы из ваших чатов и прогулок.'],
    ['Как проверяются мамы?', 'Через Госуслуги, MAX, Сбер ID, Т-ID, ВТБ ID или Альфа ID: эти сервисы уже проверили личность. Мы получаем только отметку о проверке и имя, а пол и возраст сверяем один раз и не храним.'],
    ['Можно ли написать любой маме?', 'Сначала отправьте запрос на знакомство. Чат откроется, когда мама его примет.']
  ];
  const LAND_NAV = [['how', 'Как это работает'], ['safety', 'Безопасность'], ['faq', 'Вопросы']];
  // Marketing route type: Home / landing (nav, hero, features, proof, CTA, FAQ, footer). From 768px only.
  // The «Первые 30 дней» block left the landing (owner, 16.12): the checklist lives in the app and opens from the hero.
  const landing = () => `<div class="land">
    <header class="land-nav">
      <a class="brand" href="#welcome"><svg class="logo" aria-hidden="true" focusable="false"><use href="#logo"></use></svg>MommyFlow</a>
      <nav class="land-links" aria-label="Разделы страницы">${LAND_NAV.map(([id, l]) => `<button data-act="jump" data-to="${id}">${l}</button>`).join('')}</nav>
      <details class="land-menu"><summary>Разделы${chev}</summary><nav aria-label="Разделы страницы">${LAND_NAV.map(([id, l]) => `<button data-act="jump" data-to="${id}">${l}</button>`).join('')}</nav></details>
      <div class="row-btns"><button class="btn sm ghost" data-act="screens" aria-haspopup="dialog">Экраны прототипа</button><a class="btn sm" href="#login">Начать</a></div>
    </header>
    <section class="land-hero">
      <div class="hero-text">
        <h1>Найдите маму для прогулки в своём дворе</h1>
        <p>MommyFlow показывает, кто из мам с малышами того же возраста сейчас гуляет поблизости. Работает в любом городе России.</p>
        <div class="row-btns"><a class="btn" href="#login">Начать</a><a class="btn ghost" href="#checklist">Открыть чек-лист для новорождённого</a></div>
        <p class="hint">Без адреса и фото детей. Только проверенные мамы.</p>
      </div>
      <div class="hero-art">${welcomeArt()}</div>
    </section>
    <section class="land-sec land-how" id="how">
      <div><h2>Как это работает</h2>
        <ol class="how">${HOW.map(([t, d]) => `<li><h3>${t}</h3><p>${d}</p></li>`).join('')}</ol></div>
      <div class="how-shot" aria-hidden="true" inert><div class="map">${mapSvg({ landing: true })}</div><div class="live"><button><span class="pulse"></span>Начать прогулку</button></div></div>
    </section>
    <section class="land-band" id="safety">
      <div class="land-inner"><h2>Безопасность с первого дня</h2>
        <div class="safe">${SAFE.map(([ic, t, d]) => `<div>${ic}<h3>${t}</h3><p>${d}</p></div>`).join('')}</div></div>
    </section>
    <section class="land-cta"><h2>Выходите гулять не одна</h2><p>Пять коротких шагов, и вы увидите мам вашего района.</p><a class="btn" href="#login">Начать</a></section>
    <section class="land-sec land-faq" id="faq">
      <h2>Частые вопросы</h2>
      <div class="group">${FAQ.map(([q, a]) => `<details class="faq"><summary><span>${q}</span>${chev}</summary><p>${a}</p></details>`).join('')}</div>
    </section>
    <footer class="land-foot"><p>MommyFlow — кликабельный прототип. Мамы и сообщения вымышлены, данные хранятся только в вашем браузере.</p>
      <div class="row-btns"><button class="back" data-act="screens" aria-haspopup="dialog">Экраны прототипа</button><a class="back" href="https://github.com/dima36s/mams-tinder" target="_blank" rel="noopener">Открыть код на GitHub</a></div></footer>
  </div>`;
  // Вход, код и согласие — Form до анкеты: та же раскладка, что у шагов, но без счётчика шагов.
  const auth = (why, inner) => `<div class="wiz"><aside class="wiz-side" aria-label="Вход">
      <a class="brand" href="#welcome"><svg class="logo" aria-hidden="true" focusable="false"><use href="#logo"></use></svg>MommyFlow</a>
      <div class="wiz-why"><h2>Зачем этот шаг</h2><p>${why}</p></div>
      <p class="wiz-foot">${I.shield}<span>Только подтверждённые мамы с 18 лет. Без адреса и фото детей.</span></p>
    </aside><div class="wiz-main"><div class="scr wizard has-bar">${inner}</div></div></div>`;
  const { normPhone, validPhone } = R;
  const fmtPhone = d => d && d.length === 10 ? `+7 ${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : '';
  const PHONE_ERR = 'Введите номер мобильного: 10 цифр после +7';
  V.login = () => auth('Номер нужен только для входа: другие мамы его не видят. Через Госуслуги вход и подтверждение профиля проходят за один шаг.', `
    <div class="head"><div><h1>Вход и регистрация</h1><p>Пришлём код в SMS. Если аккаунта ещё нет, создадим его.</p></div></div>
    <div class="field"><label for="phone">Номер мобильного телефона <span class="req" aria-hidden="true">*</span></label>
      <div class="phone"><span class="pre" aria-hidden="true">+7</span><input id="phone" class="input" type="tel" inputmode="tel" autocomplete="tel-national" enterkeyhint="send" data-enter="login-send" placeholder="912 345-67-89" data-req="phone-err" aria-required="true" aria-describedby="phone-err" value="${esc(S.pending.phone || '')}"></div>
      <p class="err" id="phone-err" hidden>${PHONE_ERR}</p></div>
    <p class="hint">Нажимая «Получить код», вы принимаете <a href="#doc-rules">правила сервиса</a>. Как мы обращаемся с данными — в <a href="#doc-policy">политике обработки данных</a>.</p>
    <div class="or" aria-hidden="true"><span>или</span></div>
    <button class="btn ghost wide" data-act="login-gos">Войти через Госуслуги</button>
    ${bar('welcome', 'Назад', '<button class="btn" data-act="login-send">Получить код</button>')}`);
  // Смена или добавление номера — Form (auth): один номер, SMS-код на него, назад в профиль.
  V.phone = () => auth('Номер нужен только для входа: другие мамы его не видят.', `
    <div class="head"><div><h1>${S.phone ? 'Новый номер телефона' : 'Добавить номер телефона'}</h1><p>${S.phone ? `Сейчас: +7 ••• •••-••-${S.phone.slice(-2)}. ` : 'Сейчас вы входите через Госуслуги. '}Пришлём SMS с кодом на новый номер.</p></div></div>
    <div class="field"><label for="phone">Новый номер мобильного телефона <span class="req" aria-hidden="true">*</span></label>
      <div class="phone"><span class="pre" aria-hidden="true">+7</span><input id="phone" class="input" type="tel" inputmode="tel" autocomplete="tel-national" enterkeyhint="send" data-enter="phone-send" placeholder="912 345-67-89" data-req="phone-err" aria-required="true" aria-describedby="phone-err"></div>
      <p class="err" id="phone-err" hidden>${PHONE_ERR}</p></div>
    ${bar('profile', 'Отменить', '<button class="btn" data-act="phone-send">Получить код</button>')}`);
  V.code = () => auth('Код подтверждает, что номер ваш. Другие мамы номер не видят.', `
    <div class="head"><div><h1>Введите код</h1><p>Отправили SMS на ${fmtPhone(S.pending.phone)}.</p></div></div>
    <div class="field"><label for="sms">Код из SMS <span class="req" aria-hidden="true">*</span></label>
      <input id="sms" class="input code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="4" enterkeyhint="done" data-enter="code-check" data-req="sms-err" aria-required="true" aria-describedby="sms-err sms-hint">
      <p class="err" id="sms-err" hidden>Введите 4 цифры из SMS</p>
      <p class="hint" id="sms-hint">${API.on ? (API.code ? `Режим разработки: SMS не отправляется, код — ${API.code}.` : 'Код придёт в SMS в течение минуты.') : 'В прототипе SMS не приходит. Введите 1234.'}</p></div>
    <button class="back" data-act="code-resend" id="resend" disabled>Отправить код ещё раз через <span id="resend-s">60</span> с</button>
    ${barAct('code-edit', 'Изменить номер', '<button class="btn" data-act="code-check">Продолжить</button>')}`);

  // Согласие — отдельный документ (152-ФЗ ст. 9, с 1 сентября 2025): свой экран, флажок не отмечен заранее.
  V.consent = () => auth('Без согласия мы не можем хранить ваш профиль. Отозвать его можно в любой момент — удалить аккаунт в профиле.', `
    <div class="head"><div><h1>Согласие на обработку данных</h1><p>Что мы храним и зачем — коротко.</p></div></div>
    <ul class="facts">
      <li>Храним номер телефона, имя, возраст и пол ребёнка, город, район и отметку о подтверждении профиля.</li>
      <li>Пол и дату рождения из сервиса подтверждения проверяем один раз — что вам 18 лет и больше — и не сохраняем.</li>
      <li>Из Госуслуг берём ещё город из адреса, чтобы предложить его при выборе города. Улицу и дом не сохраняем.</li>
      <li>Данные нужны, чтобы подбирать мам для прогулок и защищать от фейков. Хранятся в России.</li>
      <li>Если удалите аккаунт, данные удалим не позже чем через 30 дней.</li>
    </ul>
    <p class="more"><a href="#doc-consent">Полный текст согласия</a></p>
    <div class="field"><label class="check"><input type="checkbox" id="consent-ok" aria-describedby="consent-err"><span>Даю согласие на обработку моих персональных данных</span></label>
      <p class="err" id="consent-err" hidden>Отметьте согласие, чтобы продолжить</p></div>
    <p class="hint">Другие документы: <a href="#doc-policy">политика обработки данных</a>, <a href="#doc-rules">правила сервиса</a>, <a href="#doc-rectech">правила подбора мам</a>.</p>
    ${barAct('consent-cancel', 'Отменить вход', '<button class="btn" data-act="consent-next">Согласиться и продолжить</button>')}`);

  // Документы — Detail: назад туда, откуда открыли.
  let docFrom = '';
  V.doc = id => {
    const d = D.docs.find(x => x.id === id) || D.docs[0];
    return `<div class="scr detail doc"><div class="top"><button class="back" data-act="doc-back">${I.back}Назад</button></div>
      <h1>${d.title}</h1><p class="hint">${d.note}</p>
      ${d.sections.map(([h, t]) => `<h2 class="sec">${h}</h2><p>${t}</p>`).join('')}</div>`;
  };

  V.welcome = () => mqWide.matches ? landing() : `<div class="welcome">
    <div class="art">${welcomeArt()}</div>
    <div class="body">
      <svg class="logo logo-hero" aria-hidden="true" focusable="false"><use href="#logo"></use></svg>
      <h1>MommyFlow</h1>
      <p>Находите мам с малышами того же возраста в своём дворе и выходите гулять вместе. Работает в любом городе России.</p>
      <div class="btns">
        <a class="btn" href="#login">Зарегистрироваться</a>
        <a class="btn ghost" href="#login">Войти</a>
        <a class="btn ghost" href="#checklist">Открыть чек-лист для новорождённого</a>
        <button class="back" style="justify-self:center" data-act="screens" aria-haspopup="dialog">Экраны прототипа</button>
      </div>
    </div>
  </div>`;

  // A city the mom's verification service suggested (Госуслуги: the city in her address). She still picks it herself.
  const cityHintNote = () => {
    const h = S.cityHint; if (!h || !h.name || S.onboarded) return '';
    const v = D.verifiers.find(x => x.id === h.by) || D.verifiers[0];
    return `<div class="note" id="city-hint">${I.near}<div class="grow"><span>По адресу из ${esc(v.from)} ваш город — ${esc(h.name)}.</span>
      <button class="btn sm" data-act="${D.cities.some(c => c.name === h.name) ? 'pick-city' : 'pick-custom'}" data-name="${esc(h.name)}">Выбрать ${esc(h.name)}</button></div></div>`;
  };
  V.city = () => wizard(2, `
    ${S.onboarded ? '' : steps(2)}
    <div class="head"><div><h1>Ваш город</h1><p>Выберите город — дальше уточним район.</p></div></div>
    ${cityHintNote()}
    <div class="field" style="margin-top:0"><label for="city-q">Поиск по городу или региону</label>
      <input class="input" id="city-q" type="search" enterkeyhint="search" placeholder="Например, Тюмень" autocomplete="off"></div>
    <button class="geo" data-act="geo">${I.locate}Определить по геопозиции</button>
    <div id="geo-msg" aria-live="polite"></div>
    <div id="city-list">${cityList('')}</div>
    ${bar(S.onboarded ? 'profile' : 'verify', S.onboarded ? 'Отменить' : 'Назад', '')}`, 'picker');

  // Район — выбор из списка города. Длинный список (Москва) — с поиском. «Весь город» — всегда последним: не тупик.
  const districtRow = (d, on, hint) => `<label class="row vis pick"><input type="radio" name="district" value="${esc(d.id)}"${d.id ? '' : ' id="district-all"'}${on ? ' checked' : ''}>
    <span class="mark" aria-hidden="true"></span><span class="grow"><h3>${esc(d.name)}</h3>${hint ? `<p>${hint}</p>` : ''}</span></label>`;
  const setDistrict = id => {
    const d = districtsOf(S.city).find(x => x.id === id);
    Object.assign(S, d ? { district: d.id, area: d.name } : { district: '', area: WHOLE });
  };
  const filterDistricts = q => {
    const nq = norm(q); let last = null, shown = 0;
    document.querySelectorAll('#district-list label').forEach(l => {
      const on = !nq || norm(l.querySelector('h3').textContent).includes(nq);
      l.hidden = !on; l.classList.remove('last-shown'); if (on) { last = l; shown++; }
    });
    if (last) last.classList.add('last-shown');
    document.getElementById('district-list').hidden = !shown;
    document.getElementById('district-none').hidden = shown > 0;
  };
  V.area = () => {
    const list = districtsOf(S.city), forced = S.onboarded && !S.area;
    const wholeOn = S.district === '' || (!list.length && S.district == null);
    const osm = list.some(d => d.kind === 'local');
    return wizard(3, `
    ${S.onboarded ? '' : steps(3)}
    <div class="head"><div><h1>Ваш район</h1><p>${esc(cityName())}. Так мы найдём мам, которые гуляют там же, где вы.</p></div></div>
    ${forced ? `<div class="note" id="area-why">${I.info}<div class="grow">Теперь район выбирается из списка — так мамы одного района точно находят друг друга. Выберите свой.</div></div>` : ''}
    ${list.length > 12 ? `<div class="field"><label for="district-q">Поиск по району</label>
      <input class="input" id="district-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Например, ${esc(list[0].name)}"></div>` : ''}
    <fieldset class="field" id="district-field" aria-describedby="district-err">
      <legend class="lbl">Район <span class="req" aria-hidden="true">*</span></legend>
      <p class="err" id="district-err" role="alert" hidden>Выберите район из списка — или «Весь город», если вашего района в нём нет.</p>
      ${list.length ? `<div class="group multi" id="district-list">${list.map(d => districtRow(d, d.id === S.district)).join('')}</div>
      <div class="empty-inline" id="district-none" hidden><p class="hint">Такого района нет в списке. Проверьте написание или выберите «Весь город» — мы покажем мам всего города.</p>
        <button class="btn sm ghost" data-act="district-clear">Очистить поиск</button></div>` : ''}
      <div class="group" style="margin-top:12px">${districtRow({ id: '', name: WHOLE }, wholeOn, list.length ? 'Моего района нет в списке — покажем мам всего города' : 'Районов этого города в нашем списке пока нет — покажем мам всего города')}</div>
      ${osm ? '<p class="hint osm-note">Микрорайоны и ЖК: © участники OpenStreetMap</p>' : ''}
    </fieldset>
    <div class="note">${I.lock}<div class="grow">Мы не спрашиваем адрес. Другие мамы видят только район, а во время прогулки — примерную зону: двор, парк или набережную.</div></div>
    ${S.onboarded ? '' : `<div class="field"><span class="lbl" id="vis-lbl">Как вас видят другие мамы</span>
      <div class="group vis-list" role="group" aria-labelledby="vis-lbl">${visRows(['plan', 'hidden'])}</div>
      <p class="hint">«Гуляю сейчас» включается, только когда вы начинаете прогулку, и выключается после неё. Поменять статус можно в любой момент.</p></div>`}
    ${bar(forced ? 'city' : S.onboarded ? 'profile' : 'city', forced ? 'Сменить город' : S.onboarded ? 'Отменить' : 'Назад', '<button class="btn" data-act="area-next">Сохранить район</button>')}`);
  };

  // Ребёнок — возраст и пол (owner, 16.12): мама выбирает возраст, а не дату. Храним месяц и год, вычисленные из возраста,
  // чтобы возраст рос сам; другим мамам виден только диапазон, например «6–12 мес», и пол, если его указали.
  const ageLabel = n => n === 0 ? 'до месяца' : n < 12 ? `${n} ${plural(n, ['месяц', 'месяца', 'месяцев'])}`
    : `${Math.floor(n / 12)} ${plural(Math.floor(n / 12), ['год', 'года', 'лет'])}${n % 12 ? ` ${n % 12} ${plural(n % 12, ['месяц', 'месяца', 'месяцев'])}` : ''}`;
  const bornFor = n => { const d = now(); d.setDate(1); d.setMonth(d.getMonth() - n); return { m: d.getMonth() + 1, y: d.getFullYear() }; };
  let draftKids = null;
  const kidRow = (c, i, n) => `<fieldset class="kid-row" ${n > 1 ? `aria-labelledby="kid-l-${i}"` : 'aria-label="Малыш"'}>${n > 1 ? `<div class="kid-head"><span id="kid-l-${i}">Ребёнок ${i + 1}</span><button class="back" data-act="child-remove" data-i="${i}" aria-label="Убрать ребёнка ${i + 1}">Убрать</button></div>` : ''}
      <div class="kid-sel"><label for="kid-a-${i}">Возраст</label><select id="kid-a-${i}" class="input kid-a" data-i="${i}" aria-describedby="kids-err"><option value="">Выберите</option>${Array.from({ length: 36 }, (_, k) => `<option value="${k}" ${c.a === k ? 'selected' : ''}>${ageLabel(k)}</option>`).join('')}</select></div>
      <div class="kid-sex"><span class="lbl" id="kid-s-${i}">Пол <span class="opt">(необязательно)</span></span>
        <div class="chips" role="group" aria-labelledby="kid-s-${i}">${Object.entries({ boy: 'Мальчик', girl: 'Девочка' }).map(([v, l]) => `<button class="chip ${c.sex === v ? 'on' : ''}" data-act="kid-sex" data-i="${i}" data-v="${v}" aria-pressed="${c.sex === v}">${l}</button>`).join('')}</div></div>
</fieldset>`;
  V.child = () => {
    if (!draftKids) draftKids = S.children.length ? S.children.map(c => ({ a: Math.min(35, Math.max(0, ageMonths(c))), sex: c.sex || '' })) : [{ a: '', sex: '' }];
    return wizard(4, `
    ${S.onboarded ? '' : steps(4)}
    <div class="head"><div><h1>Сколько малышу?</h1><p>Другие мамы видят только возраст, например «6–12 мес», и пол, если вы его укажете.</p></div></div>
    <div class="note">${I.shield}<div class="grow">Имя и фото ребёнка мы не спрашиваем и никому не показываем.</div></div>
    <div id="kids">${draftKids.map((c, i) => kidRow(c, i, draftKids.length)).join('')}</div>
    <p class="err" id="kids-err" hidden></p>
    <button class="back" data-act="child-add">${I.plus}Добавить ещё ребёнка</button>
    ${S.onboarded ? barAct('child-cancel', 'Отменить', '<button class="btn" data-act="child-next">Сохранить</button>') : bar('area', 'Назад', '<button class="btn" data-act="child-next">Сохранить</button>')}`);
  };

  // Свои интересы: до пяти, до 50 символов, без ссылок и номеров телефонов (их увидят другие мамы).
  // A tap ticks and unticks an own interest like any other. Unticked ones stay on screen (ownPool) until the mom leaves the step.
  const { OWN_MAX, OWN_LEN } = R;
  let ownOpen = false, ownPool = [];
  const ownInterests = () => S.interests.filter(i => !D.interests.includes(i));
  const ownShown = () => [...new Set([...ownPool, ...ownInterests()])];
  const { unsafeText } = R;
  const interestsField = () => {
    const own = ownShown(), full = ownInterests().length >= OWN_MAX;
    return `<div class="field"><span class="lbl" id="interests-lbl">Что вам интересно <span class="opt">(необязательно)</span></span>
      <div class="chips" role="group" aria-labelledby="interests-lbl" id="interests">${D.interests.map(a => `<button class="chip ${S.interests.includes(a) ? 'on' : ''}" data-act="interest" data-v="${esc(a)}" aria-pressed="${S.interests.includes(a)}">${esc(a)}</button>`).join('')}${own.map(a => `<button class="chip own ${S.interests.includes(a) ? 'on' : ''}" data-act="interest" data-v="${esc(a)}" aria-pressed="${S.interests.includes(a)}">${esc(a)}</button>`).join('')}${full || ownOpen ? '' : '<button class="chip add" data-act="interest-new" aria-controls="own-add">+ Свой интерес</button>'}</div>
      ${ownOpen && !full ? `<div class="own-add" id="own-add"><label for="own-int">Свой интерес</label>
        <div class="own-row"><input id="own-int" class="input" maxlength="${OWN_LEN}" data-enter="interest-add" placeholder="Например, вязание" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" aria-describedby="own-hint own-err"><button class="btn sm" data-act="interest-add">Добавить</button><button class="back" data-act="interest-close">Отменить</button></div>
        <p class="hint" id="own-hint">До ${OWN_LEN} символов, без ссылок и номеров телефонов. Можно добавить до пяти своих интересов.</p>
        <p class="err" id="own-err" hidden></p></div>` : ''}
      ${full ? '<p class="hint">Отмечено пять своих интересов — это максимум. Снимите отметку с одного, чтобы добавить другой.</p>' : ''}</div>`;
  };
  V.about = () => wizard(5, `
    ${S.onboarded ? '' : steps(5)}
    <div class="head"><div><h1>Расскажите о себе</h1></div></div>
    <div class="note">${I.shield}<div class="grow">Это увидят только проверенные мамы.</div></div>
    <div class="field"><span class="lbl">Имя</span><p class="name-line"><b>${esc(S.name)}</b> — из ${nameSrc(S.verifyBy)}. Имя берём из подтверждения, поэтому мамы ему доверяют${S.onboarded ? '. Изменить — пройти подтверждение заново в профиле' : ''}.</p></div>
    ${interestsField()}
    ${chipGroup('times', 'Когда обычно гуляете', ['Утром', 'Днём', 'Вечером'].map(a => [a, a]), v => S.times.includes(v), 'time', false)}
    ${S.onboarded ? barAct('about-cancel', 'Отменить', '<button class="btn" data-act="about-next">Сохранить изменения</button>') : bar('child', 'Назад', '<button class="btn" data-act="about-next">Перейти на главную</button>')}`);

  // Подтверждение — только через сервисы, которые уже проверили человека. Своей биометрии нет (152-ФЗ ст. 11, 572-ФЗ).
  let verifyMsg = '', refusedWhy = '';
  V.verify = () => {
    const head = `${steps(1)}<div class="head"><div><h1>Подтвердите профиль</h1><p>Раздел «Поблизости», прогулки и чаты видят только подтверждённые мамы. Выберите сервис, где ваша личность уже подтверждена.</p></div></div>`;
    if (S.reverify) return wizard(1, `<div class="head"><div><h1>Подтвердите профиль заново</h1><p>Имя возьмём из ответа сервиса. Остальное в профиле не изменится.</p></div></div>
      ${verifyMsg ? `<div class="note" role="status">${I.shield}<div class="grow">${verifyMsg}</div></div>` : ''}
      <div class="group verify-ways">${D.verifiers.map(v => `<div class="row"><span class="grow"><h3>${v.name}</h3>
          <div class="row-btns" style="margin-top:12px"><button class="btn sm ${v.id === S.verifyBy ? '' : 'ghost'}" data-act="verify-start" data-id="${v.id}">Подтвердить ${v.via}</button></div></span></div>`).join('')}</div>
      ${barAct('reverify-cancel', 'Отменить', '')}`);
    if (S.verified) return wizard(1, `${head}
      <div class="note">${I.check}<div class="grow">Профиль подтверждён ${verifierName(S.verifyBy)}.</div></div>
      <div class="bar"><button class="btn" data-act="verify-continue">Продолжить</button></div>`);
    return wizard(1, `${head}
      ${verifyMsg ? `<div class="note" role="status">${I.shield}<div class="grow">${verifyMsg}</div></div>` : ''}
      <div class="group verify-ways">${D.verifiers.map(v => `<div class="row"><span class="grow"><h3>${v.name}${v.id === 'gos' ? ' <span class="small muted">рекомендуем</span>' : ''}</h3><p>Мы получим: ${v.gets.charAt(0).toLowerCase() + v.gets.slice(1)}.</p>
          <div class="row-btns" style="margin-top:12px"><button class="btn sm ${v.id === 'gos' ? '' : 'ghost'}" data-act="verify-start" data-id="${v.id}">Подтвердить ${v.via}</button></div></span></div>`).join('')}</div>
      <p class="hint" style="margin-top:12px">Без подтверждения зарегистрироваться нельзя: так мы бережём безопасность мам. Т-ID можно получить без счёта в Т-Банке — представитель банка приедет и сфотографирует паспорт.</p>
      ${barAct('consent-cancel', 'Отменить вход', '')}`);
  };
  V.refused = () => !refusedWhy ? V.welcome() : auth('Это правило защищает мам и детей на встречах.', `
    <div class="head"><div><h1>Регистрация недоступна</h1><p>${refusedWhy === 'age' ? 'Зарегистрироваться в MommyFlow могут мамы с 18 лет.' : 'Зарегистрироваться в MommyFlow могут только мамы.'}</p></div></div>
    <p>Мы не сохранили ни номер телефона, ни данные из сервиса.</p>
    <p class="hint">Подробнее — в <a href="#doc-rules">правилах сервиса</a>.</p>
    ${barAct('refused-exit', 'Выйти', '')}`);
  // Заглушка окна сервиса. В продукте — переход в сервис по OAuth/OpenID Connect, ответ проверяет наш сервер.
  const providerSheet = id => {
    const v = D.verifiers.find(x => x.id === id);
    openSheet(`<h2 id="sheet-title">${v.name}</h2>
      <p class="hint">Так будет выглядеть окно сервиса. В прототипе входить в ${v.name} не нужно.</p>
      <p><b>MommyFlow</b> запрашивает:</p>
      <ul class="facts"><li>подтверждение, что ${v.proof};</li><li>имя;</li><li>пол и дату рождения — только для проверки, мы их не сохраняем${v.city ? ';' : '.'}</li>${v.city ? '<li>город из адреса — чтобы предложить его на следующем шаге. Улицу и дом не сохраняем.</li>' : ''}</ul>
      ${API.on && API.dev ? `<div class="field"><label for="prov-name">Имя в ответе сервиса (режим разработки)</label><input id="prov-name" class="input" value="Ирина" maxlength="60" autocomplete="off"></div>` : ''}
      <div class="btns"><button class="btn" data-act="provider-allow" data-id="${id}">Разрешить</button><button class="btn ghost" data-act="provider-cancel">Отменить</button></div>
      <p class="lbl" style="margin-top:20px">Для прототипа: другой ответ сервиса</p>
      <div class="row-btns">${[['young', 'Показать отказ по возрасту'], ['male', 'Показать отказ по полу'], ['nodata', 'Показать ответ без пола и даты'], ['error', 'Показать сбой сервиса']].map(([c, l]) => `<button class="back" data-act="provider-demo" data-id="${id}" data-case="${c}">${l}</button>`).join('')}</div>`, '[data-act="provider-allow"]');
  };
  // What the service would answer. The prototype can also show each refusal.
  const providerAnswer = kase => {
    if (kase === 'error') return null;
    const birth = now(); birth.setFullYear(birth.getFullYear() - (kase === 'young' ? 17 : 29));
    return kase === 'nodata' ? { name: 'Ирина' } : { name: 'Ирина', gender: kase === 'male' ? 'm' : 'f', birth, city: DEMO_HOME };
  };
  // Demo answer: the city in the mom's address. Only services marked city: true pass it on.
  const DEMO_HOME = 'Воронеж';
  // Женщина 18 лет и старше. Пол и дата рождения живут только внутри этой проверки.
  const checkPerson = p => {
    if (!p.gender || !p.birth) return 'nodata';
    const d = now(); let age = d.getFullYear() - p.birth.getFullYear();
    if (d.getMonth() < p.birth.getMonth() || (d.getMonth() === p.birth.getMonth() && d.getDate() < p.birth.getDate())) age--;
    return age < 18 ? 'age' : p.gender !== 'f' ? 'gender' : 'ok';
  };
  const verifyDone = (id, kase) => {
    if (API.on) return verifyServer(id, kase);
    const v = D.verifiers.find(x => x.id === id), btn = document.querySelector('.sheet [data-act="provider-allow"]');
    document.querySelectorAll('.sheet button').forEach(b => { b.disabled = true; });
    if (btn) btn.textContent = 'Проверяем…';
    later(1200, () => {
      closeSheet(true);
      const answer = providerAnswer(kase), verdict = answer ? checkPerson(answer) : 'error';
      const say = msg => { if (current === 'verify') { verifyMsg = msg; rerender('.verify-ways button'); } else toast(msg); };
      if (verdict === 'error') return say(`${v.name} сейчас не отвечает. Выберите другой способ или попробуйте позже.`);
      if (verdict === 'nodata') return say('Этот сервис не передал данные для проверки. Выберите другой способ.');
      // Signing in through Госуслуги to an account made with a phone: told only after Госуслуги answered, and the account stays untouched.
      if (S.pending.provider && S.onboarded && !S.signedIn && S.verifyBy !== 'gos') { S.pending = {}; save(); return say('Этот аккаунт входит по номеру телефона. Введите номер, чтобы получить код.'); }
      if (verdict !== 'ok') { refusedWhy = verdict; S = fresh(); save(); go('refused'); return; }
      Object.assign(S, { signedIn: true, pending: {}, verified: true, verifyBy: id, verifiedAt: today() });
      // Only the city name is kept, and only until the mom picks her city.
      if (v.city && answer.city && !S.onboarded && !S.city) S.cityHint = { by: id, name: answer.city };
      const again = S.reverify;
      if (!S.name || again) S.name = answer.name;
      S.reverify = false; verifyMsg = ''; save(); toast(again ? `Профиль подтверждён ${v.via}. Имя: ${S.name}` : `Профиль подтверждён ${v.via}`);
      if (again) { go('profile'); return; }
      go(S.onboarded ? 'home' : nextStep() || 'about');
    });
  };

  // With the server: the service's answer is checked there («женщина, 18 лет и старше»); a refusal leaves nothing behind.
  const verifyServer = async (id, kase) => {
    const v = D.verifiers.find(x => x.id === id), btn = document.querySelector('.sheet [data-act="provider-allow"]');
    const name = (document.getElementById('prov-name') || {}).value;
    document.querySelectorAll('.sheet button').forEach(b => { b.disabled = true; });
    if (btn) btn.textContent = 'Проверяем…';
    const say = msg => { if (current === 'verify') { verifyMsg = msg; rerender('.verify-ways button'); } else toast(msg); };
    const again = !!S.reverify;
    try {
      const gos = S.pending.provider === 'gos' && !S.signedIn;
      const r = gos ? await api('POST', 'auth/gos', { consent: CONSENT_V, case: kase, name, sub: gosSub() })
        : await api('POST', `verify/${id}`, { case: kase, name, again });
      closeSheet(true);
      applyMe(r.me); S.pending = {};
      if (r.cityHint && !S.onboarded && !S.city) S.cityHint = { by: id, name: r.cityHint };
      S.reverify = false; verifyMsg = ''; save();
      await loadGeo(); await afterSignIn();
      toast(again ? `Профиль подтверждён ${v.via}. Имя: ${S.name}` : `Профиль подтверждён ${v.via}`);
      go(again ? 'profile' : S.onboarded ? 'home' : nextStep() || 'about');
    } catch (e) {
      closeSheet(true);
      if (e.code === 'refused' && !again) { refusedWhy = e.data.reason; signedOutLocal(); go('refused'); return; }
      if (e.code === 'refused') return say('Подтверждение не прошло. Профиль и имя остались прежними.');
      if (e.code === 'nodata') return say('Этот сервис не передал данные для проверки. Выберите другой способ.');
      if (e.status === 502 || e.status >= 500 || !e.status) return say(`${v.name} сейчас не отвечает. Выберите другой способ или попробуйте позже.`);
      return say(apiErr(e));
    }
  };

  // Главная — Dashboard: one glance at each section, then leave to it. Nothing is edited here; the status opens its own sheet.
  // Опрос: меню с разделами (6 ответов) вместо карты (3) и ленты (3); 4–5 разделов, выделенная кнопка поиска.
  V.home = () => {
    const next = allWalks().filter(w => !w.cancelled && (S.going.includes(w.id) || w.host === 'me')).sort((a, b) => a.day - b.day || a.time.localeCompare(b.time))[0];
    const reqs = S.requestsIn.filter(r => !S.blocked.includes(r.mom)).length;
    const unread = Object.entries(S.unread).filter(([k]) => !S.blocked.includes(k)).reduce((n, [, v]) => n + (v || 0), 0);
    const all = D.checklist.flatMap(g => g.items), done = all.filter(i => S.done[i.id]).length;
    const ask = S.meetAsk && momById(S.meetAsk);
    const st = status();
    const chatLine = [reqs ? `${reqs} ${plural(reqs, ['запрос', 'запроса', 'запросов'])} на знакомство` : '', unread ? `${unread} ${plural(unread, ['новое сообщение', 'новых сообщения', 'новых сообщений'])}` : ''].filter(Boolean).join(', ') || 'Новых сообщений нет';
    const row = (href, icon, title, line, cls = '') => `<a class="row link ${cls}" href="#${href}"><span class="row-ico" aria-hidden="true">${icon}</span><span class="grow"><h3>${title}</h3><p>${line}</p></span>${chev}</a>`;
    return `<div class="scr hub">
      <div class="head"><div><h1>Здравствуйте${S.name ? ', ' + esc(S.name) : ''}</h1><p>${esc(placeText())}. ${S.verified ? 'Профиль подтверждён.' : 'Профиль ждёт подтверждения.'}</p></div></div>
      <a class="btn find" href="#moms">${I.near}Найти маму для прогулки</a>
      <p class="hint find-hint">Покажем мам вашего района, сначала с детьми похожего возраста. Точный адрес не видит никто.</p>
      ${ask ? `<div class="group" style="margin-top:24px">${row('moms', I.check, `Как прошла прогулка с ${esc(ask.ins)}?`, 'Отметьте встречу на экране «Поблизости»')}</div>` : ''}
      ${S.children.length ? '' : `<div class="group" style="margin-top:24px">${row('child', I.list, 'Сколько малышу?', 'Укажите возраст — так подбор мам будет точнее')}</div>`}
      <h2 class="sec">Разделы</h2>
      <div class="group">
        <button class="row link ${st === 'now' ? 'live-row' : ''}" data-act="status" aria-haspopup="dialog"><span class="row-ico" aria-hidden="true">${I.eye}</span><span class="grow"><h3>Ваш статус: ${VIS[st][0]}</h3><p>${st === 'now' ? `${esc(placeLabel(S.walking))}, ещё ${walkLeft()} мин. Нажмите, чтобы закончить или сменить статус.` : VIS[st][1]}</p></span>${chev}</button>
        ${row('walks', I.walks, 'Прогулки', next ? `Ближайшая: ${esc(dayLabel(next.day).toLowerCase())} в ${esc(next.time)}, ${esc(placeName(next))}` : 'Вы пока никуда не записались')}
        ${row('chats', I.chats, 'Чаты', chatLine, reqs || unread ? 'unread' : '')}
        ${row('diary', I.moon, 'Дневник малыша', esc(dzLine()))}
        ${row('checklist', I.list, 'Первые 30 дней', `Документы и выплаты: сделано ${done} из ${all.length}`)}
        ${row('profile', I.user, 'Профиль', `${S.verified ? 'Подтверждён ' + verifierName(S.verifyBy) : 'Не подтверждён'}. Малыш: ${esc(kidsText())}`)}
      </div>
    </div>`;
  };

  // «Поблизости» — List: search, one Filters control, active filter chips, rows that open the profile.
  const momsResults = () => {
    const list = momsFiltered(), n = list.length;
    if (S.momsView === 'scheme') return `<div class="scheme">
      ${G ? '' : '<p class="hint example-note">Места вашего района ещё не загружены из карты — пока на схеме пример.</p>'}
      <div class="map" id="zone-map">${mapSvg()}${zoneHits()}</div>
      <div class="live"><button class="${S.walking ? 'on' : ''}" data-act="${S.walking ? 'stop-walk' : 'start-walk'}"><span class="pulse"></span>${S.walking ? 'Закончить прогулку' : 'Гуляю сейчас'}</button></div>
      <p class="live-note" aria-live="polite">${S.walking ? `Вы гуляете: ${esc(placeLabel(S.walking))}, ещё ${walkLeft()} мин. Мамы района видят только ${S.walking.zone ? 'это место' : 'область вокруг точки'}, без адреса.` : 'На схеме места района и области вокруг точек. Точный адрес не видит никто.'}</p>
      <p class="hint map-hint">Нажмите на место — увидите, кто там гуляет. Нажмите на пустое место схемы, чтобы добавить своё.</p>
      ${G ? '<p class="small muted osm-note">Карта и названия мест: © участники OpenStreetMap.</p>' : ''}
      <div class="add-row">${addPlaceBtn('map')}</div></div>`;
    return `<div class="group" id="moms-list">${n ? list.map(momRow).join('')
      : S.filters.q && lastSuggest.length ? `<div class="empty"><h3>По имени и интересам никого</h3><p>Если это улица или место — выберите его в подсказках выше: мамы выстроятся по расстоянию.</p></div>`
      : `<div class="empty"><h3>С такими фильтрами никого нет</h3><p>Уберите часть фильтров или добавьте соседние районы.</p><button class="btn sm" data-act="f-reset">Сбросить фильтры</button></div>`}</div>
      <p class="small muted sort-note">${near ? `Сначала мамы, которые обычно гуляют ближе к «${esc(near.name)}».` : 'Сначала мамы, которые гуляют сейчас, затем с детьми вашего возраста.'}</p>
      <nav class="pager" aria-label="Страницы списка"><button class="btn sm ghost" disabled>Назад</button><span class="small">Показаны ${n} из ${n}</span><button class="btn sm ghost" disabled>Далее</button></nav>`;
  };
  const filterChips = () => {
    const f = S.filters, label = (k, v) => k === 'zones' ? zoneById(v).name : v;
    const chips = [...(f.wide ? [['wide', '1', 'И соседние районы']] : []), ...FILTERS.flatMap(([k]) => f[k].map(v => [k, v, label(k, v)]))];
    const nearChip = near ? `<button class="fchip" data-act="near-clear" aria-label="Убрать: рядом с «${esc(near.name)}»">Рядом: ${esc(near.name)}${I.x}</button>` : '';
    return nearChip + (chips.length ? chips.map(([k, v, l]) => `<button class="fchip" data-act="f-remove" data-k="${k}" data-v="${esc(v)}" aria-label="Убрать фильтр: ${esc(l)}">${esc(l)}${I.x}</button>`).join('') + (chips.length > 1 ? '<button class="back" data-act="f-reset">Сбросить все</button>' : '') : '');
  };
  // Streets and places of the district for what is typed. A house number is not needed and not kept.
  let lastSuggest = [];
  const suggestHtml = q => {
    const { items, house } = GEO.suggest(allZones().filter(z => z.kind !== 'point'), G ? G.streets : [], q || '');
    lastSuggest = items;
    // No map data for the district: an address cannot be found yet — say so instead of showing nothing.
    if (!items.length && !G && /[а-яё]{3}/i.test(q || '') && !momsFiltered().length)
      return '<p class="hint">Улицы и адреса вашего района ещё не загружены из карты: поиск по адресу заработает после загрузки. Пока ищите по имени мамы или интересу.</p>';
    if (!items.length) return '';
    return `<span class="lbl" id="sg-lbl">Улицы и места района</span><div class="group" role="group" aria-labelledby="sg-lbl">${items.map((it, i) => `<button class="row link" data-act="near-pick" data-i="${i}">
      <span class="row-ico" aria-hidden="true">${I.near}</span><span class="grow"><h3>${esc(it.name)}</h3><p>${it.kind === 'street' ? 'Улица: покажем мам рядом с ней' : `${esc(placeKind(zoneById(it.id)) || 'Место района')}: покажем мам рядом`}</p></span></button>`).join('')}</div>
      ${house ? '<p class="hint">Номер дома не нужен: ищем по улице, а дом никому не показываем и не сохраняем.</p>' : ''}`;
  };
  const showSuggest = q => { const el = document.getElementById('moms-suggest'); if (!el) return; const h = suggestHtml(q); el.innerHTML = h; el.hidden = !h; };
  const refreshMoms = () => {
    const r = document.getElementById('moms-results'), c = document.getElementById('moms-chips'), b = document.getElementById('f-count');
    if (r) r.innerHTML = momsResults();
    if (c) c.innerHTML = filterChips();
    if (b) b.textContent = filterCount() ? String(filterCount()) : '';
    document.querySelector('[data-act="filters"]')?.setAttribute('aria-label', filtersLabel());
  };
  const filtersLabel = () => filterCount() ? `Фильтры, выбрано: ${filterCount()}` : 'Фильтры';
  // The toolbar is one set of equal controls (owner, 16.12): search, list or scheme, and the filter icon on the right.
  V.moms = () => {
    const ask = S.meetAsk && momById(S.meetAsk), all = visibleMoms().filter(m => !m.near).length;
    return `<div class="scr moms">
      <div class="head"><div><h1>Поблизости</h1><p>${esc(placeText())}</p></div>${statusBtn()}</div>
      <a class="rec-note" href="#doc-rectech"><span class="grow">Порядок мам подбирается по правилам рекомендательных технологий</span>${chev}</a>
      ${tip('moms', 'Как работает поиск', 'Здесь мамы вашего района. Сначала те, кто гуляет сейчас, и с детьми вашего возраста. Чтобы написать маме, предложите знакомство: чат откроется, когда она примет запрос.')}
      ${ask ? `<div class="panel now"><h3>Как прошла прогулка с ${esc(ask.ins)}?</h3><p>Подтвердите встречу. Так мамы видят, что с вами уже гуляли, а мы понимаем, что приложение работает.</p>
        <div class="row-btns"><button class="btn sm" data-act="met" data-v="yes">Подтвердить встречу</button><button class="btn sm ghost" data-act="met" data-v="no">Пропустить</button></div></div>` : ''}
      <div class="toolbar">
        <div class="search"><label for="moms-q">Поиск</label><div class="search-box">${I.search}<input id="moms-q" class="input" type="search" enterkeyhint="search" placeholder="Имя, интерес, улица или место" value="${esc(S.filters.q)}" autocomplete="off" aria-keyshortcuts="/"></div></div>
        <div class="seg icons" role="group" aria-label="Как показать мам">${iconBtn('mview', 'Показать списком', I.rows, `data-v="list" aria-pressed="${S.momsView === 'list'}"`)}${iconBtn('mview', 'Показать схему района', I.scheme, `data-v="scheme" aria-pressed="${S.momsView === 'scheme'}"`)}</div>
        <button class="icon-btn ctl tip-end" data-act="filters" aria-haspopup="dialog" aria-label="${filtersLabel()}" data-tip="Фильтры">${I.filter}<span class="count" id="f-count" aria-hidden="true">${filterCount() || ''}</span></button>
      </div>
      <div class="suggest" id="moms-suggest" aria-live="polite"${suggestHtml(S.filters.q) ? '' : ' hidden'}>${suggestHtml(S.filters.q)}</div>
      <div class="fchips" id="moms-chips">${filterChips()}</div>
      <div id="moms-results">${momsResults()}</div>
      <div class="panel"><h3>Позовите соседок</h3><p>${esc(areaIn().charAt(0).toUpperCase() + areaIn().slice(1))} пока ${all} ${plural(all, ['проверенная мама', 'проверенные мамы', 'проверенных мам'])}. Чем больше мам рядом, тем быстрее находится компания для прогулки.</p>
        <button class="btn sm" data-act="invite">${canShare() ? 'Отправить приглашение' : 'Скопировать приглашение'}</button></div>
    </div>`;
  };

  V.walks = () => {
    const tab = S.walkTab;
    let list = allWalks();
    if (tab === 'mine') list = list.filter(w => S.going.includes(w.id) || w.host === 'me');
    if (tab === 'indoor') list = list.filter(w => w.indoor);
    list.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    const days = [...new Set(list.map(w => w.day))];
    const empties = {
      soon: ['Прогулок пока нет', 'Создайте свою: мамы рядом с детьми того же возраста получат приглашение.', '<a class="btn sm" href="#new-walk">Создать прогулку</a>'],
      mine: ['Вы пока никуда не записались', 'Запишитесь на одну из ближайших прогулок или создайте свою.', '<button class="btn sm" data-act="wtab" data-v="soon">Показать ближайшие</button>'],
      indoor: ['Прогулок в помещении пока нет', 'В фильтре «В тепле» ничего не нашлось.', '<button class="btn sm" data-act="wtab" data-v="soon">Показать все прогулки</button>']
    };
    const body = list.length ? days.map(d => `<p class="day">${dayLabel(d)}</p><div class="group">${list.filter(w => w.day === d).map(w => walkItem(w)).join('')}</div>`).join('')
      : `<div class="group"><div class="empty"><h3>${empties[tab][0]}</h3><p>${empties[tab][1]}</p>${empties[tab][2]}</div></div>`;
    const mine = allWalks().filter(w => !w.cancelled && (S.going.includes(w.id) || w.host === 'me')).sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    const out = D.walkingNow.filter(w => !S.blocked.includes(w.mom)).length;
    // Inbox page with a summary rail from 1280px; on smaller screens the rail is hidden and «Мои» covers the same list.
    const rail = `<aside class="rail" aria-label="Коротко о ваших прогулках">
      <section class="panel"><h2>Вы идёте</h2>${mine.length
        ? `<ul class="rail-list">${mine.slice(0, 3).map(w => `<li><b>${esc(dayLabel(w.day))}, ${esc(w.time)}</b><span>${esc(w.title)}</span><a href="#chat-g-${w.id}">Открыть чат прогулки</a></li>`).join('')}</ul>`
        : '<p>Запишитесь на прогулку, и она появится здесь вместе с чатом участниц.</p>'}</section>
      <section class="panel"><h2>Сейчас на улице</h2><p>${out ? `${out} ${plural(out, ['мама гуляет', 'мамы гуляют', 'мам гуляют'])} ${esc(areaIn())}.` : `Сейчас ${esc(areaIn())} никто не гуляет.`} Можно выйти к ним без записи.</p><a class="btn sm ghost" href="#moms">Открыть «Поблизости»</a></section>
      <div class="note">${I.shield}<div class="grow">Первую встречу назначайте днём в людном месте.</div></div>
    </aside>`;
    return `<div class="scr wide"><div class="with-rail"><div class="rail-main">
      <div class="head"><div><h1>Прогулки</h1><p>${esc(placeText())}</p></div><a class="btn sm" href="#new-walk">${I.plus}Создать</a></div>
      ${tip('walks', 'Как записаться', 'Нажмите «Записаться», и откроется чат участниц, чтобы договориться о месте. Свою прогулку создайте кнопкой «Создать».')}
      <div class="seg" role="group" aria-label="Какие прогулки показать">${[['soon', 'Ближайшие'], ['mine', 'Мои'], ['indoor', 'В тепле']].map(([v, l]) => `<button aria-pressed="${tab === v}" data-act="wtab" data-v="${v}">${l}</button>`).join('')}</div>
      ${body}
    </div>${rail}</div></div>`;
  };

  const walkPreview = () => {
    const d = S.walkDraft;
    const w = { id: 'preview', day: Number(d.day), time: d.time || '—', title: d.title.trim() || 'Прогулка с колясками', zone: d.zone, pin: d.pin, addr: d.addr, detail: d.detail, host: 'me', age: d.age, going: ['me'], indoor: !!d.indoor };
    return `<p class="day">${esc(dayLabel(w.day))}</p><div class="group">${walkItem(w, true)}</div>`;
  };
  const refreshPreview = () => { const el = document.getElementById('walk-preview'); if (el && S.walkDraft) el.innerHTML = walkPreview(); };
  V['new'] = () => {
    if (!S.walkDraft) S.walkDraft = { day: '1', time: defaultTime(), ...lastPlace(true), age: S.kids[0] || D.ages[2], title: '', indoor: false, dirty: false };
    const d = S.walkDraft;
    return `<div class="scr form has-bar preview"><div class="with-rail"><div class="rail-main">
      <div class="head"><div><h1>Новая прогулка</h1><p>Мамы рядом с детьми выбранного возраста получат приглашение.</p></div></div>
      <div class="field"><label for="nw-title">Название <span class="opt">(необязательно)</span></label><input id="nw-title" class="input" data-draft="title" maxlength="${R.TITLE_LEN}" placeholder="Например, круг вокруг пруда" value="${esc(d.title)}" autocomplete="off"></div>
      ${chipGroup('nw-day', 'Когда', [0, 1, 2, 3].map(x => [String(x), dayLabel(x, true)]), v => d.day === v, 'wd-day', true)}
      <div class="field"><label for="nw-time">Время <span class="req" aria-hidden="true">*</span></label><input id="nw-time" type="time" class="input" data-draft="time" value="${esc(d.time)}" aria-required="true"></div>
      ${placeField('new', d)}
      ${chipGroup('nw-age', 'Для кого', D.ages.map(a => [a, a]), v => d.age === v, 'wd-age', true)}
      <div class="group"><div class="toggle"><span>В помещении<small>Игровая, кафе с детской зоной</small></span><button class="switch" role="switch" aria-checked="${!!d.indoor}" data-act="wd-indoor" aria-label="В помещении"></button></div></div>
      ${d.dirty ? '<p class="hint" style="margin-top:16px">Черновик сохраняется сам. <button class="back" data-act="discard-walk" style="display:inline-flex">Очистить черновик</button></p>' : ''}
      ${bar('walks', 'Отменить', '<button class="btn" data-act="create-walk">Создать прогулку</button>')}
    </div><aside class="rail" aria-label="Предпросмотр приглашения">
      <h2 class="rail-title">Так прогулку увидят мамы</h2>
      <div id="walk-preview">${walkPreview()}</div>
      <p class="hint">Приглашение получат мамы рядом с детьми выбранного возраста. Детали места обсудите в чате прогулки.</p>
    </aside></div></div>`;
  };

  const chatList = selected => {
    const ids = Object.keys(S.chats).filter(id => !S.blocked.includes(id) && (id.startsWith('g-') || isContact(id)));
    const reqs = S.requestsIn.filter(r => !S.blocked.includes(r.mom));
    return `<div class="head"><div><h1>Чаты</h1><p>Договориться о месте и времени прогулки.</p></div></div>
      ${tip('chats', 'Как открывается чат', 'Написать маме можно, когда она примет ваш запрос на знакомство. Запросы к вам — вверху списка.')}
      ${reqs.length ? `<h2 class="sec">Запросы на знакомство <span>${reqs.length}</span></h2><div class="group">${reqs.map(r => { const m = momById(r.mom); return `<div class="row">${ava(m.name, m.hue)}<div class="grow"><h3><a class="name-link" href="#mom-${m.id}">${esc(m.name)}</a></h3><p>${esc(m.kidNote)}. «${esc(r.text)}»</p>
        <div class="row-btns" style="margin-top:8px"><button class="btn sm" data-act="req-accept" data-id="${m.id}">Принять запрос</button><button class="btn sm ghost" data-act="req-decline" data-id="${m.id}">Отклонить запрос</button></div></div></div>`; }).join('')}</div>
      <h2 class="sec">Переписки</h2>` : ''}
      <div class="group" id="chat-list">${ids.length ? ids.map(id => {
        const c = chatTitle(id), last = S.chats[id][S.chats[id].length - 1], un = S.unread[id] || 0;
        const pic = id.startsWith('g-') ? groupPic : ava(c.title, c.hue);
        return `<a class="row link ${un ? 'unread' : ''}" href="#chat-${esc(id)}" ${id === selected ? 'aria-current="page"' : ''}><span class="unread-mark" ${un ? '' : 'style="visibility:hidden"'}></span>${pic}<span class="grow"><h3>${esc(c.title)}</h3><p>${un ? `${un} ${plural(un, ['новое сообщение', 'новых сообщения', 'новых сообщений'])}: ` : ''}${last ? (last.who === 'me' ? 'Вы: ' : '') + esc(last.text) : 'Сообщений пока нет'}</p></span><span class="time">${last ? esc(last.t) : ''}</span>${chev}</a>`;
      }).join('') : '<div class="empty" style="padding:24px 16px"><h3>Чатов пока нет</h3><p>Предложите знакомство маме из раздела «Поблизости» или запишитесь на прогулку.</p><a class="btn sm" href="#moms">Найти маму для прогулки</a></div>'}</div>`;
  };
  V.chats = () => isWide()
    ? `<div class="split"><div class="split-list">${chatList('')}</div><div class="split-detail"><div class="pane-empty"><h2>Выберите переписку</h2><p>Откройте чат слева, чтобы договориться о прогулке. Стрелки вверх и вниз переключают чаты.</p></div></div></div>`
    : `<div class="scr">${chatList('')}</div>`;

  V.chat = id => isWide()
    ? `<div class="split"><div class="split-list">${chatList(id)}</div><div class="split-detail">${thread(id)}</div></div>`
    : thread(id);
  const thread = id => {
    if (!S.chats[id]) S.chats[id] = [];
    S.unread[id] = 0; save();
    const c = chatTitle(id), group = id.startsWith('g-');
    const msgs = S.chats[id].map(m => {
      const from = !group || m.who === 'me' ? '' : `<span class="from">${esc((momById(m.who) || {}).name || m.name || '')}</span>`;
      return `<div class="msg ${m.who === 'me' ? 'me' : ''}">${from}${esc(m.text)}<small>${esc(m.t)}</small></div>`;
    }).join('');
    return `<div class="chat">
      <div class="chat-head">
        <a class="icon-btn back-btn" href="#chats" aria-label="Вернуться к чатам" data-tip="Вернуться к чатам">${I.back}</a>
        ${group ? groupPic : ava(c.title, c.hue)}
        <div class="grow"><b>${esc(c.title)}</b><span class="sub">${esc(c.sub)}</span></div>
        ${group ? '' : iconBtn('chat-menu', 'Показать действия', I.dots, `data-id="${esc(id)}" aria-haspopup="dialog"`, 'tip-end')}
      </div>
      ${S.safetySeen[id] ? '' : `<div class="note" style="margin:12px 16px 0">${I.shield}<div class="grow">Первую встречу назначайте днём в людном месте. Не отправляйте адрес и номер квартиры.<button class="btn sm ghost" data-act="safety-ok" data-id="${esc(id)}">Скрыть подсказку</button></div></div>`}
      <div class="msgs" id="msgs">${msgs || `<div class="empty"><h3>Сообщений пока нет</h3><p>${id.startsWith('g-') && (allWalks().find(w => 'g-' + w.id === id) || {}).cancelled ? 'Прогулку отменили. Здесь можно договориться о другом дне.' : 'Напишите, когда вы обычно гуляете, и договоритесь о месте.'}</p></div>`}</div>
      <form class="send" data-form="send" data-id="${esc(id)}">
        <label for="msg">Сообщение ${esc(c.to)}</label>
        <input class="input" id="msg" data-chat="${esc(id)}" autocomplete="off" value="${esc(S.msgDraft[id] || '')}" enterkeyhint="send">
        <button class="icon-btn fill tip-up" aria-label="Отправить сообщение" data-tip="Отправить сообщение, Enter">${I.send}</button>
      </form>
    </div>`;
  };

  const checkExtra = () => `<p class="hint" style="margin-top:16px">Тексты прототипа перед запуском проверяет юрист: сроки и правила выплат меняются.</p>
      ${S.onboarded ? '' : `<div class="panel"><h3>Ищете компанию для прогулок?</h3><p>Найдём мам с малышами того же возраста в вашем районе.</p><a class="btn sm" href="#login">Начать</a></div>`}`;
  V.checklist = () => {
    const all = D.checklist.flatMap(g => g.items), d = all.filter(i => S.done[i.id]).length, tab = S.todoTab;
    const keep = it => tab === 'all' || (tab === 'left' ? !S.done[it.id] : !!S.done[it.id]);
    const groups = D.checklist.map(g => ({ g, items: g.items.filter(keep) })).filter(x => x.items.length);
    const empty = tab === 'left' ? ['Всё сделано', 'Все пункты отмечены. Загляните в «Сделано», если нужно что-то проверить.']
      : ['Пока ничего не отмечено', 'Отмечайте пункты, когда закончите с ними, и они появятся здесь.'];
    return `<div class="scr wide">
      <div class="top"><a class="back" href="#${S.onboarded ? 'home' : 'welcome'}">${I.back}${S.onboarded ? 'Главная' : 'Назад'}</a></div>
      <div class="head"><div><h1>Первые 30 дней</h1><p>Документы, выплаты и врачи после роддома${region() ? `. Регион: ${esc(region())}` : ''}.</p></div></div>
      <div class="check-grid"><aside class="check-sum" aria-label="Прогресс и фильтр">
      <div class="progress" role="progressbar" aria-label="Сделано пунктов" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${d}"><i style="transform:scaleX(${(d / all.length).toFixed(3)})"></i></div>
      <p class="small muted" style="margin:0 0 16px">Сделано ${d} из ${all.length}</p>
      <div class="seg" role="group" aria-label="Какие пункты показать">${[['all', 'Все'], ['left', 'Осталось'], ['done', 'Сделано']].map(([v, l]) => `<button aria-pressed="${tab === v}" data-act="ttab" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="wide-only">${checkExtra()}</div>
      </aside><div class="check-list">
      ${groups.length ? groups.map(({ g, items }) => `<h2 class="sec">${esc(g.group)}</h2><div class="group">${items.map(todoItem).join('')}</div>`).join('')
        : `<div class="group"><div class="empty"><h3>${empty[0]}</h3><p>${empty[1]}</p><button class="btn sm" data-act="ttab" data-v="all">Показать все пункты</button></div></div>`}
      <div class="narrow-only">${checkExtra()}</div>
      </div></div>
    </div>`;
  };

  const SET = [['set-about', 'О вас'], ['set-account', 'Аккаунт'], ['set-docs', 'Документы'], ['set-place', 'Город и район'], ['set-privacy', 'Статус'], ['set-notify', 'Уведомления'], ['set-safety', 'Безопасность'], ['set-help', 'Помощь'], ['set-proto', 'Прототип']];
  V.profile = () => `<div class="scr settings"><div class="settings-grid">
    <nav class="set-nav" aria-label="Разделы профиля">${SET.map(([id, l]) => `<button data-act="jump" data-to="${id}">${l}</button>`).join('')}</nav>
    <div>
    <div class="me">${myAva('lg')}<div><h1>${esc(S.name)}</h1><p>Малыш: ${esc(kidsText())}</p></div></div>
    <div class="note">${I.shield}<div class="grow">Профиль подтверждён ${verifierName(S.verifyBy)}. В MommyFlow только подтверждённые мамы.</div></div>
    <h2 class="sec" id="set-about">О вас</h2>
    <div class="group">
      <button class="row link" data-act="name-info" aria-haspopup="dialog"><span class="grow"><h3>Имя</h3><p>${esc(S.name)} — из ${nameSrc(S.verifyBy)}</p></span>${chev}</button>
      <a class="row link" href="#child"><span class="grow"><h3>Ребёнок</h3><p>Малыш: ${esc(kidsText())}. Изменить возраст и пол</p></span>${chev}</a>
      <a class="row link" href="#about"><span class="grow"><h3>Интересы и время прогулок</h3><p>${esc([S.interests.join(', '), S.times.join(', ').toLowerCase()].filter(Boolean).join(' · ') || 'Не заполнено')}</p></span>${chev}</a>
    </div>
    <h2 class="sec" id="set-account">Аккаунт</h2>
    <div class="group">
      <a class="row link" href="#phone"><span class="grow"><h3>Номер телефона</h3><p>${S.phone ? `+7 ••• •••-••-${S.phone.slice(-2)}. Сменить номер` : 'Не указан. Добавить номер — чтобы входить и по SMS'}</p></span>${chev}</a>
      <div class="row"><span class="grow"><h3>Подтверждён ${verifierName(S.verifyBy)}</h3><p>${S.verifiedAt ? new Date(S.verifiedAt + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</p></span></div>
      <button class="row link" data-act="sub-open" aria-haspopup="dialog"><span class="grow"><h3>Подписка</h3><p>${subActive() ? 'Активна (демо). Точка на карте для новых прогулок' : 'Не оформлена. С ней — точка на карте для новых прогулок'}</p></span>${chev}</button>
      <button class="row link" data-act="logout"><span class="grow"><h3>Выйти</h3><p>Данные останутся. Войти снова — по номеру${S.phone ? '' : ' или через Госуслуги'}</p></span>${chev}</button>
    </div>
    <h2 class="sec" id="set-docs">Документы</h2>
    <div class="group">${D.docs.map(d => `<a class="row link" href="#doc-${d.id}"><span class="grow"><h3>${d.title}</h3></span>${chev}</a>`).join('')}</div>
    <h2 class="sec" id="set-place">Город и район</h2>
    <div class="group">
      <a class="row link" href="#city"><span class="grow"><h3>Город</h3><p>${esc(cityName())}</p></span>${chev}</a>
      <a class="row link" href="#area"><span class="grow"><h3>Район</h3><p>${esc(S.district ? S.area : WHOLE)}</p></span>${chev}</a>
    </div>
    <h2 class="sec" id="set-privacy">Статус: как вас видят</h2>
    <div class="group vis-list" role="group" aria-label="Статус">${visRows(['now', 'plan', 'hidden'])}</div>
    <p class="hint">Точный адрес не видит никто. «Гуляю сейчас» выключается сам, когда прогулка заканчивается.</p>
    <h2 class="sec" id="set-notify">Уведомления</h2>
    <div class="group">${[['invites', 'Приглашения и запросы на знакомство', 'Когда вас зовут гулять или хотят познакомиться'],
      ['walkers', 'Мама поблизости вышла гулять', 'Выключено, пока вы не включите: таких уведомлений может быть много']].map(([k, t, s]) => `
      <div class="toggle"><span>${t}<small>${s}</small></span><button class="switch" role="switch" aria-checked="${S.settings[k]}" aria-label="${t}" data-act="setting" data-k="${k}"></button></div>`).join('')}</div>
    <h2 class="sec" id="set-safety">Безопасность</h2>
    <div class="group">
      <button class="row link" data-act="rules" aria-haspopup="dialog"><span class="grow"><h3>Правила сообщества</h3><p>Что можно и чего нельзя в приложении</p></span>${chev}</button>
      <button class="row link" data-act="meet-rules" aria-haspopup="dialog"><span class="grow"><h3>Как безопасно встретиться</h3><p>Пять правил перед первой прогулкой</p></span>${chev}</button>
      <div class="row"><span class="grow"><h3>Заблокированные</h3><p>${S.blocked.length ? S.blocked.map(id => esc((momById(id) || {}).name || blockedNames[id] || 'мама')).join(', ') : 'Никого'}</p></span>${S.blocked.length ? '<button class="btn sm ghost" data-act="unblock">Разблокировать всех</button>' : ''}</div>
    </div>
    <h2 class="sec" id="set-help">Помощь</h2>
    <div class="group"><button class="row link" data-act="intro-again" aria-haspopup="dialog"><span class="grow"><h3>Как пользоваться приложением</h3><p>Три коротких подсказки и подсказки в разделах заново</p></span>${chev}</button></div>
    <h2 class="sec" id="set-proto">Прототип</h2>
    <div class="group"><button class="row link" data-act="screens" aria-haspopup="dialog"><span class="grow"><h3>Экраны прототипа</h3><p>Все экраны, включая первый вход</p></span>${chev}</button></div>
    <div class="danger-zone"><h2>Удаление аккаунта</h2><p>Удаляет профиль, номер телефона, отметку о подтверждении, данные о ребёнке, прогулки и переписку.</p>
      <button class="btn sm danger-ghost" data-act="delete-account" aria-haspopup="dialog">Удалить аккаунт</button></div>
    </div></div>
  </div>`;

  V.mom = id => {
    const m = momById(id);
    if (!m) return V.home();
    const shared = common(m);
    const hers = allWalks().filter(w => (w.going || []).includes(m.id) || w.host === m.id).sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    const rel = relation(m.id), live = liveOf(m.id);
    return `<div class="scr detail">
      <div class="top"><a class="back" href="#moms">${I.back}Поблизости</a>${iconBtn('mom-menu', 'Показать действия', I.dots, `data-id="${m.id}" aria-haspopup="dialog"`, 'tip-end')}</div>
      <div class="mom-grid"><section class="mom-card-lg" aria-label="Профиль">
      <div class="mom-hero">${ava(m.name, m.hue, 'lg')}<h1>${esc(m.name)}${liveOf(m.id) ? ` ${walkMark}` : ''}</h1>
        <p>${esc(m.kidNote.charAt(0).toUpperCase() + m.kidNote.slice(1))}.${zoneName(m.zone) ? ` Обычно гуляет: ${esc(zoneName(m.zone))}.` : ''}</p>
        <p>${m.walks ? `${m.walks} ${plural(m.walks, ['прогулка', 'прогулки', 'прогулок'])}, в приложении` : 'В приложении'} ${esc(m.since)}</p></div>
      ${live ? `<div class="panel now" style="margin:16px 0 0"><h3>Гуляет сейчас${zoneName(walkZone(live)) ? `: ${esc(zoneName(walkZone(live)))}` : ''}</h3><p>Ещё ${live.left} мин. ${esc(live.note)}</p>
        <div class="row-btns">${rel === 'contact' ? `<button class="btn sm ${S.joined.includes(m.id) ? 'ghost' : ''}" data-act="join-now" data-id="${m.id}">${S.joined.includes(m.id) ? 'Отменить' : 'Присоединиться'}</button>` : rel === 'none' ? `<button class="btn sm" data-act="join-now" data-id="${m.id}">Попроситься присоединиться</button>` : ''}</div></div>` : ''}
      ${rel === 'contact' ? `<div class="row-btns" style="margin-top:16px"><button class="btn" style="flex:1" data-act="invite-walk" data-id="${m.id}" aria-haspopup="dialog">Позвать гулять</button><a class="btn ghost" style="flex:1" href="#chat-${m.id}">Написать</a></div>`
        : rel === 'out' ? `<div class="note" style="margin-top:16px">${I.info}<div class="grow">Запрос отправлен. Когда ${esc(m.name)} его примет, откроется чат.<button class="btn sm ghost" data-act="req-cancel" data-id="${m.id}">Отменить запрос</button></div></div>`
        : rel === 'in' ? `<div class="note" style="margin-top:16px">${I.chats}<div class="grow">${esc(m.name)} хочет познакомиться: «${esc(S.requestsIn.find(r => r.mom === m.id).text)}»<div class="row-btns" style="margin-top:8px"><button class="btn sm" data-act="req-accept" data-id="${m.id}">Принять запрос</button><button class="btn sm ghost" data-act="req-decline" data-id="${m.id}">Отклонить запрос</button></div></div></div>`
        : `<div class="row-btns" style="margin-top:16px"><button class="btn" style="flex:1" data-act="req-open" data-id="${m.id}" aria-haspopup="dialog">Предложить познакомиться</button></div>
           <p class="hint">Чат откроется, когда ${esc(m.name)} примет запрос.</p>`}
      </section><div class="mom-body">
      <h2 class="sec">О себе</h2>
      <p class="prose">${esc(m.about)}</p>
      <h2 class="sec">Интересы</h2>
      <p class="prose">${esc(m.interests.map((x, i) => i ? x.toLowerCase() : x).join(', '))}.</p>
      ${shared.length ? `<p class="hint">Общее с вами: ${esc(shared.join(', ').toLowerCase())}.</p>` : ''}
      <h2 class="sec">Её прогулки <span>${hers.length ? hers.length : ''}</span></h2>
      ${hers.length ? `<div class="group">${hers.map(w => walkItem(w)).join('')}</div>`
        : `<div class="group"><div class="empty"><h3>Пока не записалась на прогулки</h3><p>${rel === 'contact' ? `Позовите ${esc(m.acc)} гулять: она получит приглашение в чат.` : `Предложите ${esc(m.dat)} познакомиться, а потом позовите гулять.`}</p></div></div>`}
      </div></div>
    </div>`;
  };

  // ---------- render & routing ----------
  const SCREENS = [['welcome', 'Приветствие'], ['login', 'Вход по телефону'], ['code', 'Код из SMS'], ['consent', 'Согласие на обработку данных'], ['verify', 'Подтверждение профиля'],
    ['city', 'Выбор города'], ['area', 'Район и видимость'], ['child', 'Возраст малыша'], ['about', 'О себе'], ['doc-policy', 'Документы'],
    ['intro', 'Подсказки при первом входе'], ['home', 'Главная'], ['moms', 'Поблизости: поиск и фильтры'], ['mom-anya', 'Профиль мамы'], ['mom-marina', 'Входящий запрос на знакомство'],
    ['walks', 'Прогулки'], ['new-walk', 'Новая прогулка'], ['chats', 'Чаты и запросы'], ['chat-anya', 'Чат с мамой'], ['checklist', 'Первые 30 дней'], ['diary', 'Дневник малыша'], ['profile', 'Мой профиль']];
  // Регистрация идёт по шагам: вход → согласие → подтверждение → анкета. Ссылка дальше текущего шага ведёт на него.
  const FLOW = ['consent', 'verify', 'city', 'area', 'child', 'about'];
  const FREE = ['welcome', 'login', 'code', 'doc', 'checklist', 'refused'];
  const nextStep = () => !S.signedIn ? 'login' : !S.consentAt ? 'consent' : !S.verified ? 'verify' : !S.city ? 'city' : !S.area ? 'area' : !S.children.length ? 'child' : !S.name ? 'about' : null;
  const gate = base => {
    if (base === 'code' && !S.pending.phone) return 'login';
    if (base === 'phone' && !(S.signedIn && S.onboarded)) return S.signedIn ? nextStep() || 'about' : S.onboarded ? 'login' : 'welcome';
    if (base === 'consent' && !S.signedIn && S.pending.provider) return null;
    if (!S.signedIn) {
      if (FLOW.includes(base)) return 'login';
      if (FREE.includes(base)) return null;
      if (S.onboarded) return 'login';
      demoFill(); return null;
    }
    if (S.onboarded) {
      if (['login', 'consent'].includes(base) || (base === 'code' && !S.pending.change)) return 'home';
      return !S.area && !['area', 'city', 'doc', 'checklist', 'welcome'].includes(base) ? 'area' : null;
    }
    if (['login', 'code'].includes(base)) return nextStep() || 'about';
    if (['welcome', 'doc', 'checklist'].includes(base)) return null;
    const step = nextStep() || 'about';
    return FLOW.includes(base) && FLOW.indexOf(base) <= FLOW.indexOf(step) ? null : step;
  };
  // Bottom tabs on a phone get the short name; the sidebar has room for the full one.
  const TABS = [['home', 'Главная', I.home], ['moms', 'Поблизости', I.near, 'Рядом'], ['walks', 'Прогулки', I.walks], ['chats', 'Чаты', I.chats], ['profile', 'Профиль', I.user]];
  let first = true;

  let resendTick = null;
  const startResend = () => {
    clearInterval(resendTick);
    let left = 60;
    const btn = document.getElementById('resend'); if (!btn) return;
    btn.disabled = true; btn.innerHTML = 'Отправить код ещё раз через <span id="resend-s">60</span> с';
    resendTick = setInterval(() => {
      left -= 1;
      const b = document.getElementById('resend');
      if (!b) { clearInterval(resendTick); return; }
      if (left > 0) { document.getElementById('resend-s').textContent = left; return; }
      clearInterval(resendTick); b.disabled = false; b.textContent = 'Отправить код ещё раз';
    }, 1000);
  };
  let navigating = false; // set by route(): the URL already moved, so a sheet open at that moment must not step back again
  const render = () => {
    const i = current.indexOf('-');
    const base = i > 0 ? current.slice(0, i) : current, id = i > 0 ? current.slice(i + 1) : '';
    closeSheet(true, navigating);
    navigating = false;
    clearInterval(resendTick);
    const chrome = S.onboarded && ['home', 'moms', 'walks', 'chats', 'chat', 'new', 'checklist', 'diary', 'profile', 'mom', 'city', 'area', 'about'].includes(base);
    // A demo profile filled for a visitor who opened an app screen directly must not pass for a real, verified account.
    const demoBar = chrome && S.demo ? `<p class="demo-bar" role="note">${I.info}<span>${DEMO_NOTE}</span></p>` : '';
    view.innerHTML = demoBar + (Object.hasOwn(V, base) ? V[base] : V.home)(id);
    document.getElementById('demo-side').hidden = !(chrome && S.demo);
    if (base === 'code') startResend();
    appEl.classList.toggle('chrome', chrome);
    side.hidden = !chrome;
    tabbar.hidden = !chrome || ['chat', 'new', 'city', 'area', 'about'].includes(base);
    const unread = Object.entries(S.unread).filter(([k]) => !S.blocked.includes(k)).reduce((a, [, b]) => a + (b || 0), 0) + S.requestsIn.filter(r => !S.blocked.includes(r.mom)).length;
    const sec = { chat: 'chats', new: 'walks', mom: 'moms', checklist: 'home', diary: 'home', city: 'profile', area: 'profile', about: 'profile' }[base] || base;
    tabbar.innerHTML = TABS.map(([k, l, ic, short]) => `<a class="tab ${sec === k ? 'on' : ''}" href="#${k}" ${sec === k ? 'aria-current="page"' : ''} ${short ? `aria-label="${l}"` : ''}>${ic}<span class="tl">${short || l}</span>${k === 'chats' && unread ? '<i class="dot" aria-label="Есть новые сообщения или запросы"></i>' : ''}</a>`).join('');
    sideNav.innerHTML = TABS.map(([k, l, ic]) => `<a class="${sec === k ? 'on' : ''}" href="#${k}" ${sec === k ? 'aria-current="page"' : ''}>${ic}${l}${k === 'chats' && unread ? `<span class="count" aria-label="Новых сообщений и запросов: ${unread}">${unread}</span>` : ''}</a>`).join('');
    scrollToY(0);
    if (base === 'chat') {
      if (isWide()) { const m = document.getElementById('msgs'); if (m) m.scrollTop = m.scrollHeight; }
      else scrollToY(document.body.scrollHeight);
    }
  };

  const route = () => {
    // The district may have changed (sign-up, «Район» in the profile): load its places, then redraw.
    if (booted) { const was = geoFor, job = loadGeo(); if (geoFor !== was) job.then(ok => { if (ok && !sheetRoot.innerHTML) rerender(); }); }
    let name = location.hash.slice(1);
    if (name === 'new-walk') name = 'new';
    if (!name) name = S.onboarded ? 'home' : 'welcome';
    let intro = false;
    if (name === 'intro') { name = 'home'; intro = true; history.replaceState(null, '', '#home'); }
    // A link can put anything after #. Only real screens open: #constructor or #__proto__ would otherwise reach Object's own methods and blank the page or print the link text.
    if (!Object.hasOwn(V, name.split('-')[0])) { name = S.onboarded ? 'home' : 'welcome'; history.replaceState(null, '', '#' + name); }
    const base = name.split('-')[0], ref = name.slice(base.length + 1);
    const to = base === 'doc' && !D.docs.some(d => d.id === ref) ? (S.onboarded ? 'home' : 'welcome') : gate(base);
    if (to) { history.replaceState(null, '', '#' + to); route(); return; }
    if (base === 'doc' && !current.startsWith('doc-')) docFrom = current;
    if (base !== 'child') draftKids = null;
    if (base !== 'about') ownOpen = false;
    if ((base === 'chat' && !openChat(ref)) || (base === 'mom' && !openMom(ref))) {
      const m = momById(ref), blocked = m && S.blocked.includes(ref);
      // A mom's chat opens only after she accepted: a link to it goes to her profile instead.
      if (base === 'chat' && m && !blocked) {
        name = 'mom-' + ref;
        toast(`Сначала предложите ${m.dat} познакомиться: чат откроется, когда она примет запрос.`);
      } else {
        name = base === 'chat' ? 'chats' : 'moms';
        toast(blocked ? `Вы заблокировали ${m.acc}. Снять блокировку можно в профиле.` : 'Ссылка устарела: такого чата или профиля нет.');
      }
      history.replaceState(null, '', '#' + name);
    }
    if (name === 'about' && S.onboarded && current !== 'about') aboutSnap = clone({ name: S.name, interests: S.interests, times: S.times });
    if (name === 'about' && current !== 'about') ownPool = ownInterests();
    // Ticks in «О себе» save at once, like everywhere else: leaving by the sidebar or Back keeps them (owner, 16.12 — they
    // used to be undone silently). Only «Отменить» puts the profile back as it was.
    if (current === 'about' && name !== 'about') aboutSnap = null;
    if (current === 'new' && name !== 'new' && S.walkDraft && S.walkDraft.dirty) toast('Черновик прогулки сохранён. Вернитесь, чтобы закончить.', { to: 'new-walk', label: 'Вернуться к черновику' });
    current = name;
    navigating = true;
    render();
    if (API.on && base === 'chat') loadChat(ref);
    if (name === 'home' && S.onboarded && (intro || !S.introSeen)) { introStep = 0; introFrom = ''; introSheet(); first = false; return; }
    if (!first) {
      if (name.startsWith('chat-') && isWide()) document.getElementById('msg')?.focus({ preventScroll: true });
      else view.focus({ preventScroll: true });
    }
    first = false;
  };
  // While a sheet closes by itself it steps back over its own history entry; a navigation asked for meanwhile waits for that step.
  let sheetEntry = false, pendingBack = false, queued = null;
  const go = to => { if (pendingBack) { queued = to; return; } if (location.hash === '#' + to) route(); else location.hash = to; };

  // ---------- sheet (focus trapped, focus restored) & toast ----------
  let lastFocus = null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const openSheet = (html, focusSel, kind = 'panel') => {
    if (!sheetRoot.innerHTML) lastFocus = document.activeElement;
    // A history entry per open sheet, so the system Back button closes the sheet instead of leaving the screen.
    if (!sheetRoot.innerHTML && !sheetEntry) { history.pushState({ mrSheet: true }, ''); sheetEntry = true; }
    // kinds: panel (bottom sheet / slide-over), dialog (confirmation, alertdialog), center (centred, plain dialog)
    sheetRoot.innerHTML = `<div class="backdrop" data-act="close-sheet"></div><div class="sheet ${kind === 'panel' ? '' : 'dialog'}" role="${kind === 'dialog' ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="sheet-title">${html}</div>`;
    const sheet = sheetRoot.querySelector('.sheet');
    (focusSel && sheet.querySelector(focusSel) || sheet.querySelector(FOCUSABLE))?.focus();
  };
  const closeSheet = (silent, viaHistory) => {
    if (!sheetRoot.innerHTML) return;
    sheetRoot.innerHTML = '';
    if (sheetEntry) { sheetEntry = false; if (!viaHistory) { pendingBack = true; history.back(); } }
    if (silent) return;
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); else view.focus({ preventScroll: true });
    lastFocus = null;
  };
  let toastTimer;
  const toast = (text, action) => {
    clearTimeout(toastTimer);
    toastRoot.innerHTML = `<div class="toast" role="status"><span class="grow">${esc(text)}</span>${action ? `<button data-act="toast-go" data-to="${action.to}">${esc(action.label)}</button>` : ''}</div>`;
    toastTimer = setTimeout(() => { toastRoot.innerHTML = ''; }, action ? 7000 : 3200);
  };
  const sheetChips = (id, label, opts, cur) => `<div class="field"><span class="lbl" id="${id}-lbl">${label} <span class="req" aria-hidden="true">*</span></span><div class="chips" role="group" aria-labelledby="${id}-lbl">${opts.map(([v, l]) => `<button class="chip ${cur === v ? 'on' : ''}" data-act="draft" data-k="${id}" data-v="${esc(v)}" aria-pressed="${cur === v}">${esc(l)}</button>`).join('')}</div></div>`;
  const cancelBtn = '<button class="btn ghost" data-act="close-sheet" id="sheet-cancel">Отменить</button>';
  const addMsg = (id, who, text) => { (S.chats[id] = S.chats[id] || []).push({ who, text, t: hhmm(now()) }); };
  const replies = {
    anya: 'Отлично, я у пруда на лавочке, с зелёной коляской.', katya: 'Давай! Мы на площадке у второго корпуса.',
    marina: 'Ура, я как раз никого тут не знаю. Договорились!', lilia: 'Мы у моста, двойную коляску видно издалека.',
    olya: 'С радостью, только мы после сна, ближе к пяти.', sveta: 'Могу в обед, давай в 13:00?', dina: 'Мы ненадолго, но приходи!'
  };

  // ---------- form validation: first blur, then clear on focus or typing ----------
  const showErr = (input, on) => {
    const err = document.getElementById(input.dataset.req);
    if (err) err.hidden = !on;
    input.setAttribute('aria-invalid', on ? 'true' : 'false');
  };
  let keepErr = false;
  const fieldErr = (input, text, focus = true) => {
    const err = document.getElementById(input.dataset.req); if (err) err.textContent = text;
    showErr(input, true); if (focus) { keepErr = true; input.focus(); keepErr = false; }
    return false;
  };
  const requireValue = input => { const ok = !!input.value.trim(); showErr(input, !ok); if (!ok) { keepErr = true; input.focus(); keepErr = false; } return ok; };

  // ---------- sheets ----------
  const walkSheet = focusSel => {
    openSheet(`<h2 id="sheet-title">Гуляю сейчас</h2><p>Мамы района увидят место, где вы гуляете, — областью, без адреса, пока не закончите прогулку. Геопозиция не нужна: место выберите сами.</p>
      ${placeField('walk', draft)}
      ${sheetChips('min', 'Сколько ещё гуляете', [['30', '30 минут'], ['60', '1 час'], ['120', '2 часа']], draft.min)}
      <div class="field"><label for="walk-note">Что вы делаете <span class="opt">(необязательно)</span></label><input id="walk-note" class="input" placeholder="Например, иду к горке" value="${esc(draft.note || '')}" autocomplete="off"></div>
      <div class="btns"><button class="btn" data-act="confirm-walk">Начать прогулку</button>${cancelBtn}</div>`, focusSel);
  };
  // A place on the scheme: who walks there now, walk here, show as a list; yours can be deleted, others' reported.
  const zoneSheet = id => {
    const z = zoneById(id), own = z.by === 'me', other = z.by && !own;
    const here = D.walkingNow.filter(w => !S.blocked.includes(w.mom) && momById(w.mom) && walkZone(w) === id);
    const rows = here.map(w => { const m = momById(w.mom); return `<a class="row link" href="#mom-${m.id}">${ava(m.name, m.hue)}<span class="grow"><h3>${esc(m.name)}</h3><p>${esc(m.kidNote)}, ещё ${w.left} мин</p></span>${chev}</a>`; }).join('');
    openSheet(`<h2 id="sheet-title">${esc(z.name)}</h2>
      <p>${own ? 'Вы добавили это место. Его видят все мамы района.' : other ? `Место добавила ${esc((momById(z.by) || {}).name || z.byName || 'мама района')}. Его видят все мамы района.` : z.g ? 'Название по ближайшей улице: в карте у этого места нет имени.' : G && z.rank != null ? 'Место района из карты OpenStreetMap.' : 'Место района.'}</p>
      <h3 class="lbl">Сейчас гуляют</h3>
      ${rows ? `<div class="group">${rows}</div>` : '<p class="hint">Сейчас здесь никто не гуляет.</p>'}
      <div class="btns"><button class="btn" data-act="zone-walk" data-id="${esc(id)}">${S.walking ? 'Перейти сюда' : 'Гуляю здесь'}</button><button class="btn ghost" data-act="zone-list" data-id="${esc(id)}">Показать списком</button></div>
      ${own ? `<button class="btn sm danger-ghost" data-act="place-delete" data-id="${esc(id)}" aria-haspopup="dialog">Удалить место</button>`
        : other ? `<button class="btn sm ghost" data-act="place-report" data-id="${esc(id)}">Пожаловаться на место</button>` : ''}`);
  };
  // A new place: a rough mark on the scheme and the name moms know it by. No addresses: moms' safety first.
  let placeDraft = null;
  const placeSheet = () => openSheet(`<h2 id="sheet-title">Новое место</h2>
      <p>Отметьте на схеме, где это примерно, и назовите так, как место знают мамы района. Его увидят все мамы района — областью, без точки.</p>
      <div class="map pick" id="place-map">${mapSvg({ pick: true, pin: placeDraft.x != null ? { x: placeDraft.x, y: placeDraft.y } : null, pinId: 'place-pin' })}</div>
      <div class="field"><label for="place-name">Название <span class="req" aria-hidden="true">*</span></label>
        <input id="place-name" class="input" maxlength="${PLACE_LEN}" value="${esc(placeDraft.name || '')}" data-enter="place-add" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" aria-required="true" aria-describedby="place-hint place-err">
        <p class="hint" id="place-hint">Например, «Сквер у ДК» или «Площадка у фонтана». До ${PLACE_LEN} символов, без адресов, номеров домов и телефонов.</p>
        <p class="err" id="place-err" role="alert" hidden></p></div>
      <div class="btns"><button class="btn" data-act="place-add">Добавить место</button><button class="btn ghost" data-act="place-cancel">Отменить</button></div>`, '#place-name');
  const { PLACE_ADDR } = R;
  const placeBack = id => {
    const back = placeDraft && placeDraft.back; placeDraft = null;
    if (back === 'pick') { if (id) Object.assign(pick, { zone: id, pin: null }); pickSheet(); return; }
    closeSheet(true); rerender();
  };

  // ---------- «Место встречи»: one picker for «Гуляю сейчас» and «Новая прогулка» ----------
  // The form keeps one row; the picker holds search, recent places, the scheme, the list of district places and a detail.
  const { DETAIL_LEN } = R;
  const DETAIL_ERR = 'Без адресов, номеров домов, ссылок и телефонов — так мы бережём безопасность мам. Напишите ориентир: «у главного входа».';
  const { detailBad } = R;
  const detailErr = (m, focus) => { const input = document.getElementById('pl-detail'), e = document.getElementById('pl-err'); e.textContent = m; e.hidden = false; input.setAttribute('aria-invalid', 'true'); if (focus) input.focus(); };
  const lastPlace = (forNew = false) => {
    const r = recentPlaces(forNew ? 'new' : 'walk')[0];
    return r ? { zone: r.zone, pin: r.pin, addr: r.addr || null, detail: r.detail } : { zone: zoneById(S.lastZone || 'park').id, pin: null, addr: null, detail: '' };
  };
  // Recent places for a picker: «Гуляю сейчас» takes no address; a new walk without a subscription takes no point.
  const recentPlaces = (f = 'walk') => S.recentPlaces
    .filter(r => r.addr ? f === 'new' : r.pin ? f === 'walk' || subActive() : allZones().some(z => z.id === r.zone)).slice(0, 3);
  const rememberPlace = o => {
    const r = { zone: o.zone || null, pin: o.pin || null, addr: o.addr || null, detail: o.detail || '' };
    S.recentPlaces = [r].concat(S.recentPlaces.filter(x => placeLabel(x) !== placeLabel(r) || JSON.stringify(x.pin) !== JSON.stringify(r.pin))).slice(0, 5);
    if (r.zone) S.lastZone = r.zone;
  };
  const placeField = (f, o, eid = f === 'new' ? 'nw-place-err' : 'walk-place-err') => `<div class="field"><div class="group"><button class="row link pick-row" data-act="pick-place" data-for="${f}" aria-haspopup="dialog" aria-describedby="${eid}">
      <span class="row-ico" aria-hidden="true">${I.near}</span><span class="grow"><h3>Место встречи <span class="req" aria-hidden="true">*</span></h3><p>${esc(placeLabel(o) || (f === 'new' ? 'Укажите адрес или место района' : 'Выберите на схеме или в списке мест района'))}</p></span>${chev}</button></div>
      <p class="err" id="${eid}" role="alert" hidden>${f === 'new' ? 'Укажите место встречи: адрес или место района.' : 'Выберите место встречи — на схеме или в списке мест района.'}</p></div>`;
  let pick = null;
  const pickSel = () => `<b>Выбрано:</b> ${esc(placeName(pick) || 'пока ничего')}`;
  const pickName = () => !pick.pin ? '' : ownPlaces().length < PLACES_MAX
    ? '<button class="btn sm ghost" data-act="pl-name" aria-haspopup="dialog">Назвать и добавить в места района</button>'
    : '<p class="hint">Вы добавили три своих места — это максимум. Точку можно оставить без названия.</p>';
  // A new walk takes an address (street, then house, from the district's data); a point on the map needs a subscription.
  // «Гуляю сейчас» stays as it was: places and a free point, no address.
  const isNew = () => !!pick && pick.for === 'new';
  const canPoint = () => !isNew() || subActive();
  const addrBlock = () => !G || !G.houses.size
    ? `<p class="hint" id="pl-noaddr">Адреса этого района ещё не загружены из карты. Пока выберите место района${canPoint() ? ' или точку на схеме' : ''}.</p>`
    : `<div class="field addr-field"><label for="pl-street">Улица</label>
        <input id="pl-street" class="input" type="text" autocomplete="off" enterkeyhint="next" placeholder="Начните вводить название" value="${esc(pick.street || '')}" aria-controls="pl-street-list" aria-expanded="false">
        <div class="dropdown" id="pl-street-list" hidden></div></div>
      <div class="field addr-field"><label for="pl-house">Дом</label>
        <input id="pl-house" class="input" type="text" autocomplete="off" enterkeyhint="done" placeholder="${pick.street ? 'Номер дома' : 'Сначала выберите улицу'}" value="${esc(pick.house || '')}"${pick.street ? '' : ' disabled'} aria-controls="pl-house-list" aria-expanded="false" aria-describedby="pl-addr-err">
        <div class="dropdown" id="pl-house-list" hidden></div>
        <p class="err" id="pl-addr-err" role="alert" hidden></p></div>`;
  const mapHint = () => {
    if (!G) return canPoint()
      ? 'Нажмите на место, чтобы выбрать его, или на пустое место — например, у вашего двора, — чтобы поставить точку.'
      : 'Нажмите на место района, чтобы выбрать его. Поставить точку на карте можно с подпиской.';
    const what = `Выберите ${isNew() && G.houses.size ? 'адрес или место из списка' : 'место из списка'} — оно появится на схеме.`;
    return canPoint() ? `${what} Или нажмите на схему — например, у вашего двора, — чтобы поставить точку.` : `${what} Поставить точку на карте можно с подпиской.`;
  };
  const pickSheet = () => {
    const rec = recentPlaces(pick.for);
    const search = `<div class="field"><label for="pl-q">Поиск места</label><div class="search-box">${I.search}<input id="pl-q" class="input" type="search" enterkeyhint="search" placeholder="Парк, сквер, площадка" value="${esc(pick.q || '')}" autocomplete="off"></div></div>`;
    const recent = rec.length ? `<div class="field"><span class="lbl" id="pl-recent-lbl">Недавние</span><div class="chips" id="pl-recent" role="group" aria-labelledby="pl-recent-lbl">${rec.map((r, i) => `<button class="chip" data-act="pl-recent" data-i="${i}">${esc(placeLabel(r))}</button>`).join('')}</div></div>` : '';
    const map = `<div class="map pick" id="pl-map">${mapSvg({ pick: true, sel: pick.zone, pin: pick.pin, pinId: 'pl-pin', addr: pick.addr, addrId: 'pl-addr' })}</div>
      <p class="hint map-hint" id="pl-map-hint">${mapHint()}</p>
      ${canPoint() ? '' : `<div class="paywall" id="pl-paywall" hidden><p>Поставить точку на карте можно с подпиской. Адрес и места района — бесплатно.</p><button class="btn sm" data-act="sub-open" data-back="pick">Оформить подписку</button></div>`}`;
    const list = `<div class="field"><span class="lbl" id="pl-list-lbl">Места района</span>
      <div class="group" id="pl-list" role="group" aria-labelledby="pl-list-lbl">${listZones().map(z => { const on = pick.zone === z.id, more = !on && !z.by && (z.rank ?? 0) >= PICK_TOP;
        return `<button class="row link vis pl-row ${on ? 'on' : ''}" data-act="pl-pick" data-id="${esc(z.id)}" data-key="${esc(ikey(z.name + ' ' + (z.kind || '')))}"${more ? ' data-more hidden' : ''} aria-pressed="${on}"><span class="mark" aria-hidden="true"></span><span class="grow"><h3>${esc(z.name)}</h3>${placeKind(z) ? `<p>${esc(placeKind(z))}</p>` : ''}</span></button>`; }).join('')}</div></div>
      ${listZones().some(z => (z.rank ?? 0) >= PICK_TOP) ? `<p class="hint" id="pl-more">Показаны ${PICK_TOP} крупных мест района. Остальные найдутся через поиск.</p>` : ''}
      <p class="hint" id="pl-none" hidden>Такого места в списке нет.${canPoint() ? ' Поставьте точку на схеме — например, у вашего двора.' : ''}</p>`;
    const intro = isNew()
      ? `Укажите адрес или выберите место района${subActive() ? ', или поставьте точку на схеме' : ''}. Улицу увидят все мамы района, номер дома — только те, кто записался на прогулку.`
      : 'Выберите место района или поставьте точку на схеме. Мамы увидят место областью, без адреса; детали — в чате.';
    openSheet(`<h2 id="sheet-title" tabindex="-1">Место встречи</h2><p>${intro}</p>
      ${isNew() ? `${addrBlock()}${recent}${map}${search}${list}` : `${search}${recent}${map}${list}`}
      <p class="pl-sel" id="pl-sel" aria-live="polite">${pickSel()}</p>
      <div id="pl-name-row">${pickName()}</div>
      <div class="field"><label for="pl-detail">Уточнение <span class="opt">(необязательно)</span></label>
        <input id="pl-detail" class="input" maxlength="${DETAIL_LEN}" value="${esc(pick.detail || '')}" data-enter="pl-done" autocomplete="off" enterkeyhint="done" aria-describedby="pl-detail-hint pl-err">
        <p class="hint" id="pl-detail-hint">Ориентир, например «у главного входа» или «у синей лавочки». До ${DETAIL_LEN} символов, без адресов и телефонов.</p>
        <p class="err" id="pl-err" role="alert" hidden></p></div>
      <div class="btns"><button class="btn" data-act="pl-done">Выбрать место</button><button class="btn ghost" data-act="pl-cancel">Отменить</button></div>`, '#sheet-title');
    filterPlaces(pick.q || '');
  };
  // Street and house dropdowns: only values from the district's data can be chosen.
  let streetItems = [];
  const dropdown = (id, html) => { const el = document.getElementById(id); if (!el) return; el.innerHTML = html; el.hidden = !html; document.querySelector(`[aria-controls="${id}"]`)?.setAttribute('aria-expanded', String(!!html)); };
  const showStreets = q => { streetItems = GEO.addrStreets(G, q);
    dropdown('pl-street-list', streetItems.map((o, i) => `<button type="button" class="opt" data-act="pl-street-pick" data-i="${i}">${esc(o.h ? `${o.s}, ${o.h.n}` : o.s)}</button>`).join('')); };
  const showHouses = q => dropdown('pl-house-list', (pick.street ? GEO.addrHouses(G, pick.street, q) : [])
    .map(h => `<button type="button" class="opt" data-act="pl-house-pick" data-n="${esc(h.n)}">${esc(h.n)}</button>`).join(''));
  const addrErr = m => { const e = document.getElementById('pl-addr-err'); if (!e) return; e.textContent = m; e.hidden = !m; document.getElementById('pl-house').toggleAttribute('aria-invalid', !!m); };
  const setAddr = h => {
    Object.assign(pick, { zone: null, pin: null, addr: { s: pick.street, n: h.n, x: h.x, y: h.y }, house: h.n });
    const house = document.getElementById('pl-house'); if (house) { house.disabled = false; house.value = h.n; }
    dropdown('pl-street-list', ''); dropdown('pl-house-list', ''); addrErr(''); pickRefresh();
  };
  // A place or a point was chosen: the address fields are emptied.
  const clearAddr = () => {
    Object.assign(pick, { addr: null, street: '', house: '' });
    const st = document.getElementById('pl-street'), house = document.getElementById('pl-house');
    if (st) st.value = ''; if (house) { house.value = ''; house.disabled = true; house.placeholder = 'Сначала выберите улицу'; }
    dropdown('pl-street-list', ''); dropdown('pl-house-list', ''); addrErr('');
  };
  const PICK_TOP = 20; // a real district has dozens of places: the biggest ones are listed, the rest are found by search
  const filterPlaces = q => {
    const nq = ikey(q); let last = null, shown = 0;
    const more = document.getElementById('pl-more'); if (more) more.hidden = !!nq;
    document.querySelectorAll('#pl-list .pl-row').forEach(r => {
      const on = nq ? r.dataset.key.includes(nq) : !('more' in r.dataset) || r.getAttribute('aria-pressed') === 'true';
      r.hidden = !on; r.classList.remove('last-shown'); if (on) { last = r; shown++; }
    });
    if (last) last.classList.add('last-shown');
    document.getElementById('pl-list').hidden = !shown;
    document.getElementById('pl-none').hidden = shown > 0;
  };
  // Update the picker in place: the sheet keeps its scroll and focus.
  const pickRefresh = () => {
    const map = document.getElementById('pl-map'); if (!map) return;
    map.innerHTML = mapSvg({ pick: true, sel: pick.zone, pin: pick.pin, pinId: 'pl-pin', addr: pick.addr, addrId: 'pl-addr' });
    const pay = document.getElementById('pl-paywall'); if (pay) pay.hidden = true;
    document.querySelectorAll('#pl-list .pl-row').forEach(b => { const on = b.dataset.id === pick.zone; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    document.getElementById('pl-sel').innerHTML = pickSel();
    document.getElementById('pl-name-row').innerHTML = pickName();
    document.getElementById('pl-err').hidden = true; document.getElementById('pl-detail').removeAttribute('aria-invalid');
  };
  const pickKeep = () => { pick.detail = document.getElementById('pl-detail').value; pick.q = document.getElementById('pl-q').value;
    const house = document.getElementById('pl-house'); if (house) pick.house = house.value; };
  const pickBack = () => { const f = pick.for; pick = null; if (f === 'walk') walkSheet('[data-act="pick-place"]'); else closeSheet(); };
  // ---------- Subscription (demo): no payment; on and off in one tap, as the law on auto-payments asks ----------
  let subBack = null;
  const subSheet = () => openSheet(`<h2 id="sheet-title">Подписка MommyFlow</h2>
      <p>${subActive() ? 'Подписка активна.' : 'С подпиской можно поставить точку на карте, когда вы создаёте прогулку.'} Адрес и места района остаются бесплатными.</p>
      <p class="hint">Демо: оплаты нет, подписка включается и отключается сразу. Цена и способ оплаты появятся позже.</p>
      <div class="btns">${subActive() ? '<button class="btn ghost" data-act="sub-off">Отключить подписку</button>' : '<button class="btn" data-act="sub-on">Оформить подписку</button>'}<button class="btn ghost" data-act="sub-close">Закрыть</button></div>`);
  const subReturn = () => { const back = subBack; subBack = null; if (back === 'pick' && pick) { pickSheet(); return; } closeSheet(true); rerender('[data-act="sub-open"]'); };
  const statusSheet = () => openSheet(`<h2 id="sheet-title">Как вас видят</h2><p>Точный адрес не видит никто. Статус можно поменять в любой момент.</p>
      <div class="group vis-list" role="group" aria-labelledby="sheet-title">${visRows(['now', 'plan', 'hidden'])}</div>
      <div class="btns">${S.walking ? '<button class="btn ghost" data-act="stop-walk">Закончить прогулку</button>' : ''}<button class="btn ghost" data-act="close-sheet">Закрыть</button></div>`);
  const fChips = (k, label, items) => `<div class="field"><span class="lbl" id="f-${k}-lbl">${label}</span><div class="chips" role="group" aria-labelledby="f-${k}-lbl">${items.map(([v, l]) => {
    const on = S.filters[k].includes(v); return `<button class="chip ${on ? 'on' : ''}" data-act="f-toggle" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(l)}</button>`; }).join('')}</div></div>`;
  // The place filter is set on the scheme («Показать списком» on a place); here it is only shown and cleared.
  const fZone = () => { const z = S.filters.zones; return `<span class="lbl" id="f-zones-lbl">Место прогулки</span>${z.length
    ? `<div class="pick-line"><span class="grow">${esc(z.map(id => zoneById(id).name).join(', '))}</span><button class="btn sm ghost" data-act="f-zone-clear">Сбросить место</button></div>`
    : '<p class="hint">Место выбирается на схеме района: откройте место и нажмите «Показать списком».</p>'}`; };
  const showLabel = () => { const n = momsFiltered().length; return n ? `Показать ${n} ${plural(n, ['маму', 'мамы', 'мам'])}` : 'Закрыть фильтры'; };
  const filterSheet = () => openSheet(`<h2 id="sheet-title">Фильтры</h2><p>Без фильтров видно всех мам вашего района.</p>
      ${S.district ? `<div class="field"><span class="lbl" id="f-area-lbl">Район</span><div class="chips" role="group" aria-labelledby="f-area-lbl">${[[false, `Только «${S.area}»`], [true, 'И соседние районы']].map(([v, l]) => `<button class="chip ${S.filters.wide === v ? 'on' : ''}" data-act="f-wide" data-v="${v ? 1 : 0}" aria-pressed="${S.filters.wide === v}">${esc(l)}</button>`).join('')}</div></div>` : ''}
      ${fChips('ages', 'Возраст ребёнка', D.ages.map(a => [a, S.kids.includes(a) ? `${a}, как у вас` : a]))}
      ${fChips('interests', 'Интересы', D.interests.map(a => [a, a]))}
      <div class="field" id="f-zone">${fZone()}</div>
      ${fChips('times', 'Время прогулки', D.times.map(t => [t, t]))}
      <div class="btns"><button class="btn" data-act="close-sheet" id="f-show">${showLabel()}</button><button class="btn ghost" data-act="f-reset">Сбросить фильтры</button></div>`);
  const INTRO = [
    ['Главная', 'Здесь ваш статус, ближайшая прогулка и новые сообщения. Большая кнопка «Найти маму для прогулки» ведёт к поиску.'],
    ['Поблизости', 'Мамы вашего района: сначала те, кто гуляет сейчас, и с детьми вашего возраста. Фильтры — район, возраст, интересы, место и время прогулки.'],
    ['Статус и безопасность', 'Выберите, как вас видят: «Гуляю сейчас», «Планирую прогулку» или «Скрыта». Адрес не видит никто, а чат открывается, когда мама примет запрос.']
  ];
  let introStep = 0, introFrom = '';
  const introEnd = () => {
    S.introSeen = true; save();
    if (introFrom) { introFrom = ''; closeSheet(); return; } // focus goes back to «Как пользоваться приложением»
    closeSheet(true); document.querySelector('.find')?.focus();
  };
  const introSheet = () => openSheet(`<p class="small muted" style="margin:0 0 4px">Подсказка ${introStep + 1} из ${INTRO.length}</p><h2 id="sheet-title">${INTRO[introStep][0]}</h2><p>${INTRO[introStep][1]}</p>
      <div class="btns"><button class="btn" data-act="intro-next">${introStep < INTRO.length - 1 ? 'Показать следующую' : 'Начать пользоваться'}</button>${introStep < INTRO.length - 1 ? '<button class="btn ghost" data-act="intro-skip">Пропустить подсказки</button>' : ''}</div>`, null, 'center');
  const reqSheet = m => openSheet(`<h2 id="sheet-title">Познакомиться с ${esc(m.ins)}</h2><p>${esc(m.name)} увидит ваш профиль и сообщение. Чат откроется, когда она примет запрос.</p>
      <div class="field"><label for="req-text">Сообщение <span class="opt">(необязательно)</span></label><textarea id="req-text" class="input" rows="3">${esc(`Привет! Давайте погуляем вместе? Я обычно гуляю ${(S.times.join(', ') || 'днём').toLowerCase()}.`)}</textarea></div>
      <div class="btns"><button class="btn" data-act="req-send" data-id="${m.id}">Отправить запрос</button>${cancelBtn}</div>`, '#req-text');
  // The other side answers in the prototype after a pause: accept, open the chat, and if it was a «можно присоединиться», count her as joined.
  const acceptOut = id => {
    const r = S.requestsOut[id], m = momById(id);
    if (!r || S.blocked.includes(id)) return;
    delete S.requestsOut[id];
    if (!S.contacts.includes(id)) S.contacts.push(id);
    addMsg(id, 'me', r.text || 'Привет! Давайте познакомимся.');
    addMsg(id, id, replies[id]); S.unread[id] = (S.unread[id] || 0) + 1;
    if (r.join && !S.joined.includes(id)) { S.joined.push(id); later(9000, () => { if (!S.meetAsk) { S.meetAsk = id; save(); if (['home', 'moms'].includes(current) && !sheetRoot.innerHTML) render(); } }); }
    save();
    if ((current === 'mom-' + id || current === 'chats' || current === 'home') && !sheetRoot.innerHTML) render();
    toast(`${m.name} приняла запрос. Теперь можно писать.`, { to: 'chat-' + id, label: 'Открыть чат' });
  };
  const rerender = focusSel => { const y = scrollY(); render(); scrollToY(y); if (focusSel) document.querySelector(focusSel)?.focus({ preventScroll: true }); };
  // A chat redrawn while she types keeps the cursor in the field (the text itself is kept as a draft).
  const rerenderChat = () => {
    const typing = document.activeElement && document.activeElement.id === 'msg';
    render();
    const f = document.getElementById('msg');
    if (typing && f) { f.focus({ preventScroll: true }); f.setSelectionRange(f.value.length, f.value.length); }
  };
  // The whole chat from the server, then «read».
  const loadChat = async key => {
    const id = chatIds[key];
    if (!API.on || !id) return;
    try {
      const r = await api('GET', `chats/${id}/messages`);
      S.chats[key] = r.messages.map(msgFrom); fullChats[key] = r.messages.length ? r.messages[r.messages.length - 1].id : '';
      S.unread[key] = 0; save();
      api('POST', `chats/${id}/read`).catch(() => {});
      if (current === 'chat-' + key && !sheetRoot.innerHTML) rerenderChat();
    } catch (e) {
      if (e.status !== 404) return;
      await syncNearby();
      if (current === 'chat-' + key) { go('chats'); toast('Этот чат больше недоступен.'); }
    }
  };
  // Requests and messages: the server's refusals in words for her.
  const REQ_ERR = {
    contact: 'Вы уже знакомы — напишите ей в чат.',
    request_exists: 'Запрос уже отправлен. Чат откроется, когда она его примет.',
    text_long: 'Сократите сообщение до 300 символов.',
    not_found: 'Эта мама сейчас недоступна.',
    too_often: 'Сегодня отправлено 20 запросов — это максимум. Завтра можно будет отправить ещё.'
  };
  const MSG_ERR = {
    text_long: 'Сократите сообщение до 1000 символов.',
    too_often: 'Вы отправили много сообщений за час. Напишите чуть позже.',
    not_found: 'Этот чат больше недоступен.'
  };
  // A request to her: a chat may open at once, if she had asked you before.
  const askMom = async (m, text, join) => {
    let r;
    try { r = await api('POST', 'requests', { to: m.id, text, join }); } catch (e) { toast(REQ_ERR[e.code] || apiErr(e)); return null; }
    await syncNearby();
    return r;
  };

  // A new walk on the server: it checks the time, the place and the words; the list comes back from it.
  const WALK_ERR = {
    bad_at: ['nw-time', 'Это время уже прошло. Выберите время позже или другой день.'],
    title_long: ['nw-title', `Сократите название до ${R.TITLE_LEN} символов.`],
    title_unsafe: ['nw-title', 'Уберите из названия адрес, номер дома, ссылку или телефон — так мы бережём безопасность мам.'],
    detail_unsafe: [null, 'Уберите из уточнения места адрес, номер дома, ссылку или телефон.'],
    bad_addr: [null, 'Такого дома нет в списке района. Выберите адрес из подсказок.'],
    bad_zone: [null, 'Этого места больше нет на схеме. Выберите другое.'],
    sub_required: [null, 'Точка на карте — по подписке. Выберите место района или адрес.'],
    walks_max: [null, 'Впереди уже 10 ваших прогулок — это максимум. Когда пройдёт ближайшая, можно будет создать новую.']
  };
  const createWalk = async w => {
    const body = { at: walkAt(w.day, w.time), title: w.title, age: w.age, indoor: w.indoor, detail: w.detail };
    if (w.zone) body.zone = w.zone; else if (w.addr) body.addr = { s: w.addr.s, n: w.addr.n }; else body.pin = w.pin;
    try { await api('POST', 'walks', body); }
    catch (e) {
      const [field, text] = WALK_ERR[e.code] || [null, apiErr(e)];
      if (field) document.getElementById(field)?.focus();
      toast(text); return;
    }
    S.walkTab = 'mine'; rememberPlace(w); S.walkDraft = null;
    await syncNearby(); save();
    go('walks');
    toast('Прогулка создана. Её видят мамы вашего города.');
  };


  // ---------- «Дневник малыша» ----------
  // Pattern 10 — Activity feed (B): the buttons to log above, the day's entries below, newest first.
  // Only on this phone (js/diary.js, key 'mf-diary'); nothing is sent to the server. No child's name anywhere: «Сын, 6 мес».
  const Z = window.MR_DIARY;
  let DZ = Z.load(), dzDay = 0;
  const dzSave = () => Z.save(DZ);
  const dzKid = () => Math.min(DZ.kid || 0, Math.max(0, S.children.length - 1));
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const kidLabel = c => cap(kidAgeText(c));
  const kidAge = c => { const n = ageMonths(c), y = Math.floor(n / 12), m = n % 12; return y ? `${y} ${plural(y, ['год', 'года', 'лет'])}${m ? ` ${m} мес` : ''}` : n ? `${n} мес` : 'первый месяц'; };
  // He, she, or not said: «Уснул», «Уснула», «Малыш уснул».
  const gv = (c, boy, girl, none) => c && c.sex === 'girl' ? girl : c && c.sex === 'boy' ? boy : none;
  const SIDE = { L: 'левая', R: 'правая' }, SIDE_ACC = { L: 'левую', R: 'правую' };
  const DIAPER = { wet: 'мокрый', dirty: 'грязный', both: 'мокрый и грязный' };
  const tm = ms => hhmm(new Date(ms));
  const dayStart = off => { const d = new Date(Date.now()); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - off); return d.getTime(); };
  const atTime = (base, hm) => { const [h, m] = hm.split(':').map(Number), d = new Date(base); d.setHours(h, m, 0, 0); return d.getTime(); };
  const dzTitle = e => ({ sleep: e.walk ? 'Сон на прогулке' : 'Сон', breast: 'Грудь', bottle: 'Бутылочка', diaper: 'Подгузник' })[e.kind];
  const dzWhen = e => e.kind === 'sleep' ? (e.end == null ? `с ${tm(e.start)}` : `${tm(e.start)}–${tm(e.end)}`) : tm(e.start);
  const dzMeta = (e, t) => {
    if (e.kind === 'sleep') return e.end == null ? `спит ${Z.fmtDur(t - e.start)}` : Z.fmtDur(e.end - e.start);
    if (e.kind === 'breast') {
      const ms = Z.sideMs(e, t), on = Z.running(e) ? Z.lastSide(e).side : null;
      const parts = ['L', 'R'].filter(k => ms[k] >= Z.MIN / 2 || k === on).map(k => `${SIDE[k]} ${Z.fmtDur(ms[k])}`);
      return (parts.join(', ') || 'меньше минуты') + (on ? ', идёт' : '');
    }
    if (e.kind === 'bottle') return `${e.ml} мл, ${e.milk === 'formula' ? 'смесь' : 'грудное молоко'}`;
    return DIAPER[e.diaper] || '';
  };
  const dzRow = (e, t) => `<button class="row link dz-row" data-act="dz-edit" data-id="${esc(e.id)}" data-kind="${e.kind}" aria-haspopup="dialog"><span class="dz-time">${dzWhen(e)}</span><span class="grow"><h3>${dzTitle(e)}</h3><p>${esc(dzMeta(e, t))}</p></span>${chev}</button>`;
  const dzTotals = x => [
    x.sleep ? `Сон ${Z.fmtDur(x.sleep)}` : 'Сна нет',
    `${x.feeds} ${plural(x.feeds, ['кормление', 'кормления', 'кормлений'])}${x.feeds ? ` (${[x.breast ? `грудь ${Z.fmtDur(x.breast)}` : '', x.ml ? `${x.ml} мл` : ''].filter(Boolean).join(', ')})` : ''}`,
    `${x.diapers} ${plural(x.diapers, ['подгузник', 'подгузника', 'подгузников'])}`
  ].join(' · ');
  const walkersNear = () => D.walkingNow.filter(w => !S.blocked.includes(w.mom) && momById(w.mom)).length;
  // Now: asleep, feeding, or awake with the usual window for the age and, in the day, a nudge to go out.
  const dzNow = (c, t, x) => {
    if (x.sleep) return `<h2>Спит ${Z.fmtDur(t - x.sleep.start)}</h2><p>${gv(c, 'Уснул', 'Уснула', 'Уснул')} в ${tm(x.sleep.start)}${x.sleep.walk ? ', на прогулке' : ''}.</p>
      <div class="btns"><button class="btn" data-act="dz-wake">${gv(c, 'Проснулся', 'Проснулась', 'Малыш проснулся')}</button></div>`;
    if (x.breast) {
      const s = Z.lastSide(x.breast), other = s.side === 'L' ? 'R' : 'L';
      return `<h2>Кормит: ${SIDE[s.side]} грудь</h2><p>${Z.fmtDur(t - s.start)} · всего ${Z.fmtDur(Z.durationOf(x.breast, t))}</p>
        <div class="btns"><button class="btn ghost" data-act="dz-switch">Сменить на ${SIDE_ACC[other]}</button><button class="btn" data-act="dz-stop">Закончить кормление</button></div>`;
    }
    const range = c ? Z.wakeRange(ageMonths(c)) : null, awake = x.wokeAt == null ? null : t - x.wokeAt, hr = new Date(t).getHours();
    let walk = '';
    if (range && awake != null && awake < (range[1] - 30) * Z.MIN && hr >= 8 && hr < 19 && status() !== 'now') {
      const left = range[0] * Z.MIN - awake, n = walkersNear();
      walk = `<p class="dz-walk">Хорошее время для прогулки: ${left >= 20 * Z.MIN ? `до следующего сна обычно ещё ${Z.fmtDur(left)}` : 'малыш может уснуть в коляске'}. <a href="#moms">${n ? `Сейчас гуляют ${n} ${plural(n, ['мама', 'мамы', 'мам'])} рядом` : 'Кто гуляет рядом'}</a></p>`;
    }
    return `<h2>${awake != null ? `Не спит ${Z.fmtDur(awake)}` : 'Сейчас'}</h2>
      <p>${range ? `В ${kidAge(c)} обычно ${Z.fmtRange(range)} — это ориентир, у каждого малыша свой ритм.` : 'Укажите возраст малыша в профиле — подскажем, сколько он обычно бодрствует.'}${awake == null && range ? ' Отметьте сон — посчитаем, сколько малыш не спит.' : ''}</p>${walk}`;
  };
  // One line for Главная.
  const dzLine = () => {
    const t = Date.now(), x = Z.nowOf(DZ.entries, dzKid(), t);
    if (x.sleep) return `Спит ${Z.fmtDur(t - x.sleep.start)}`;
    if (x.breast) return `Кормление идёт: ${SIDE[Z.lastSide(x.breast).side]} грудь`;
    const parts = [x.wokeAt != null ? `не спит ${Z.fmtDur(t - x.wokeAt)}` : '', x.lastFeed ? `кормление ${Z.fmtDur(t - Z.endOf(x.lastFeed, t))} назад` : '', x.lastDiaper ? `подгузник ${Z.fmtDur(t - x.lastDiaper.start)} назад` : ''].filter(Boolean);
    return parts.length ? cap(parts.join(' · ')) : 'Сон, кормление и подгузники — записи только на этом телефоне';
  };
  V.diary = () => {
    const t = Date.now(), k = dzKid(), c = S.children[k], from = dayStart(dzDay), to = from + Z.DAY;
    const x = Z.nowOf(DZ.entries, k, t), list = Z.dayEntries(DZ.entries, k, from, to, t);
    const sleepBtn = gv(c, 'Уснул', 'Уснула', 'Малыш уснул');
    return `<div class="scr diary">
      <div class="top"><a class="back" href="#home">${I.back}Главная</a></div>
      <div class="head"><div><h1>Дневник малыша</h1><p>Сон, кормление и подгузники. Записи хранятся только на этом телефоне.</p></div></div>
      ${S.children.length > 1 ? `<div class="chips dz-kids" role="group" aria-label="Чей дневник">${S.children.map((ch, i) => `<button class="chip ${i === k ? 'on' : ''}" data-act="dz-kid" data-v="${i}" aria-pressed="${i === k}">${esc(kidLabel(ch))}</button>`).join('')}</div>` : ''}
      ${S.children.length ? '' : `<div class="note">${I.info}<div class="grow">Укажите возраст малыша — по нему подскажем, сколько он обычно бодрствует. <a href="#child">Указать возраст</a></div></div>`}
      <section class="dz-now" id="dz-now" aria-label="Сейчас">${dzNow(c, t, x)}</section>
      <div class="dz-actions">
        ${x.sleep ? '' : `<button class="btn ghost" data-act="dz-sleep">${I.moon}${sleepBtn}</button>`}
        <button class="btn ghost" data-act="dz-feed" aria-haspopup="dialog">Кормление</button>
        <button class="btn ghost" data-act="dz-diaper" aria-haspopup="dialog">Подгузник</button>
      </div>
      <div class="seg" role="group" aria-label="За какой день">${[[0, 'Сегодня'], [1, 'Вчера']].map(([v, l]) => `<button aria-pressed="${dzDay === v}" data-act="dz-day" data-v="${v}">${l}</button>`).join('')}</div>
      <p class="dz-totals" id="dz-totals">${dzTotals(Z.dayTotals(DZ.entries, k, from, to, t))}</p>
      <div class="group" id="dz-feed">${list.length ? list.map(e => dzRow(e, t)).join('')
        : `<div class="empty"><h3>Записей за этот день пока нет</h3><p>Нажмите «${sleepBtn}», «Кормление» или «Подгузник», когда это случится.</p></div>`}</div>
      <p class="hint">Подсказки о сне — ориентир, а не медицинская норма. Если что-то тревожит в сне или кормлении, спросите педиатра.</p>
    </div>`;
  };
  const dzStopBreast = (k, t) => DZ.entries.forEach(e => { if (e.kid === k && e.kind === 'breast' && Z.running(e)) Z.lastSide(e).end = t; });
  const dzEntry = id => DZ.entries.find(e => e.id === id);
  const field = (id, label, input, err) => `<div class="field"><label for="${id}">${label}</label>${input}<p class="err" id="${id}-err" hidden>${err || ''}</p></div>`;
  const timeInput = (id, ms) => `<input id="${id}" class="input" type="time" value="${ms == null ? '' : tm(ms)}" data-req="${id}-err" aria-describedby="${id}-err">`;
  // Minutes of a side may stay empty (that is 0): such a field is checked on save only.
  const numInput = (id, v, max, optional) => `<input id="${id}" class="input" type="number" inputmode="numeric" min="0" max="${max}" value="${v == null ? '' : v}" data-req="${id}-err"${optional ? ' data-optional="1"' : ''} aria-describedby="${id}-err">`;
  const pickRows = (name, items, on, label) => `<span class="lbl" id="${name}-lbl">${label}</span><div class="group" role="radiogroup" aria-labelledby="${name}-lbl">${items.map(([v, l]) => `<label class="row vis pick"><input type="radio" name="${name}" value="${v}"${v === on ? ' checked' : ''}><span class="mark" aria-hidden="true"></span><span class="grow"><h3>${l}</h3></span></label>`).join('')}</div>`;
  const MILK = [['breast', 'Грудное молоко'], ['formula', 'Смесь']], DIAPERS = [['wet', 'Мокрый'], ['dirty', 'Грязный'], ['both', 'Мокрый и грязный']];
  const dzMlOf = input => { const v = Number(input.value); return Number.isInteger(v) && v >= 1 && v <= 500 ? v : (fieldErr(input, 'Укажите объём от 1 до 500 мл.'), null); };
  const dzMinOf = input => { const v = input.value === '' ? 0 : Number(input.value); return Number.isInteger(v) && v >= 0 && v <= 180 ? v : (fieldErr(input, 'От 0 до 180 минут.'), null); };
  const dzFeedSheet = () => {
    const x = Z.nowOf(DZ.entries, dzKid(), Date.now()), b = x.lastBreast;
    const last = b ? `<p>В прошлый раз — ${SIDE[Z.lastSide(b).side]}, ${Z.fmtDur(Date.now() - Z.endOf(b, Date.now()))} назад.</p>` : '';
    return `<h2 id="sheet-title">Кормление</h2>${last}
      <div class="dz-pick"><button class="btn ghost" data-act="dz-breast" data-side="L">Левая грудь</button><button class="btn ghost" data-act="dz-breast" data-side="R">Правая грудь</button><button class="btn ghost" data-act="dz-bottle" aria-haspopup="dialog">Бутылочка</button></div>
      <p class="hint">Грудь — с таймером: сторону можно сменить во время кормления.</p>
      <div class="btns"><button class="btn ghost" data-act="close-sheet">Отмена</button></div>`;
  };
  const dzBottleSheet = () => {
    const last = DZ.entries.filter(e => e.kid === dzKid() && e.kind === 'bottle').sort((a, b) => b.start - a.start)[0];
    return `<h2 id="sheet-title">Бутылочка</h2>
      ${field('dz-ml', 'Сколько, мл', numInput('dz-ml', last ? last.ml : '', 500), 'Укажите объём от 1 до 500 мл.')}
      ${pickRows('dz-milk', MILK, last ? last.milk : 'breast', 'Что в бутылочке')}
      <div class="btns"><button class="btn ghost" data-act="close-sheet">Отмена</button><button class="btn" data-act="dz-bottle-save">Записать</button></div>`;
  };
  const dzDiaperSheet = () => `<h2 id="sheet-title">Подгузник</h2><p>Запишем на ${tm(Date.now())}.</p>
    <div class="dz-pick">${DIAPERS.map(([v, l]) => `<button class="btn ghost" data-act="dz-diaper-log" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="btns"><button class="btn ghost" data-act="close-sheet">Отмена</button></div>`;
  const dzEditSheet = e => {
    const run = Z.running(e), t = Date.now();
    let body = '';
    if (e.kind === 'sleep') body = field('dz-start', gv(S.children[e.kid], 'Уснул', 'Уснула', 'Уснул'), timeInput('dz-start', e.start), 'Укажите время.')
      + (run ? '<p class="hint">Сон идёт — конец отметится кнопкой «Проснулся».</p>' : field('dz-end', gv(S.children[e.kid], 'Проснулся', 'Проснулась', 'Проснулся'), timeInput('dz-end', e.end), 'Укажите время.'))
      + `<label class="row vis pick check"><input type="checkbox" id="dz-walk"${e.walk ? ' checked' : ''}><span class="mark" aria-hidden="true"></span><span class="grow"><h3>Сон на прогулке</h3></span></label>`;
    else if (e.kind === 'breast') {
      const ms = Z.sideMs(e, t);
      body = field('dz-start', 'Начало', timeInput('dz-start', e.start), 'Укажите время.')
        + (run ? '<p class="hint">Кормление идёт — минуты посчитает таймер.</p>' : field('dz-left', 'Левая грудь, минут', numInput('dz-left', Math.round(ms.L / Z.MIN), 180, true)) + field('dz-right', 'Правая грудь, минут', numInput('dz-right', Math.round(ms.R / Z.MIN), 180, true)));
    } else if (e.kind === 'bottle') body = field('dz-start', 'Время', timeInput('dz-start', e.start), 'Укажите время.') + field('dz-ml', 'Сколько, мл', numInput('dz-ml', e.ml, 500), 'Укажите объём от 1 до 500 мл.')
      + pickRows('dz-milk', MILK, e.milk, 'Что в бутылочке');
    else body = field('dz-start', 'Время', timeInput('dz-start', e.start), 'Укажите время.') + pickRows('dz-dkind', DIAPERS, e.diaper, 'Какой подгузник');
    return `<h2 id="sheet-title">${dzTitle(e)}, ${dzWhen(e)}</h2>${body}
      <div class="btns"><button class="btn ghost" data-act="close-sheet">Отмена</button><button class="btn" data-act="dz-save" data-id="${esc(e.id)}">Сохранить</button></div>
      <button class="btn danger-ghost dz-del" data-act="dz-del" data-id="${esc(e.id)}" aria-haspopup="dialog">Удалить запись</button>`;
  };
  // The times she typed: a start later than now was yesterday; an end before the start is the next morning.
  const dzApply = e => {
    const t = Date.now(), sIn = document.getElementById('dz-start');
    if (!sIn.value) return fieldErr(sIn, 'Укажите время.');
    let start = atTime(e.start, sIn.value);
    if (start > t) start -= Z.DAY;
    if (e.kind === 'sleep') {
      const eIn = document.getElementById('dz-end');
      let end = e.end;
      if (eIn) {
        if (!eIn.value) return fieldErr(eIn, 'Укажите время.');
        end = atTime(start, eIn.value);
        if (end <= start) end += Z.DAY;
        if (end > t) return fieldErr(eIn, 'Это позже, чем сейчас — проверьте время.');
      }
      e.start = start; e.end = end; e.walk = document.getElementById('dz-walk').checked;
      return true;
    }
    if (e.kind === 'breast') {
      if (Z.running(e)) { const d = start - e.start; e.start = start; e.sides.forEach(s => { s.start += d; if (s.end != null) s.end += d; }); return true; }
      const lIn = document.getElementById('dz-left'), rIn = document.getElementById('dz-right');
      const L = dzMinOf(lIn); if (L == null) return false;
      const Rm = dzMinOf(rIn); if (Rm == null) return false;
      if (!L && !Rm) return fieldErr(lIn, 'Укажите минуты хотя бы для одной стороны.');
      const order = e.sides[0].side === 'R' ? [['R', Rm], ['L', L]] : [['L', L], ['R', Rm]];
      let at = start; e.start = start; e.sides = [];
      for (const [side, m] of order) if (m) { e.sides.push({ side, start: at, end: at + m * Z.MIN }); at += m * Z.MIN; }
      return true;
    }
    if (e.kind === 'bottle') {
      const ml = dzMlOf(document.getElementById('dz-ml')); if (ml == null) return false;
      e.start = start; e.ml = ml; e.milk = (document.querySelector('input[name="dz-milk"]:checked') || {}).value || 'breast';
      return true;
    }
    e.start = start; e.diaper = (document.querySelector('input[name="dz-dkind"]:checked') || {}).value || e.diaper;
    return true;
  };
  // A redraw by the clock keeps the focus where it was.
  const rerenderKeep = () => {
    const a = document.activeElement, d = a && a.dataset;
    const sel = d && d.act ? `[data-act="${d.act}"]${d.v != null ? `[data-v="${d.v}"]` : ''}${d.id ? `[data-id="${d.id}"]` : ''}` : a && a.getAttribute && a.getAttribute('href') ? `[href="${a.getAttribute('href')}"]` : null;
    rerender(sel);
  };

  // ---------- actions ----------
  // Sign-in with the server: the code is sent and checked there.
  const sendCode = async (input, phone, path, body, extra) => {
    try { const r = await api('POST', path, body); API.code = r.dev || ''; S.pending = { phone, ...extra }; save(); go('code'); }
    catch (e) { fieldErr(input, apiErr(e)); }
  };
  const checkCode = async (input, code) => {
    const change = !!S.pending.change, had = !!S.phone;
    try {
      const r = change ? await api('POST', 'me/phone/confirm', { code }) : await api('POST', 'auth/check', { phone: S.pending.phone, code });
      applyMe(r.me); S.pending = {}; API.code = ''; save();
      await loadGeo(); await afterSignIn();
      if (change) { toast(had ? 'Номер изменён. Входите по новому номеру.' : 'Номер добавлен. Теперь можно входить и по SMS.'); go('profile'); return; }
      go(S.onboarded ? 'home' : nextStep() || 'about');
    } catch (e) { fieldErr(input, apiErr(e)); }
  };

  const A = {
    'go': el => go(el.dataset.to),
    'toast-go': el => { toastRoot.innerHTML = ''; go(el.dataset.to); },
    'close-sheet': () => closeSheet(),
    'screens': () => openSheet(`<h2 id="sheet-title">Экраны прототипа</h2><p>Мамы, прогулки и сообщения вымышлены. Прототип ничего не отправляет и хранит данные только в этом браузере.</p>
      <h2 class="sec" style="margin-top:16px">Первый вход</h2>
      <div class="group">${SCREENS.slice(0, 10).map(([h, l]) => `<a class="row link" href="#${h}"><span class="grow"><h3>${l}</h3></span>${chev}</a>`).join('')}</div>
      <h2 class="sec">Приложение</h2>
      <div class="group">${SCREENS.slice(10).map(([h, l]) => `<a class="row link" href="#${h}"><span class="grow"><h3>${l}</h3></span>${chev}</a>`).join('')}</div>
      <div class="btns"><button class="btn danger-ghost" data-act="reset">Сбросить данные прототипа</button><button class="btn ghost" data-act="close-sheet">Закрыть список</button></div>`),
    'jump': el => (el.closest('details')?.removeAttribute('open'), document.getElementById(el.dataset.to))?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }),
    'reset': () => openSheet(`<h2 id="sheet-title">Сбросить данные прототипа?</h2><p>Удалятся ваш профиль, прогулки, отметки чек-листа и переписка в этом браузере. Вернуть их не получится.</p>
      <div class="btns">${cancelBtn}<button class="btn danger" data-act="reset-confirm">Сбросить данные</button></div>`, '#sheet-cancel', 'dialog'),
    'logout': async () => {
      if (API.on) { try { await api('POST', 'auth/logout', {}); } catch (e) { /* signed out here anyway */ } signedOutLocal(); go('welcome'); toast('Вы вышли из аккаунта'); return; }
      Object.assign(S, { signedIn: false, pending: {} }); save(); go('welcome'); toast('Вы вышли из аккаунта');
    },
    'delete-account': () => openSheet(`<h2 id="sheet-title">Удалить аккаунт и все данные?</h2><p>Удалятся профиль, номер телефона, отметка о подтверждении, данные о ребёнке, прогулки и переписка. Мамы из ваших чатов больше не увидят ваш профиль.</p>
      <p>Копии на сервере удалим не позже чем через 30 дней, как требует закон. Отменить удаление нельзя.</p>
      <div class="btns">${cancelBtn}<button class="btn danger" data-act="delete-confirm">Удалить аккаунт</button></div>`, '#sheet-cancel', 'dialog'),
    'delete-confirm': async () => {
      if (API.on) { try { await api('DELETE', 'me'); } catch (e) { if (e.status !== 401) { toast(apiErr(e)); return; } } }
      timers.forEach(clearTimeout); timers.length = 0;
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      Z.clear(); DZ = Z.fresh();
      S = fresh(); draft = {}; closeSheet(true); toastRoot.innerHTML = '';
      go('welcome'); toast('Аккаунт удалён');
    },
    'reset-confirm': () => {
      timers.forEach(clearTimeout); timers.length = 0;
      Z.clear(); DZ = Z.fresh();
      S = fresh(); save(); draft = {}; closeSheet(true); toastRoot.innerHTML = '';
      go('welcome');
      toast('Данные прототипа сброшены');
    },
    'login-send': () => {
      const input = document.getElementById('phone'), d = normPhone(input.value);
      if (!validPhone(d)) return fieldErr(input, PHONE_ERR);
      // Nothing about the account is told before the SMS code proves the number (no hint that a number is taken).
      if (API.on) return sendCode(input, d, 'auth/code', { phone: d }, {});
      S.pending = { phone: d }; save(); go('code');
    },
    'code-check': () => {
      const input = document.getElementById('sms'), v = input.value.replace(/\D/g, '');
      if (v.length !== 4) return fieldErr(input, 'Введите 4 цифры из SMS');
      if (API.on) return checkCode(input, v);
      if (v !== '1234') return fieldErr(input, 'Код не подошёл. Проверьте SMS или запросите новый код');
      if (S.pending.change) {
        const had = !!S.phone; S.phone = S.pending.phone; S.pending = {}; save();
        toast(had ? 'Номер изменён. Входите по новому номеру.' : 'Номер добавлен. Теперь можно входить и по SMS.'); go('profile'); return;
      }
      // One account per browser in the prototype; it opens only the way it was made. In the product the server matches the proven number.
      if (S.onboarded && !S.phone) return fieldErr(input, 'Этот аккаунт создан через Госуслуги. Войдите через Госуслуги.');
      if (S.phone && S.phone !== S.pending.phone) return fieldErr(input, 'В этом браузере уже есть аккаунт с другим номером. Войдите с ним или сбросьте данные прототипа в «Экранах прототипа».');
      S.phone = S.pending.phone; S.pending = {}; S.signedIn = true; save();
      go(S.onboarded ? 'home' : nextStep() || 'about');
    },
    'code-resend': async () => {
      if (API.on) {
        try { const r = await api('POST', S.pending.change ? 'me/phone' : 'auth/code', { phone: S.pending.phone }); API.code = r.dev || ''; toast('Отправили новый код'); rerender('#sms'); startResend(); }
        catch (e) { toast(apiErr(e)); }
        return;
      }
      toast('Отправили новый код. В прототипе это снова 1234'); startResend(); document.getElementById('sms')?.focus();
    },
    'code-edit': () => go(S.pending.change ? 'phone' : 'login'),
    'phone-send': () => {
      const input = document.getElementById('phone'), d = normPhone(input.value);
      if (!validPhone(d)) return fieldErr(input, PHONE_ERR);
      if (d === S.phone) return fieldErr(input, 'Это ваш текущий номер. Введите новый.');
      if (API.on) return sendCode(input, d, 'me/phone', { phone: d }, { change: true });
      S.pending = { phone: d, change: true }; save(); go('code');
    },
    'consent-next': async () => {
      const box = document.getElementById('consent-ok');
      if (!box.checked) { document.getElementById('consent-err').hidden = false; box.setAttribute('aria-invalid', 'true'); box.focus(); return; }
      // With the server: the consent is kept on the server; for Госуслуги it goes along with the sign-in.
      if (API.on && S.signedIn) { try { applyMe((await api('POST', 'me/consent', { version: CONSENT_V })).me); } catch (e) { toast(apiErr(e)); return; } }
      S.consentAt = S.consentAt || today(); save();
      if (S.pending.provider) { providerSheet(S.pending.provider); return; }
      go(nextStep() || 'about');
    },
    'consent-cancel': () => { Object.assign(S, { signedIn: false, pending: {} }); if (!S.onboarded) S.phone = ''; save(); go('welcome'); },
    'doc-back': () => go(docFrom && docFrom !== 'welcome' ? docFrom : S.onboarded ? 'profile' : 'welcome'),
    'pick-city': el => {
      const c = D.cities.find(x => x.name === el.dataset.name); if (!c) return;
      if (!S.city || S.city.id !== c.id) Object.assign(S, { district: null, area: '' });
      S.city = cityRef(c); delete S.cityHint; save();
      go('area');
    },
    'pick-custom': el => {
      const name = el.dataset.name; if (!name) return;
      if (!S.city || S.city.name !== name) Object.assign(S, { district: null, area: '' });
      S.city = { name, region: '', custom: true }; delete S.cityHint; save();
      go('area');
    },
    'clear-search': () => { const q = document.getElementById('city-q'); q.value = ''; document.getElementById('city-list').innerHTML = cityList(''); q.focus(); },
    'geo': () => {
      const out = document.getElementById('geo-msg');
      const wait = setTimeout(() => { out.innerHTML = '<p class="hint">Определяем…</p>'; }, 100);
      const fail = () => { clearTimeout(wait); out.innerHTML = '<p class="hint">Не получилось определить. Выберите город из списка или найдите его в поиске.</p>'; };
      try {
        if (!navigator.geolocation) return fail();
        navigator.geolocation.getCurrentPosition(p => {
          clearTimeout(wait);
          const { city, km } = nearestCity(p.coords.latitude, p.coords.longitude);
          out.innerHTML = `<div class="note">${I.near}<div class="grow">Похоже, вы ${km > 40 ? 'недалеко от города' : 'в городе'} ${esc(city.name)}.<button class="btn sm" data-act="pick-city" data-name="${esc(city.name)}">Выбрать ${esc(city.name)}</button></div></div>`;
        }, fail, { timeout: 8000, maximumAge: 600000 });
      } catch (e) { fail(); }
    },
    'district-clear': () => { const q = document.getElementById('district-q'); q.value = ''; filterDistricts(''); q.focus(); },
    'area-next': async () => {
      const pick = document.querySelector('input[name="district"]:checked');
      if (!pick) {
        document.getElementById('district-err').hidden = false;
        document.getElementById('district-field').setAttribute('aria-invalid', 'true');
        [...document.querySelectorAll('input[name="district"]')].find(r => !r.closest('[hidden]'))?.focus();
        return;
      }
      setDistrict(pick.value); save();
      if (!(await pushProfile())) return;
      if (API.on && S.onboarded) { await loadGeo(); await syncNearby(); }
      if (S.onboarded) { toast('Район сохранён'); go('home'); } else go('child');
    },
    'child-add': () => { draftKids.push({ a: '', sex: '' }); rerender(); document.getElementById(`kid-a-${draftKids.length - 1}`)?.focus(); },
    'child-remove': el => { draftKids.splice(+el.dataset.i, 1); rerender(); document.getElementById('kid-a-0')?.focus(); },
    'kid-sex': el => {
      const k = draftKids[+el.dataset.i]; k.sex = k.sex === el.dataset.v ? '' : el.dataset.v;
      el.closest('.chips').querySelectorAll('.chip').forEach(b => { const on = b.dataset.v === k.sex; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    },
    'child-cancel': () => { draftKids = null; go('profile'); },
    'child-next': async () => {
      const err = document.getElementById('kids-err');
      const fail = (i, text) => { err.textContent = text; err.hidden = false; const el = document.getElementById(`kid-a-${i}`); el.setAttribute('aria-invalid', 'true'); el.focus(); };
      const i = draftKids.findIndex(c => c.a === '' || c.a == null);
      if (i >= 0) return fail(i, draftKids.length > 1 ? `Укажите возраст малыша: ребёнок ${i + 1}` : 'Укажите возраст малыша');
      S.children = draftKids.map(c => Object.assign(bornFor(+c.a), c.sex ? { sex: c.sex } : {})); syncKids(); save();
      if (!(await pushProfile())) return;
      draftKids = null;
      if (S.onboarded) { toast('Сохранено'); go('profile'); } else go('about');
    },
    'interest-new': () => { ownOpen = true; rerender('#own-int'); },
    'interest-close': () => { ownOpen = false; rerender('[data-act="interest-new"]'); },
    'interest-add': () => {
      const input = document.getElementById('own-int'), err = document.getElementById('own-err');
      const say = t => { err.textContent = t; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); };
      const v = input.value.replace(/\s+/g, ' ').trim();
      if (!v) return say('Напишите интерес — например, «вязание» или «бассейн».');
      if (unsafeText(v)) return say('Ссылки, номера телефонов и контакты в интересах нельзя — так мы бережём безопасность мам. Уберите их.');
      const preset = D.interests.find(p => ikey(p) === ikey(v));
      if (preset) {
        if (!S.interests.includes(preset)) S.interests = S.interests.concat(preset);
        ownOpen = false; save(); rerender('[data-act="interest-new"]'); toast(`«${preset}» уже есть в списке — отметили его`); return;
      }
      const again = ownShown().find(o => ikey(o) === ikey(v));
      if (again && S.interests.includes(again)) return say('Такой интерес уже добавлен.');
      if (ownInterests().length >= OWN_MAX) return say('Можно отметить до пяти своих интересов.');
      if (again) { S.interests = S.interests.concat(again); ownOpen = false; save(); rerender('[data-act="interest-new"]'); toast(`«${again}» уже есть — отметили его`); return; }
      const add = v.charAt(0).toUpperCase() + v.slice(1);
      S.interests = S.interests.concat(add); ownPool = ownShown().concat(add); ownOpen = false; save();
      rerender(ownInterests().length < OWN_MAX ? '[data-act="interest-new"]' : '#interests .chip.own:last-child');
    },
    'interest': el => {
      const v = el.dataset.v, own = el.classList.contains('own');
      if (!S.interests.includes(v) && own && ownInterests().length >= OWN_MAX) return toast('Можно отметить до пяти своих интересов. Снимите отметку с другого.');
      if (own) ownPool = ownShown();
      S.interests = S.interests.includes(v) ? S.interests.filter(x => x !== v) : S.interests.concat(v); save();
      // An own interest changes the five-limit line and the add button, so the group is drawn again, focus staying on the chip.
      if (own) { rerender(`#interests .chip.own[data-v="${CSS.escape(v)}"]`); return; }
      el.classList.toggle('on'); el.setAttribute('aria-pressed', S.interests.includes(v));
    },
    'time': el => { const v = el.dataset.v; S.times = S.times.includes(v) ? S.times.filter(x => x !== v) : S.times.concat(v); el.classList.toggle('on'); el.setAttribute('aria-pressed', S.times.includes(v)); save(); },
    'about-cancel': () => { if (aboutSnap) Object.assign(S, aboutSnap); aboutSnap = null; save(); go('profile'); },
    'about-next': async () => {
      const first = !S.onboarded;
      if (!(await pushProfile(first ? { onboarded: true } : {}))) return;
      aboutSnap = null; save();
      if (!first) { toast('Изменения сохранены'); go('profile'); } else { S.onboarded = true; save(); await afterSignIn(); go('home'); }
    },
    'verify-start': el => { verifyMsg = ''; providerSheet(el.dataset.id); },
    'name-info': () => openSheet(`<h2 id="sheet-title">Имя из ${nameSrc(S.verifyBy)}</h2>
      <p>Имя приходит из ${nameSrc(S.verifyBy)} при подтверждении профиля. Так мамы знают, что вы — это вы. Поменять имя вручную нельзя.</p>
      <p>Если имя изменилось, пройдите подтверждение заново: возьмём имя из ответа сервиса.</p>
      <div class="btns"><button class="btn" data-act="reverify">Пройти подтверждение заново</button><button class="btn ghost" data-act="close-sheet">Закрыть</button></div>`, null, 'dialog'),
    'reverify': () => { S.reverify = true; verifyMsg = ''; save(); closeSheet(true); go('verify'); },
    'reverify-cancel': () => { S.reverify = false; save(); go('profile'); },
    'verify-continue': () => go(S.onboarded ? 'home' : nextStep() || 'about'),
    'provider-allow': el => verifyDone(el.dataset.id, 'ok'),
    'provider-demo': el => verifyDone(el.dataset.id, el.dataset.case),
    'provider-cancel': () => {
      closeSheet();
      if (current === 'verify') { verifyMsg = 'Подтверждение отменено. Выберите другой способ.'; rerender(); } else toast('Вход через Госуслуги отменён');
    },
    'refused-exit': () => { refusedWhy = ''; go('welcome'); },
    'login-gos': () => {
      S.pending = { provider: 'gos' }; save();
      if (S.consentAt) providerSheet('gos'); else go('consent');
    },
    // Places: open one, add one (from the scheme, «Где вы» or a new walk), delete yours, report someone else's.
    'zone-open': el => zoneSheet(el.dataset.id),
    'zone-walk': async el => {
      const z = zoneById(el.dataset.id);
      // A yard is a point, not a place of the map: walking there puts your point on it.
      const o = z.kind === 'point' ? { zone: null, pin: { x: z.x, y: z.y }, detail: '' } : { zone: z.id, pin: null, detail: '' };
      if (S.walking) {
        if (API.on) { try { S.walking = walkingFrom((await api('PUT', 'walking', { zone: o.zone, pin: o.pin, detail: '', note: S.walking.note })).mine); } catch (e) { toast(apiErr(e)); return; } }
        else Object.assign(S.walking, o);
        rememberPlace(o); save(); closeSheet(true); rerender(); toast(`Теперь мамы видят: ${placeName(o)}`); return;
      }
      draft = { ...o, min: '60', note: '' }; walkSheet();
    },
    'zone-list': el => { S.filters.zones = [el.dataset.id]; S.momsView = 'list'; save(); closeSheet(true); rerender(); },
    'map-tap': (el, e) => {
      const r = el.getBoundingClientRect(), x = Math.round((e.clientX - r.left) / r.width * 360), y = Math.round((e.clientY - r.top) / r.height * 290);
      if (el.closest('#place-map')) { placeDraft.name = document.getElementById('place-name').value; placeDraft.x = x; placeDraft.y = y; placeSheet(); return; }
      if (el.closest('#pl-map')) {
        // A tap near a place (its mark or its name) picks it; anywhere else puts a point. On a real district the places
        // are not drawn until chosen, so only the chosen one can be tapped.
        const near = listZones().filter(z => !G || z.id === pick.zone).map(z => { const [lx, ly] = labelPos(z); return [z, Math.min(Math.hypot(z.x - x, z.y - y), Math.hypot(lx - x, ly - y))]; })
          .filter(([, d]) => d < 28).sort((a, b) => a[1] - b[1])[0];
        if (!near && !canPoint()) { const pay = document.getElementById('pl-paywall'); pay.hidden = false; pay.scrollIntoView({ block: 'nearest' }); return; }
        clearAddr(); Object.assign(pick, near ? { zone: near[0].id, pin: null } : { zone: null, pin: { x, y } }); pickRefresh(); return;
      }
      if (ownPlaces().length >= PLACES_MAX) { toast('Вы добавили три своих места — это максимум. Удалите одно в его карточке на схеме.'); return; }
      placeDraft = { back: 'map', x, y, name: '' }; placeSheet();
    },
    'place-new': el => { placeDraft = { back: el.dataset.back, x: null, y: null, name: '' }; placeSheet(); },
    // «Место встречи»: open the picker from «Гуляю сейчас» or the new walk form, pick, name a point, check, return.
    'pick-place': el => {
      const f = el.dataset.for;
      if (f === 'walk') { const note = document.getElementById('walk-note'); if (note) draft.note = note.value; }
      const o = f === 'walk' ? draft : S.walkDraft;
      const addr = f === 'new' && o.addr ? o.addr : null;
      pick = { for: f, zone: o.zone || null, pin: f === 'new' && !subActive() ? null : o.pin || null, addr, street: addr ? addr.s : '', house: addr ? addr.n : '', detail: o.detail || '', q: '' }; pickSheet();
    },
    'pl-pick': el => { clearAddr(); Object.assign(pick, { zone: el.dataset.id, pin: null }); pickRefresh(); },
    'pl-recent': el => {
      const r = recentPlaces(pick.for)[+el.dataset.i]; if (!r) return;
      clearAddr(); Object.assign(pick, { zone: r.zone, pin: r.pin, detail: r.detail }); document.getElementById('pl-detail').value = r.detail || '';
      if (r.addr) { pick.street = r.addr.s; const st = document.getElementById('pl-street'); if (st) st.value = r.addr.s; setAddr(r.addr); return; }
      pickRefresh();
    },
    'pl-street-pick': el => {
      const it = streetItems[+el.dataset.i]; if (!it) return;
      pick.street = it.s; pick.addr = null; pick.house = '';
      const st = document.getElementById('pl-street'), house = document.getElementById('pl-house');
      st.value = it.s; dropdown('pl-street-list', '');
      house.disabled = false; house.placeholder = 'Номер дома'; house.value = '';
      if (it.h) { setAddr(it.h); return; }
      house.focus(); showHouses(''); pickRefresh();
    },
    'pl-house-pick': el => { const h = GEO.addrExact(G, pick.street, el.dataset.n); if (h) setAddr(h); },
    'sub-open': el => { subBack = el.dataset.back || null; if (subBack === 'pick' && pick) pickKeep(); subSheet(); },
    'sub-on': async () => {
      if (API.on) { try { applyMe((await api('POST', 'dev/sub', { on: true })).me); } catch (e) { toast(apiErr(e)); return; } }
      else S.sub = { active: true, since: Date.now() };
      save(); toast('Подписка оформлена. Это демо: без оплаты.'); subReturn();
    },
    'sub-off': async () => {
      if (API.on) { try { applyMe((await api('POST', 'dev/sub', { on: false })).me); } catch (e) { toast(apiErr(e)); return; } }
      else S.sub = { active: false };
      save(); toast('Подписка отключена.'); subReturn();
    },
    'sub-close': () => subReturn(),
    'pl-name': () => { pickKeep(); placeDraft = { back: 'pick', x: pick.pin.x, y: pick.pin.y, name: '' }; placeSheet(); },
    'pl-cancel': () => pickBack(),
    'pl-done': () => {
      const detail = document.getElementById('pl-detail').value.trim().replace(/\s+/g, ' ');
      // A street was chosen: the house must be one from the list (typed in full counts).
      if (isNew() && pick.street && !pick.addr) {
        const house = document.getElementById('pl-house'), h = GEO.addrExact(G, pick.street, house.value);
        if (h) setAddr(h);
        else { addrErr('Выберите дом из списка — так мамы точно найдут место.'); house.focus(); return; }
      }
      if (!pick.zone && !pick.pin && !pick.addr) { detailErr(isNew() ? 'Укажите адрес или выберите место района.' : 'Выберите место в списке или поставьте точку на схеме.', true); return; }
      if (detailBad(detail)) { detailErr(DETAIL_ERR, true); return; }
      const o = { zone: pick.zone || null, pin: pick.pin || null, addr: pick.addr || null, detail }, f = pick.for; pick = null;
      if (f === 'walk') { Object.assign(draft, o); walkSheet('[data-act="pick-place"]'); return; }
      Object.assign(S.walkDraft, o, { dirty: true }); save(); closeSheet(true); rerender('[data-act="pick-place"][data-for="new"]');
    },
    'walk-pin': el => {
      const w = allWalks().find(x => x.id === el.dataset.id); if (!w || !(w.pin || w.addr)) return;
      openSheet(`<h2 id="sheet-title">Место встречи</h2><p><b>${esc(placeLabel(w))}</b>. ${w.addr ? 'Номер дома' : 'Точку'} видят только мамы, которые записались на прогулку. Не пересылайте ${w.addr ? 'его' : 'её'} другим.</p>
        <div class="map pick" id="walk-pin">${mapSvg({ pick: true, pin: w.addr ? null : w.pin, pinId: 'walk-pin-dot', addr: w.addr, addrId: 'walk-addr-dot', tap: false })}</div>
        <div class="btns"><button class="btn ghost" data-act="close-sheet">Закрыть</button></div>`);
    },
    'place-cancel': () => placeBack(null),
    'place-add': async () => {
      const input = document.getElementById('place-name'), name = input.value.trim().replace(/\s+/g, ' ');
      placeDraft.name = name;
      const err = m => { const e = document.getElementById('place-err'); e.textContent = m; e.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); };
      if (!name) return err('Напишите название — например, «Сквер у ДК».');
      if (unsafeText(name) || PLACE_ADDR.test(name)) return err('Без адресов, номеров домов и телефонов — так мы бережём безопасность мам. Назовите место так, как его знают мамы: «Сквер у ДК».');
      const same = allZones().find(z => ikey(z.name) === ikey(name));
      if (same) { toast(`Такое место уже есть — выбрали «${same.name}»`); placeBack(same.id); return; }
      if (ownPlaces().length >= PLACES_MAX) return err('Вы добавили три своих места — это максимум.');
      if (placeDraft.x == null) return err('Отметьте на схеме, где это место — примерно.');
      if (API.on) {
        let r;
        try { r = await api('POST', 'places', { name, x: placeDraft.x, y: placeDraft.y }); }
        catch (e) { return e.code === 'place_unsafe' ? err('Без адресов, номеров домов и телефонов — так мы бережём безопасность мам. Назовите место так, как его знают мамы: «Сквер у ДК».')
          : e.code === 'places_max' ? err('Вы добавили три своих места — это максимум.') : err(apiErr(e)); }
        const p = placeFrom(r.place);
        if (!S.places.some(x => x.id === p.id)) S.places.push(p);
        save(); toast(r.existing ? `Такое место уже есть — выбрали «${p.name}»` : 'Место добавлено — его увидят мамы района');
        placeBack(p.id); return;
      }
      const id = 'p-' + Date.now().toString(36);
      S.places.push({ id, name: name.charAt(0).toUpperCase() + name.slice(1), x: placeDraft.x, y: placeDraft.y, by: 'me', dist: placeKey() }); save();
      toast('Место добавлено — его увидят мамы района');
      placeBack(id);
    },
    'place-delete': el => {
      const id = el.dataset.id, z = zoneById(id);
      const used = (S.walking && S.walking.zone === id) || allWalks().some(w => w.host === 'me' && w.zone === id);
      if (used) { toast('Здесь ваша прогулка. Закончите или отмените её, чтобы удалить место.'); return; }
      openSheet(`<h2 id="sheet-title">Удалить место «${esc(z.name)}»?</h2><p>Место пропадёт со схемы и из списков у всех мам района.</p>
        <div class="btns">${cancelBtn}<button class="btn danger" data-act="place-delete-confirm" data-id="${esc(id)}">Удалить место</button></div>`, '#sheet-cancel', 'dialog');
    },
    'place-delete-confirm': async el => {
      const id = el.dataset.id;
      if (API.on) { try { await api('DELETE', `places/${encodeURIComponent(id)}`); } catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } } }
      S.places = S.places.filter(p => p.id !== id); S.filters.zones = S.filters.zones.filter(z => z !== id); save();
      closeSheet(true); rerender(); toast('Место удалено');
    },
    'place-report': async el => {
      const id = el.dataset.id;
      if (API.on) { try { await api('POST', `places/${encodeURIComponent(id)}/report`); } catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } } }
      S.hiddenPlaces = S.hiddenPlaces.concat(id); S.filters.zones = S.filters.zones.filter(z => z !== id); save();
      closeSheet(true); rerender(); toast('Спасибо. Место скрыто у вас, модератор его проверит.');
    },
    'start-walk': () => { draft = { ...lastPlace(), min: '60', note: '' }; walkSheet(); },
    'status': () => statusSheet(),
    'set-vis': async el => {
      const v = el.dataset.v;
      if (v === 'now') { if (!S.walking) { draft = { ...lastPlace(), min: '60', note: '' }; walkSheet(); } return; }
      const was = !!S.walking;
      if (S.walking && API.on) { try { await api('DELETE', 'walking'); } catch (e) { toast(apiErr(e)); return; } }
      if (S.walking) { S.walking = null; if (S.answered && !API.on) S.meetAsk = 'anya'; }
      S.visibility = v; save();
      if (S.onboarded) pushProfile();
      if (el.closest('.sheet')) { closeSheet(true); rerender('[data-act="status"]'); }
      else if (was || S.onboarded) rerender(`[data-act="set-vis"][data-v="${v}"]`);
      else el.parentElement.querySelectorAll('.vis').forEach(b => { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      toast(was ? `Прогулка закончена. Статус: ${VIS[v][0]}` : `Статус: ${VIS[v][0]}`);
    },
    'filters': () => filterSheet(),
    'f-toggle': el => {
      const k = el.dataset.k, v = el.dataset.v, f = S.filters;
      f[k] = f[k].includes(v) ? f[k].filter(x => x !== v) : f[k].concat(v); save();
      el.classList.toggle('on', f[k].includes(v)); el.setAttribute('aria-pressed', f[k].includes(v));
      document.getElementById('f-show').textContent = showLabel(); refreshMoms();
    },
    'near-pick': el => {
      const it = lastSuggest[+el.dataset.i]; if (!it) return;
      near = { kind: it.kind, id: it.id, name: it.name, pts: it.pts };
      S.filters.q = ''; const q = document.getElementById('moms-q'); if (q) q.value = '';
      showSuggest(''); refreshMoms();
      document.querySelector('#moms-chips [data-act="near-clear"]')?.focus();
    },
    'near-clear': () => { near = null; refreshMoms(); document.getElementById('moms-q')?.focus(); },
    'f-zone-clear': () => {
      S.filters.zones = []; save();
      document.getElementById('f-zone').innerHTML = fZone();
      document.getElementById('f-show').textContent = showLabel(); refreshMoms();
      document.getElementById('f-show').focus();
    },
    'f-wide': el => {
      S.filters.wide = el.dataset.v === '1'; save();
      el.parentElement.querySelectorAll('.chip').forEach(c => { const on = c.dataset.v === el.dataset.v; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
      document.getElementById('f-show').textContent = showLabel(); refreshMoms();
    },
    'f-remove': el => {
      const k = el.dataset.k, v = el.dataset.v;
      if (k === 'wide') S.filters.wide = false; else S.filters[k] = S.filters[k].filter(x => x !== v);
      save(); refreshMoms();
      (document.querySelector('#moms-chips .fchip') || document.querySelector('[data-act="filters"]'))?.focus();
    },
    'f-reset': () => {
      S.filters = { ...fresh().filters, q: S.filters.q }; save();
      if (sheetRoot.innerHTML) {
        sheetRoot.querySelectorAll('[data-act="f-toggle"]').forEach(c => { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); });
        sheetRoot.querySelectorAll('[data-act="f-wide"]').forEach(c => { const on = c.dataset.v === '0'; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
        const fz = document.getElementById('f-zone'); if (fz) fz.innerHTML = fZone();
        document.getElementById('f-show').textContent = showLabel();
      }
      refreshMoms();
      if (!sheetRoot.innerHTML) document.querySelector('[data-act="filters"]')?.focus();
    },
    'mview': el => { S.momsView = el.dataset.v; save(); rerender(`[data-act="mview"][data-v="${S.momsView}"]`); },
    'tip-ok': el => { S.tips[el.dataset.id] = true; save(); el.closest('.tip').remove(); view.focus({ preventScroll: true }); },
    'intro-next': () => { if (introStep < INTRO.length - 1) { introStep++; introSheet(); } else introEnd(); },
    'intro-skip': () => introEnd(),
    // From the profile the hints open right there and close back to it (owner, 16.12: it used to leave for the home screen).
    'intro-again': () => { S.tips = {}; save(); introFrom = current; introStep = 0; introSheet(); },
    'req-open': el => reqSheet(momById(el.dataset.id)),
    'req-send': async el => {
      const id = el.dataset.id, m = momById(id);
      if (API.on) {
        const r = await askMom(m, document.getElementById('req-text').value.trim(), false);
        if (!r) return;
        closeSheet(true);
        if (r.chat) { go('chat-' + id); toast(`${m.name} тоже хотела познакомиться — чат открыт.`); return; }
        rerender('[data-act="req-cancel"]'); toast(`Запрос отправлен. Когда ${m.name} его примет, откроется чат.`); return;
      }
      S.requestsOut[id] = { text: document.getElementById('req-text').value.trim(), t: hhmm(now()) }; save();
      closeSheet(true); rerender('[data-act="req-cancel"]');
      toast(`Запрос отправлен. Когда ${m.name} его примет, откроется чат.`);
      later(3500, () => acceptOut(id));
    },
    'req-cancel': async el => {
      const m = momById(el.dataset.id);
      if (API.on && S.requestsOut[m.id]) { try { await api('DELETE', `requests/${S.requestsOut[m.id].id}`); } catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } } }
      delete S.requestsOut[m.id]; save(); rerender('[data-act="req-open"]'); toast('Запрос отменён'); },
    'req-accept': async el => {
      const id = el.dataset.id, m = momById(id), r = S.requestsIn.find(x => x.mom === id);
      if (API.on) {
        try { await api('POST', `requests/${r.id}/accept`); } catch (e) { toast(e.status === 404 ? 'Запрос больше недоступен.' : apiErr(e)); }
        await syncNearby(); rerender();
        if (isContact(id)) toast(`Теперь можно переписываться с ${m.ins}`, { to: 'chat-' + id, label: 'Открыть чат' });
        return;
      }
      S.requestsIn = S.requestsIn.filter(x => x.mom !== id);
      if (!S.contacts.includes(id)) S.contacts.push(id);
      S.chats[id] = (S.chats[id] || []).concat({ who: id, text: r.text, t: r.t }); S.unread[id] = 1; save();
      rerender(); toast(`Теперь можно переписываться с ${m.ins}`, { to: 'chat-' + id, label: 'Открыть чат' });
    },
    'req-decline': async el => {
      const m = momById(el.dataset.id), r = S.requestsIn.find(x => x.mom === m.id);
      if (API.on && r) { try { await api('POST', `requests/${r.id}/decline`); } catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } } }
      S.requestsIn = S.requestsIn.filter(x => x.mom !== m.id); save(); rerender(); toast(`Запрос отклонён. ${m.name} об этом не узнает.`); },
    'meet-rules': () => openSheet(`<h2 id="sheet-title">Как безопасно встретиться</h2><p>Пять правил перед первой прогулкой.</p>
      <ol class="rules">${['Сначала спишитесь в чате и договоритесь о месте.', 'Первую встречу назначайте днём в людном месте: в парке, во дворе, у входа в торговый центр.', 'Не отправляйте адрес, номер квартиры и подъезда.', 'Предупредите близких, с кем и где гуляете.', 'Если что-то насторожило, уйдите и пожалуйтесь: модератор разберётся в течение суток.'].map(t => `<li>${t}</li>`).join('')}</ol>
      <div class="btns"><button class="btn ghost" data-act="close-sheet">Закрыть правила</button></div>`),
    'draft': el => {
      draft[el.dataset.k] = el.dataset.v;
      if (el.dataset.k === 'reason') document.getElementById('rep-err').hidden = true;
      el.parentElement.querySelectorAll('.chip[data-v]').forEach(c => { const on = c === el; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    },
    'confirm-walk': async () => {
      draft.note = document.getElementById('walk-note').value;
      if (API.on) {
        try { S.walking = walkingFrom((await api('PUT', 'walking', { zone: draft.zone || null, pin: draft.pin || null, detail: draft.detail || '', note: draft.note.trim(), minutes: Number(draft.min) })).mine); }
        catch (e) { toast(e.code === 'note_unsafe' ? 'Без адресов, номеров домов, ссылок и телефонов в заметке — так мы бережём безопасность мам.' : apiErr(e)); return; }
      } else S.walking = { zone: draft.zone || null, pin: draft.pin || null, detail: draft.detail || '', until: Date.now() + Number(draft.min) * 60000, note: draft.note };
      rememberPlace(S.walking); S.answered = false; save(); closeSheet(true); render();
      (document.querySelector('.live button') || document.querySelector('[data-act="status"]'))?.focus();
      toast(`Прогулка началась. Мамы района видят ${S.walking.zone ? `место «${placeName(S.walking)}»` : 'область вокруг вашей точки, без адреса'}.`);
      if (!API.on) later(4500, () => {
        if (!S.walking || S.blocked.includes('anya')) return;
        addMsg('anya', 'anya', S.walking.zone ? `Я тоже на улице! ${placeName(S.walking)}, подойду минут через десять?` : 'Я тоже на улице, кажется, недалеко от вас! Подойду минут через десять?');
        S.unread.anya = (S.unread.anya || 0) + 1; S.answered = true; save();
        if (['home', 'moms'].includes(current) && !sheetRoot.innerHTML) render();
        toast('Аня откликнулась на вашу прогулку', { to: 'chat-anya', label: 'Ответить' });
      });
    },
    'stop-walk': async () => {
      if (API.on) { try { await api('DELETE', 'walking'); } catch (e) { toast(apiErr(e)); return; } }
      S.walking = null; if (S.answered && !API.on) S.meetAsk = 'anya'; save(); closeSheet(true); render();
      (document.querySelector('.live button') || document.querySelector('[data-act="status"]'))?.focus();
      toast(`Прогулка закончена. Статус: ${VIS[S.visibility][0]}`);
    },
    'met': el => {
      const id = S.meetAsk, m = momById(id); S.meetAsk = null;
      if (el.dataset.v === 'yes') {
        const w = { id: 'm' + Date.now(), day: 1, time: '11:00', title: `Снова гуляем с ${m.ins}`, zone: m.zone, host: 'me', age: m.kid, going: ['me', m.id] };
        S.myWalks.push(w); S.going.push(w.id);
        addMsg(id, 'me', 'Было здорово! Давай завтра в 11:00 снова?');
        save(); render();
        toast(`Встреча подтверждена. Позвали ${m.acc} завтра в 11:00.`, { to: 'walks', label: 'Открыть прогулки' });
      } else { save(); render(); toast('Хорошо, в следующий раз получится.'); }
    },
    'join-now': async el => {
      const id = el.dataset.id, m = momById(id);
      if (!isContact(id) && API.on) {
        // Not acquainted yet: ask her; she answers in her app.
        const r = await askMom(m, 'Вижу, что вы гуляете. Можно к вам присоединиться?', true);
        if (!r) return;
        if (r.chat) { go('chat-' + id); toast(`${m.name} тоже хотела познакомиться — чат открыт.`); return; }
        rerender(); toast(`Спросили ${m.acc}, можно ли присоединиться`); return;
      }
      if (!isContact(id)) {
        // Not acquainted yet: ask first, she decides (in the prototype she agrees after a pause).
        S.requestsOut[id] = { text: 'Вижу, что вы гуляете. Можно к вам присоединиться?', t: hhmm(now()), join: true }; save(); rerender();
        toast(`Спросили ${m.acc}, можно ли присоединиться`);
        later(2500, () => acceptOut(id)); return;
      }
      if (S.joined.includes(id)) { S.joined = S.joined.filter(x => x !== id); save(); rerender('[data-act="join-now"]'); toast(`Вы больше не идёте к ${m.dat}`); return; }
      // Nothing is sent for her: the chat opens with the message ready, she edits or sends it.
      if (!(S.msgDraft[id] || '').trim()) S.msgDraft[id] = 'Иду к вам, буду минут через 10!';
      if (!S.joinIntent.includes(id)) S.joinIntent.push(id);
      save(); go('chat-' + id);
    },
    'invite': () => {
      const text = `Привет! Я гуляю с малышом ${areaIn()} через MommyFlow. Присоединяйся, будем гулять вместе: https://example.com/invite`;
      if (canShare()) { navigator.share({ title: 'MommyFlow', text }).then(() => toast('Приглашение отправлено'), () => {}); return; }
      const manual = () => openSheet(`<h2 id="sheet-title">Скопируйте приглашение</h2><p>Браузер не дал скопировать автоматически.</p><div class="field"><label for="invite-text">Текст приглашения</label><textarea id="invite-text" class="input" readonly>${esc(text)}</textarea></div><div class="btns"><button class="btn ghost" data-act="close-sheet">Закрыть</button></div>`, '#invite-text');
      try { navigator.clipboard.writeText(text).then(() => toast('Приглашение скопировано. Отправьте его в чат дома.'), manual); } catch (e) { manual(); }
    },
    'wtab': el => { S.walkTab = el.dataset.v; save(); render(); document.querySelector(`.seg [data-v="${S.walkTab}"]`)?.focus(); },
    'ttab': el => { S.todoTab = el.dataset.v; save(); render(); document.querySelector(`.seg [data-v="${S.todoTab}"]`)?.focus(); },
    'go-walk': async el => {
      const id = el.dataset.id, w = allWalks().find(x => x.id === id);
      if (API.on) {
        const on = !S.going.includes(id);
        try { await api(on ? 'PUT' : 'DELETE', `walks/${encodeURIComponent(id)}/going`); }
        catch (e) { toast(e.status === 404 ? 'Эту прогулку отменили.' : apiErr(e)); await syncNearby(); render(); return; }
        await syncNearby();
        if (on) toast(`Вы записаны: ${dayLabel(w.day).toLowerCase()} в ${w.time}`, { to: 'chat-g-' + id, label: 'Открыть чат прогулки' });
        else toast('Запись отменена');
        const y = scrollY(); render(); scrollToY(y);
        document.querySelector(`[data-act="go-walk"][data-id="${id}"]`)?.focus({ preventScroll: true });
        return;
      }
      if (S.going.includes(id)) { S.going = S.going.filter(x => x !== id); toast('Запись отменена'); }
      else {
        S.going.push(id);
        const gid = 'g-' + id;
        if (!S.chats[gid]) S.chats[gid] = [];
        addMsg(gid, 'me', 'Всем привет, я тоже приду!');
        toast(`Вы записаны: ${dayLabel(w.day).toLowerCase()} в ${w.time}`, { to: 'chat-' + gid, label: 'Открыть чат прогулки' });
      }
      save(); const y = scrollY(); render(); scrollToY(y);
      document.querySelector(`[data-act="go-walk"][data-id="${id}"]`)?.focus({ preventScroll: true });
    },
    'wd-day': el => setWalkDraft('day', el.dataset.v, el),
    'wd-age': el => setWalkDraft('age', el.dataset.v, el),
    'wd-indoor': el => { S.walkDraft.indoor = !S.walkDraft.indoor; S.walkDraft.dirty = true; el.setAttribute('aria-checked', S.walkDraft.indoor); save(); refreshPreview(); },
    // Your own walk: cancelled after a confirmation that names it. It stays marked for those who signed up, and its chat stays.
    'walk-cancel': el => {
      const w = S.myWalks.find(x => x.id === el.dataset.id);
      if (!w) return;
      const others = (w.going || []).filter(id => id !== 'me').length;
      openSheet(`<h2 id="sheet-title">Отменить прогулку «${esc(w.title)}»?</h2>
        <p>${esc(dayLabel(w.day))}, ${esc(w.time)}. Записаться на неё больше будет нельзя.${others ? ` ${plural(others, ['Записалась', 'Записались', 'Записались'])} ещё ${others} ${plural(others, ['мама', 'мамы', 'мам'])} — ${others === 1 ? 'она увидит' : 'они увидят'}, что прогулку отменили.` : ''} Чат прогулки останется ещё на сутки: в нём можно договориться о другом дне.</p>
        <div class="btns"><button class="btn ghost" data-act="close-sheet" id="sheet-cancel">Оставить прогулку</button><button class="btn danger" data-act="walk-cancel-confirm" data-id="${esc(w.id)}">Отменить прогулку</button></div>`, '#sheet-cancel', 'dialog');
    },
    'walk-cancel-confirm': async el => {
      const id = el.dataset.id;
      if (API.on) {
        try { await api('DELETE', `walks/${encodeURIComponent(id)}`); }
        catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } }
        await syncNearby();
      }
      const w = S.myWalks.find(x => x.id === id);
      if (w) w.cancelled = true;
      save(); closeSheet(true); rerender();
      (document.querySelector('[data-act="wtab"][aria-pressed="true"]') || view).focus({ preventScroll: true });
      toast('Прогулка отменена. Чат прогулки остаётся — в нём можно договориться о другом дне.', { to: 'chat-g-' + id, label: 'Открыть чат' });
    },
    // A cancelled walk she signed up for: off her list (and out of its chat).
    'walk-hide': async el => {
      const id = el.dataset.id;
      if (API.on) {
        try { await api('DELETE', `walks/${encodeURIComponent(id)}/going`); } catch (e) { if (e.status !== 404) { toast(apiErr(e)); return; } }
        await syncNearby();
      }
      S.going = S.going.filter(x => x !== id); save();
      rerender(); (document.querySelector('[data-act="wtab"][aria-pressed="true"]') || view).focus({ preventScroll: true });
      toast('Прогулка убрана из списка');
    },
    // «Дневник малыша»
    'dz-kid': el => { DZ.kid = +el.dataset.v; dzSave(); rerender(`[data-act="dz-kid"][data-v="${el.dataset.v}"]`); },
    'dz-day': el => { dzDay = +el.dataset.v; rerender(`[data-act="dz-day"][data-v="${dzDay}"]`); },
    'dz-sleep': () => {
      // A sleep stops a feed that is still running; a sleep during «Гуляю сейчас» is a sleep on the walk.
      const t = Date.now(), k = dzKid();
      dzStopBreast(k, t);
      DZ.entries.push({ id: Z.newId(), kid: k, kind: 'sleep', start: t, end: null, walk: status() === 'now' });
      dzSave(); rerender('[data-act="dz-wake"]');
    },
    'dz-wake': () => {
      const t = Date.now(), x = Z.nowOf(DZ.entries, dzKid(), t);
      if (x.sleep) { x.sleep.end = t; dzSave(); toast(`Сон записан: ${Z.fmtDur(t - x.sleep.start)}`); }
      rerender('[data-act="dz-sleep"]');
    },
    'dz-feed': () => openSheet(dzFeedSheet(), '.sheet [data-act="dz-breast"]'),
    'dz-breast': el => {
      const t = Date.now(), k = dzKid();
      dzStopBreast(k, t);
      DZ.entries.push({ id: Z.newId(), kid: k, kind: 'breast', start: t, sides: [{ side: el.dataset.side, start: t, end: null }] });
      dzSave(); closeSheet(true); rerender('[data-act="dz-stop"]');
    },
    'dz-switch': () => {
      const t = Date.now(), x = Z.nowOf(DZ.entries, dzKid(), t);
      if (x.breast) { const s = Z.lastSide(x.breast); s.end = t; x.breast.sides.push({ side: s.side === 'L' ? 'R' : 'L', start: t, end: null }); dzSave(); }
      rerender('[data-act="dz-switch"]');
    },
    'dz-stop': () => { dzStopBreast(dzKid(), Date.now()); dzSave(); rerender('[data-act="dz-feed"]'); toast('Кормление записано'); },
    'dz-bottle': () => openSheet(dzBottleSheet(), '#dz-ml'),
    'dz-bottle-save': () => {
      const ml = dzMlOf(document.getElementById('dz-ml'));
      if (ml == null) return;
      const milk = (document.querySelector('input[name="dz-milk"]:checked') || {}).value || 'breast';
      DZ.entries.push({ id: Z.newId(), kid: dzKid(), kind: 'bottle', start: Date.now(), ml, milk });
      dzSave(); closeSheet(true); rerender('[data-act="dz-feed"]'); toast(`Бутылочка записана: ${ml} мл`);
    },
    'dz-diaper': () => openSheet(dzDiaperSheet(), '.sheet [data-act="dz-diaper-log"]'),
    'dz-diaper-log': el => {
      DZ.entries.push({ id: Z.newId(), kid: dzKid(), kind: 'diaper', start: Date.now(), diaper: el.dataset.v });
      dzSave(); closeSheet(true); rerender('[data-act="dz-diaper"]'); toast(`Подгузник записан: ${DIAPER[el.dataset.v]}`);
    },
    'dz-edit': el => { const e = dzEntry(el.dataset.id); if (e) openSheet(dzEditSheet(e), '#dz-start'); },
    'dz-save': el => {
      const e = dzEntry(el.dataset.id);
      if (!e) { closeSheet(true); return; }
      const copy = JSON.parse(JSON.stringify(e));
      if (dzApply(copy) !== true) return;
      Object.assign(e, copy); dzSave(); closeSheet(true); rerender(); toast('Запись исправлена');
    },
    'dz-del': el => {
      const e = dzEntry(el.dataset.id);
      if (!e) return;
      openSheet(`<h2 id="sheet-title">Удалить запись «${esc(`${dzTitle(e)}, ${dzMeta(e, Date.now())}, ${dzWhen(e)}`)}»?</h2><p>Её нельзя будет вернуть.</p>
        <div class="btns"><button class="btn ghost" data-act="close-sheet" id="sheet-cancel">Оставить запись</button><button class="btn danger" data-act="dz-del-confirm" data-id="${esc(e.id)}">Удалить запись</button></div>`, '#sheet-cancel', 'dialog');
    },
    'dz-del-confirm': el => {
      DZ.entries = DZ.entries.filter(e => e.id !== el.dataset.id); dzSave();
      closeSheet(true); rerender('[data-act="dz-diaper"]'); toast('Запись удалена');
    },
    'discard-walk': () => { S.walkDraft = null; save(); render(); toast('Черновик очищен'); },
    'create-walk': () => {
      const d = S.walkDraft, time = document.getElementById('nw-time');
      d.title = document.getElementById('nw-title').value; d.time = time.value;
      if (!d.time) { time.focus(); toast('Укажите время прогулки, чтобы мамы знали, когда выходить.'); return; }
      if (!d.zone && !d.pin && !d.addr) { document.getElementById('nw-place-err').hidden = false; document.querySelector('[data-act="pick-place"][data-for="new"]').focus(); return; }
      const w = { id: 'm' + Date.now(), day: Number(d.day), time: d.time, title: d.title.trim() || 'Прогулка с колясками', zone: d.zone || null, pin: d.pin || null, addr: d.addr || null, detail: d.detail || '', host: 'me', age: d.age, going: ['me'], indoor: !!d.indoor };
      if (API.on) { createWalk(w); return; }
      S.myWalks.push(w); S.going.push(w.id); S.walkTab = 'mine'; rememberPlace(w); S.walkDraft = null; save();
      go('walks');
      toast(`Прогулка создана. Мамы с детьми ${w.age} получат приглашение.`);
    },
    'safety-ok': el => { S.safetySeen[el.dataset.id] = true; save(); render(); document.getElementById('msg')?.focus(); },
    'chat-menu': el => momMenu(el.dataset.id, true),
    'mom-menu': el => momMenu(el.dataset.id, false),
    'report': el => {
      const m = momById(el.dataset.id); draft = { reason: '', block: true, who: m.id };
      openSheet(`<h2 id="sheet-title">Пожаловаться на ${esc(m.acc)}</h2><p>Модератор разберётся в течение суток. ${esc(m.name)} не узнает, кто пожаловался.</p>
        <div class="field"><span class="lbl" id="reason-lbl">Что случилось <span class="req" aria-hidden="true">*</span></span><div class="chips" role="group" aria-labelledby="reason-lbl">${D.reportReasons.map(r => `<button class="chip" data-act="draft" data-k="reason" data-v="${esc(r)}" aria-pressed="false">${esc(r)}</button>`).join('')}</div></div>
        <p class="err" id="rep-err" hidden>Выберите, что случилось, чтобы модератор быстрее разобрался.</p>
        <div class="group"><div class="toggle"><span>Сразу заблокировать<small>${esc(m.name)} перестанет видеть вас и не сможет писать</small></span><button class="switch" role="switch" aria-checked="true" data-act="draft-block" aria-label="Сразу заблокировать"></button></div></div>
        <div class="btns">${cancelBtn}<button class="btn danger" data-act="send-report">Отправить жалобу</button></div>`, '#sheet-cancel');
    },
    'draft-block': el => { draft.block = !draft.block; el.setAttribute('aria-checked', draft.block); },
    'send-report': async () => {
      if (!draft.reason) { document.getElementById('rep-err').hidden = false; sheetRoot.querySelector('.chip')?.focus(); return; }
      const m = momById(draft.who);
      if (API.on) {
        // The report and the block go together; the server blocks at once and the moderator gets the report.
        try { await api('POST', 'reports', { kind: 'mom', target: m.id, reason: draft.reason, block: !!draft.block }); } catch (e) { toast(apiErr(e)); return; }
        if (draft.block) { if (!S.blocked.includes(m.id)) S.blocked.push(m.id); S.joined = S.joined.filter(x => x !== m.id); delete S.requestsOut[m.id]; save(); syncNearby(); }
      } else if (draft.block) blockMom(m.id);
      closeSheet(true); go('moms');
      toast(draft.block ? `Жалоба отправлена, ${m.name} заблокирована` : 'Жалоба отправлена. Модератор разберётся в течение суток.');
    },
    'block': el => {
      const m = momById(el.dataset.id);
      openSheet(`<h2 id="sheet-title">Заблокировать ${esc(m.acc)}?</h2><p>${esc(m.name)} перестанет видеть вас в ленте и не сможет писать. Разблокировать можно в профиле.</p>
        <div class="btns">${cancelBtn}<button class="btn danger" data-act="block-confirm" data-id="${m.id}">Заблокировать ${esc(m.acc)}</button></div>`, '#sheet-cancel', 'dialog');
    },
    'block-confirm': el => { const m = momById(el.dataset.id); blockMom(m.id); closeSheet(true); go('moms'); toast(`${m.name} заблокирована`); },
    'unblock': async () => {
      if (API.on) { try { await api('DELETE', 'blocks'); await syncNearby(); } catch (e) { toast(apiErr(e)); return; } }
      S.blocked = []; save(); render(); toast('Все разблокированы');
    },
    'invite-walk': el => {
      const m = momById(el.dataset.id);
      openSheet(`<h2 id="sheet-title">Позвать ${esc(m.acc)} гулять</h2><p>Отправим приглашение в чат, дальше договоритесь о месте.</p>
        <div class="btns">${[['сейчас', 'Позвать сейчас'], ['сегодня вечером', 'Позвать сегодня вечером'], ['завтра утром', 'Позвать завтра утром']].map(([v, l]) => `<button class="btn ghost" data-act="send-invite" data-id="${m.id}" data-v="${v}">${l}</button>`).join('')}${cancelBtn}</div>`);
    },
    'send-invite': el => {
      const id = el.dataset.id;
      addMsg(id, 'me', `Привет! Пойдём гулять ${el.dataset.v}?`); save();
      later(2000, () => { addMsg(id, id, replies[id]); save(); if (current === 'chat-' + id) render(); });
      closeSheet(true); go('chat-' + id);
    },
    'todo': el => { const id = el.dataset.id; S.done[id] = !S.done[id]; save(); const y = scrollY(); render(); scrollToY(y); document.querySelector(`[data-act="todo"][data-id="${id}"]`)?.focus({ preventScroll: true }); },
    'setting': el => { const k = el.dataset.k; S.settings[k] = !S.settings[k]; el.setAttribute('aria-checked', S.settings[k]); save(); pushProfile(); },
    'rules': () => openSheet(`<h2 id="sheet-title">Правила сообщества</h2><p>Коротко о том, что делает приложение безопасным.</p>
      <div class="group">
      <div class="row"><span class="grow"><h3>Только подтверждённые мамы</h3><p>Каждый профиль подтверждён через Госуслуги, MAX или банк.</p></span></div>
      <div class="row"><span class="grow"><h3>Сначала знакомство в чате</h3><p>Писать можно после того, как мама примет запрос.</p></span></div>
      <div class="row"><span class="grow"><h3>Никаких адресов</h3><p>Мы показываем только зону: двор, парк, набережную.</p></span></div>
      <div class="row"><span class="grow"><h3>Без рекламы и продаж</h3><p>Профили, которые продают или собирают деньги, блокируются.</p></span></div>
      <div class="row"><span class="grow"><h3>Первая встреча днём</h3><p>В людном месте, пока вы не узнали друг друга.</p></span></div></div>
      <div class="btns"><button class="btn ghost" data-act="close-sheet">Закрыть правила</button></div>`),
    'send-check': el => { closeSheet(true); doSend(el.dataset.id, true); },
    'edit-msg': () => { closeSheet(true); document.getElementById('msg')?.focus(); }
  };

  const setWalkDraft = (k, v, el) => {
    S.walkDraft[k] = v; S.walkDraft.dirty = true; save();
    el.parentElement.querySelectorAll('.chip[data-v]').forEach(c => { const on = c === el; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    refreshPreview();
  };
  const blockMom = id => {
    if (API.on) api('POST', 'blocks', { mom: id }).then(() => syncNearby()).catch(e => toast(apiErr(e)));
    if (!S.blocked.includes(id)) S.blocked.push(id);
    S.joined = S.joined.filter(x => x !== id);
    delete S.requestsOut[id];
    if (S.meetAsk === id) S.meetAsk = null;
    save();
  };
  const momMenu = (id, fromChat) => {
    const m = momById(id);
    openSheet(`<h2 id="sheet-title">${esc(m.name)}</h2>
      <div class="btns">${fromChat ? `<a class="btn ghost" href="#mom-${esc(id)}">Открыть профиль</a>` : isContact(id) ? `<a class="btn ghost" href="#chat-${esc(id)}">Написать ${esc(m.dat)}</a>` : ''}
      <button class="btn danger-ghost" data-act="report" data-id="${esc(id)}">Пожаловаться</button>
      <button class="btn danger-ghost" data-act="block" data-id="${esc(id)}">Заблокировать</button>${cancelBtn}</div>`);
  };


  const { ADDRESS } = R;
  // The first message after «Присоединиться» is what says she is coming: then the demo answer and «встретились?».
  const joinSent = id => {
    S.joinIntent = S.joinIntent.filter(x => x !== id);
    if (!liveOf(id) || S.joined.includes(id)) return;
    S.joined.push(id); save();
    later(2500, () => { addMsg(id, id, replies[id]); S.unread[id] = (S.unread[id] || 0) + 1; save(); });
    later(9000, () => { if (!S.meetAsk) { S.meetAsk = id; save(); if (['home', 'moms'].includes(current) && !sheetRoot.innerHTML) render(); } });
  };
  const doSend = async (id, force) => {
    const input = document.getElementById('msg'); const text = input.value.trim();
    if (!text) { input.focus(); return; }
    if (!force && ADDRESS.test(text)) {
      openSheet(`<h2 id="sheet-title">Похоже, это адрес</h2><p>Советуем не отправлять адрес и номер квартиры до личной встречи. Договоритесь о месте во дворе или в парке.</p>
        <div class="btns"><button class="btn" data-act="edit-msg">Изменить сообщение</button><button class="btn ghost" data-act="send-check" data-id="${esc(id)}">Отправить как есть</button></div>`, null, 'dialog');
      return;
    }
    if (API.on) {
      let r;
      try { r = await api('POST', `chats/${chatIds[id]}/messages`, { text }); }
      catch (e) { toast(MSG_ERR[e.code] || apiErr(e)); if (e.status === 404) { await syncNearby(); go('chats'); } return; }
      (S.chats[id] = S.chats[id] || []).push(msgFrom(r.message)); delete S.msgDraft[id];
      // «Иду к вам»: the first message after «Присоединиться» says she is coming.
      if (S.joinIntent.includes(id)) { S.joinIntent = S.joinIntent.filter(x => x !== id); if (liveOf(id) && !S.joined.includes(id)) S.joined.push(id); }
      save(); rerenderChat(); document.getElementById('msg')?.focus();
      loadChat(id); // the server's order, with anything that came in meanwhile
      return;
    }
    addMsg(id, 'me', text); delete S.msgDraft[id]; save();
    if (S.joinIntent.includes(id)) joinSent(id);
    render();
    document.getElementById('msg')?.focus();
    const group = id.startsWith('g-');
    const who = group ? ((allWalks().find(w => 'g-' + w.id === id) || {}).host || 'anya') : id;
    if (momById(who)) later(1800, () => { addMsg(id, who, group ? 'Отлично, ждём!' : 'Договорились!'); save(); if (current === 'chat-' + id) { render(); document.getElementById('msg')?.focus(); } });
  };

  // ---------- events ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !A[el.dataset.act]) return;
    e.preventDefault();
    A[el.dataset.act](el, e);
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'city-q') document.getElementById('city-list').innerHTML = cityList(t.value);
    if (t.id === 'moms-q') { S.filters.q = t.value; showSuggest(t.value); refreshMoms(); }
    if (t.dataset.req && t.getAttribute('aria-invalid') === 'true') showErr(t, false);
    if (t.classList.contains('kid-a')) {
      draftKids[+t.dataset.i].a = t.value === '' ? '' : +t.value;
      document.getElementById('kids-err').hidden = true; t.setAttribute('aria-invalid', 'false');
    }
    if (t.id === 'own-int') { const e = document.getElementById('own-err'); if (e) e.hidden = true; t.setAttribute('aria-invalid', 'false'); }
    if (t.id === 'consent-ok' && t.checked) { document.getElementById('consent-err').hidden = true; t.setAttribute('aria-invalid', 'false'); }
    if (t.name === 'district') {
      document.getElementById('district-err').hidden = true; document.getElementById('district-field').removeAttribute('aria-invalid');
      if (!S.onboarded) { setDistrict(t.value); save(); }
    }
    if (t.id === 'district-q') filterDistricts(t.value);
    if (t.id === 'pl-q' && pick) { pick.q = t.value; filterPlaces(t.value); }
    if (t.id === 'pl-street' && pick) {
      // Editing the street lets the chosen one go: the house waits for a new street.
      const had = !!pick.addr; Object.assign(pick, { street: '', house: '', addr: null });
      const house = document.getElementById('pl-house'); house.value = ''; house.disabled = true; house.placeholder = 'Сначала выберите улицу';
      dropdown('pl-house-list', ''); addrErr(''); showStreets(t.value); if (had) pickRefresh();
    }
    if (t.id === 'pl-house' && pick) {
      pick.house = t.value; addrErr('');
      if (pick.addr && pick.addr.n !== t.value) { pick.addr = null; pickRefresh(); }
      showHouses(t.value);
    }
    if (t.id === 'pl-detail') { document.getElementById('pl-err').hidden = true; t.removeAttribute('aria-invalid'); }
    if (t.id === 'place-name') { const e = document.getElementById('place-err'); if (e) e.hidden = true; t.removeAttribute('aria-invalid'); }
    if (t.id === 'name') { S.name = t.value; save(); }
    if (t.dataset.chat) { S.msgDraft[t.dataset.chat] = t.value; save(); }
    if (t.dataset.draft && S.walkDraft) { S.walkDraft[t.dataset.draft] = t.value; S.walkDraft.dirty = true; save(); refreshPreview(); }
  });
  document.addEventListener('focusout', e => {
    const t = e.target;
    if (t.id === 'phone') { if (!validPhone(t.value)) fieldErr(t, PHONE_ERR, false); }
    else if (t.id === 'pl-detail') { if (detailBad(t.value.trim())) detailErr(DETAIL_ERR, false); }
    else if (t.id === 'dz-ml' && t.value.trim()) { const v = Number(t.value); if (!Number.isInteger(v) || v < 1 || v > 500) fieldErr(t, 'Укажите объём от 1 до 500 мл.', false); }
    else if (t.dataset && t.dataset.req && !t.dataset.optional && !t.value.trim()) showErr(t, true);
  });
  document.addEventListener('focusin', e => { const t = e.target; if (!keepErr && t.dataset && t.dataset.req && t.getAttribute('aria-invalid') === 'true') showErr(t, false); });
  document.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.dataset.form === 'send') doSend(e.target.dataset.id, false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.enter && A[e.target.dataset.enter]) { e.preventDefault(); A[e.target.dataset.enter](e.target); return; }
    if (e.key === '/' && !sheetRoot.innerHTML && !e.target.closest('input, textarea') && document.getElementById('moms-q')) { e.preventDefault(); document.getElementById('moms-q').focus(); return; }
    if (!sheetRoot.innerHTML && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.closest && e.target.closest('#chat-list')) {
      const rows = [...document.querySelectorAll('#chat-list a.row')];
      const i = rows.indexOf(e.target.closest('a.row'));
      const next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    if (!sheetRoot.innerHTML) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key === 'Tab') {
      const nodes = [...sheetRoot.querySelectorAll('.sheet ' + FOCUSABLE.split(', ').join(', .sheet '))];
      if (!nodes.length) return;
      const firstEl = nodes[0], lastEl = nodes[nodes.length - 1];
      if (!sheetRoot.contains(document.activeElement)) { e.preventDefault(); firstEl.focus(); }
      else if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    }
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', () => {
    if (pendingBack) { pendingBack = false; if (queued) { const to = queued; queued = null; go(to); } return; }
    if (sheetEntry && sheetRoot.innerHTML) { sheetEntry = false; closeSheet(false, true); }
  });
  [mqWide, mqSplit].forEach(mq => mq.addEventListener('change', () => { const y = scrollY(); render(); scrollToY(y); }));

  // Города и районы с сервера, когда прототип открыт с него (server/). На GitHub Pages сервера нет — остаётся встроенный список.
  const loadPlaces = async () => {
    try {
      const res = await fetch('api/cities', { headers: { accept: 'application/json' } });
      if (!res.ok) return;
      const { cities } = await res.json();
      const str = v => typeof v === 'string' && v.length > 0 && v.length < 120;
      if (!Array.isArray(cities) || !cities.length || !cities.every(c => c && str(c.id) && str(c.name) && Array.isArray(c.districts))) return;
      D.cities = cities.map(c => ({ id: c.id, name: c.name, region: str(c.region) ? c.region : '', lat: +c.lat, lon: +c.lon,
        districts: c.districts.filter(d => d && str(d.id) && str(d.name)).map(d => ({ id: d.id, name: d.name, kind: d.kind === 'local' ? 'local' : 'official' })) }));
      if (['city', 'area'].includes(current)) rerender();
    } catch (e) { /* no server: keep the built-in list */ }
  };
  loadPlaces();

  // ---------- Real places of the district: data/places/<district>.json, else the whole city's file, else the example ----------
  // Real places go where the made-up ones were; demo moms and walks move into them; saved references follow or are let go.
  const applyGeo = file => {
    G = file; near = null;
    let slot = {};
    if (G) {
      const real = G.places.map(p => ({ id: p.id, name: p.n, kind: p.t, x: p.x, y: p.y, rank: p.rank, g: p.g }));
      const sl = GEO.slots(G.places);
      // The yard and Катя's spot go where their names clear the places likely to be named on the scheme.
      const named = [...new Set([sl.park, sl.river, sl.school, sl.raduga, ...G.places.slice(0, 10)])].map(p => ({ name: p.n, x: p.x, y: p.y }));
      const spots = GEO.spotPoints(G);
      const yard = { id: 'yard', name: 'Двор', kind: 'point', ...GEO.freeSpot(spots, named, 'Двор', [110, 130]) };
      const dk = { id: 'dk', name: 'Горка во дворах', by: 'katya', ...GEO.freeSpot(spots, named.concat(yard), 'Горка во дворах', [sl.park.x + 40, sl.park.y - 30]) };
      D.zones = API.on ? real : real.concat(dk, yard);
      slot = { park: sl.park.id, river: sl.river.id, school: sl.school.id, raduga: sl.raduga.id };
      D.walks.forEach(w => { w.pin = w.pin0 && sl.mall ? { x: sl.mall.x, y: sl.mall.y } : w.pin0; });
      // A walk «у дома»: the house of the district nearest to the park, when the file has houses.
      const near = [...G.houses].flatMap(([st, hs]) => hs.map(h => ({ s: st, ...h }))).sort((a, b) => Math.hypot(a.x - sl.park.x, a.y - sl.park.y) - Math.hypot(b.x - sl.park.x, b.y - sl.park.y))[0];
      D.walks.forEach(w => { w.addrAt = w.addr0 && near ? { s: near.s, n: near.n, x: near.x, y: near.y } : null; });
    } else {
      D.zones = JSON.parse(JSON.stringify(ZONES0)).filter(z => !API.on || (!z.by && z.kind !== 'point'));
      D.walks.forEach(w => { w.pin = w.pin0; w.addrAt = null; });
    }
    const to = id => slot[id] || id;
    if (!API.on) {
      D.moms.forEach(m => { m.zone = to(m.slot); });
      D.walks.forEach(w => { w.zone = w.addrAt ? null : w.slot ? to(w.slot) : null; w.addr = w.addrAt; });
    }
    S.places.forEach(p => { if (!p.dist) p.dist = placeKey(); });
    const known = id => D.zones.some(z => z.id === id) || S.places.some(p => p.id === id);
    const fix = id => { const v = id == null ? null : to(id); return v && known(v) ? v : null; };
    if (S.walking) S.walking.zone = fix(S.walking.zone);
    if (S.walkDraft) S.walkDraft.zone = fix(S.walkDraft.zone);
    S.myWalks.forEach(w => { w.zone = fix(w.zone); });
    S.lastZone = fix(S.lastZone) || undefined;
    S.filters.zones = S.filters.zones.map(fix).filter(Boolean);
    S.recentPlaces = S.recentPlaces.map(r => ({ ...r, zone: fix(r.zone) })).filter(r => r.zone || r.pin);
  };
  let geoFor = null, geoJob = Promise.resolve(false);
  // Same district → the same job (it may still be running). A new district → a new job; it resolves true once applied.
  const loadGeo = () => {
    const files = GEO.filesFor(S.district, S.city && S.city.id), want = files.join('|');
    if (want === geoFor) return geoJob;
    geoFor = want;
    geoJob = (async () => {
      let file = null;
      for (const f of files) {
        // The scheme's name is its file's: «voronezh__sovetskiy.json» → «voronezh/sovetskiy», as the server names it.
        try { const res = await fetch(f, { headers: { accept: 'application/json' } }); if (res.ok) { file = GEO.check(await res.json()); if (file) { file.id = f.replace(/^data\/places\//, '').replace(/\.json$/, '').replace('__', '/'); break; } } }
        catch (e) { /* missing or offline: try the next, then the example */ }
      }
      if (geoFor !== want) return false;
      applyGeo(file); return true; // not saved here: the moves are repeated on every start, and a deleted account must stay deleted
    })();
    return geoJob;
  };

  // walk expiry
  const tick = () => {
    if (S.walking && Date.now() > S.walking.until) { S.walking = null; if (S.answered && !API.on) S.meetAsk = 'anya'; save(); if (['home', 'moms'].includes(current) && !sheetRoot.innerHTML) render(); }
    // With the server: «ещё N мин» and who is still walking come from it once a minute, even without a live update.
    if (API.on && S.onboarded && booted && Date.now() - lastSync > 55000) { lastSync = Date.now(); onLive(); }
    if (['diary', 'home'].includes(current) && S.onboarded && !sheetRoot.innerHTML && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) rerenderKeep();
  };
  let lastSync = Date.now();
  tick(); setInterval(tick, 30000);
  // The first screen waits for the server's answer about the mom (when opened from it) and the district's places, at most 2.5 s.
  detectServer().then(async () => {
    const firstGeo = loadGeo();
    await Promise.race([firstGeo, new Promise(r => setTimeout(r, 2500))]);
    // Other moms come from our own server: the first screen waits for them, so a link to a mom's page opens it.
    await afterSignIn();
    booted = true; route();
    firstGeo.then(async ok => { if (!ok || !booted) return; await syncNearby(); if (!sheetRoot.innerHTML) rerender(); });
  });
}
