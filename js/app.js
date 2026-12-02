// Мама рядом — кликабельный прототип. Без сборки и зависимостей: откройте index.html.
{
  const D = window.MR_DATA;
  const KEY = 'mama-ryadom-proto-v1';
  const view = document.getElementById('view');
  const tabbar = document.getElementById('tabbar');
  const sheetRoot = document.getElementById('sheet-root');
  const toastRoot = document.getElementById('toast-root');

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = s => String(s).toLowerCase().replace(/ё/g, 'е').trim();
  const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; };
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = () => new Date();
  const hhmm = d => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const momById = id => D.moms.find(m => m.id === id);
  const zoneById = id => D.zones.find(z => z.id === id) || D.zones[0];
  const ico = p => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    near: ico('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    walks: ico('<path d="M3 6h2.2l1.6 4"/><path d="M6.8 10H20a7 7 0 0 1-7 6H10a4 4 0 0 1-3.2-6z"/><path d="M13 10V4a6 6 0 0 1 6 6"/><circle cx="9" cy="19.5" r="1.6"/><circle cx="17" cy="19.5" r="1.6"/>'),
    chats: ico('<path d="M4 5h16v11H9.5L4 20z"/>'),
    list: ico('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>'),
    user: ico('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
    check: ico('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    back: ico('<path d="M15 5l-7 7 7 7"/>'),
    send: ico('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
    dots: ico('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    shield: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>'),
    lock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    locate: ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>'),
    plus: ico('<path d="M12 5v14M5 12h14"/>'),
    face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="11" r="6.5"/><path d="M9.5 10v.5M14.5 10v.5M10 13.5c1.2 1 2.8 1 4 0"/><path d="M5.5 21c1-2.5 3.5-4 6.5-4s5.5 1.5 6.5 4"/></svg>'
  };
  const okBadge = `<span class="ok" title="Профиль проверен" aria-label="Профиль проверен">${I.check}</span>`;
  const ava = (name, hue, cls = '') => `<span class="ava ${cls}" style="--ab:light-dark(hsl(${hue} 45% 86%),hsl(${hue} 32% 26%));--af:light-dark(hsl(${hue} 45% 24%),hsl(${hue} 50% 86%))" aria-hidden="true">${esc((name || '?').slice(0, 1).toUpperCase())}</span>`;
  const myAva = cls => ava(S.name || 'Я', 152, cls);
  const dayLabel = off => {
    if (off === 0) return 'Сегодня';
    if (off === 1) return 'Завтра';
    const d = now(); d.setDate(d.getDate() + off);
    const s = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // ---------- state ----------
  const fresh = () => ({
    onboarded: false, city: null, area: '', kids: [], name: '', interests: [], times: [], verified: false,
    walking: null, answered: false, joined: [], going: ['w2'], myWalks: [], done: {},
    chats: clone(D.chats), unread: { anya: 1 }, blocked: [], safetySeen: {},
    settings: { visible: true, notify: true, ageMatch: true }, meetAsk: null, walkTab: 'soon'
  });
  let S = fresh();
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = Object.assign(fresh(), saved); } catch (e) { /* storage blocked: start fresh */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };
  let current = 'welcome';
  let draft = {};
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  const visibleMoms = () => D.moms.filter(m => !S.blocked.includes(m.id));
  const matches = m => !S.settings.ageMatch || !S.kids.length || S.kids.includes(m.kid);
  const cityName = () => S.city ? S.city.name : '';
  const region = () => S.city && S.city.region ? S.city.region : '';
  const allWalks = () => D.walks.concat(S.myWalks).filter(w => !S.blocked.includes(w.host));

  const demoFill = () => {
    if (S.onboarded) return;
    Object.assign(S, { onboarded: true, verified: true, city: D.cities.find(c => c.name === 'Екатеринбург'), area: 'Академический',
      kids: ['6–12 мес'], name: 'Ирина', interests: ['Долгие прогулки', 'Кофе с собой'], times: ['Днём'] });
    save();
    toast('Заполнили демо-профиль, чтобы показать экран');
  };

  // ---------- pieces ----------
  const steps = n => `<div class="steps" aria-label="Шаг ${n} из 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const backBtn = (to, label = 'Назад') => `<a class="back" href="#${to}">${I.back}${label}</a>`;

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

  const mapSvg = () => {
    let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const counts = {};
    D.walkingNow.filter(w => !S.blocked.includes(w.mom)).forEach(w => { const z = momById(w.mom).zone; counts[z] = (counts[z] || 0) + 1; });
    if (S.walking) counts[S.walking.zone] = (counts[S.walking.zone] || 0) + 1;
    let trees = '';
    for (let i = 0; i < 26; i++) {
      const x = 200 + rnd() * 145, y = 168 + rnd() * 112;
      if (((x - 262) / 56) ** 2 + ((y - 228) / 34) ** 2 < 1) continue;
      trees += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(5 + rnd() * 5).toFixed(1)}" fill="var(--tree)" opacity="${(0.65 + rnd() * 0.35).toFixed(2)}"/>`;
    }
    const house = (x, y, w, h) => `<rect x="${x}" y="${y + 4}" width="${w}" height="${h}" rx="3" fill="var(--house)"/><rect x="${x}" y="${y}" width="${w}" height="${h - 4}" rx="3" fill="var(--house-top)" stroke="var(--house)"/>`;
    const zones = D.zones.map(z => {
      const n = counts[z.id] || 0;
      const mine = S.walking && S.walking.zone === z.id;
      const glow = n ? `<circle cx="${z.x}" cy="${z.y}" r="34" fill="var(--lamp)" opacity=".45" filter="url(#soft)"/>` : '';
      const ring = mine ? `<circle cx="${z.x}" cy="${z.y}" r="21" fill="none" stroke="var(--pine)" stroke-width="2.5" stroke-dasharray="4 4"/>` : '';
      const dot = n ? `<circle cx="${z.x}" cy="${z.y}" r="13" fill="var(--lamp)"/><text class="count" x="${z.x}" y="${z.y + 4.5}" text-anchor="middle">${n}</text>`
        : `<circle cx="${z.x}" cy="${z.y}" r="5" fill="var(--muted)" opacity=".5"/>`;
      return `<g>${glow}${ring}${dot}<text x="${z.x}" y="${z.y + 30}" text-anchor="middle">${esc(z.name)}</text></g>`;
    }).join('');
    return `<svg viewBox="0 0 360 290" role="img" aria-label="Схема района: где сейчас гуляют мамы">
      <defs><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
      <rect width="360" height="290" fill="var(--ground)"/>
      <path d="M176 0 C214 30 262 34 360 30 V0 Z" fill="var(--water)"/>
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
      ${house(196, 52, 48, 36)}${house(258, 60, 40, 30)}${house(310, 54, 40, 40)}
      ${zones}
    </svg>`;
  };

  const walkerRow = w => {
    const m = momById(w.mom), z = zoneById(m.zone), joined = S.joined.includes(m.id);
    return `<div class="row">
      <a class="link" href="#mom-${m.id}">${ava(m.name, m.hue)}<span class="grow"><h3>${esc(m.name)} ${okBadge}</h3><p>${esc(z.name)}, вышла ${w.ago} мин назад. ${esc(w.note)}</p></span></a>
      <button class="btn sm ${joined ? 'ghost' : ''}" data-act="join-now" data-id="${m.id}">${joined ? 'Вы идёте' : 'Иду'}</button>
    </div>`;
  };

  const walkItem = w => {
    const going = S.going.includes(w.id) || w.host === 'me';
    const people = (w.going || []).filter(id => id !== 'me').map(momById).filter(Boolean);
    const n = people.length + (going ? 1 : 0);
    return `<div class="walk">
      <time>${esc(w.time)}</time>
      <div>
        <h3>${esc(w.title)}</h3>
        <p>${esc(zoneById(w.zone).name)}, дети ${esc(w.age)}${w.indoor ? '. <span class="tag lamp">В помещении</span>' : ''}</p>
        <div class="meta">
          <span class="stack-ava">${people.slice(0, 4).map(m => ava(m.name, m.hue, 'xs')).join('')}${going ? myAva('xs') : ''}<span class="small muted" style="margin-left:8px;align-self:center">${n} ${plural(n, ['идёт', 'идут', 'идут'])}</span></span>
          ${w.host === 'me' ? '<span class="tag">Вы организатор</span>' : `<button class="btn sm ${going ? 'ghost' : ''}" data-act="go-walk" data-id="${w.id}">${going ? 'Иду' : 'Пойду'}</button>`}
        </div>
      </div>
    </div>`;
  };

  const chatTitle = id => {
    if (id.startsWith('g-')) { const w = allWalks().find(x => 'g-' + x.id === id); return { title: w ? w.title : 'Группа', sub: 'Чат прогулки', hue: 45 }; }
    const m = momById(id); return { title: m ? m.name : 'Мама', sub: m ? `${m.kidNote}, ${zoneById(m.zone).name}` : '', hue: m ? m.hue : 0 };
  };

  const todoItem = it => {
    const done = !!S.done[it.id];
    const title = it.regional && region() ? `${it.title}: ${region()}` : it.title;
    return `<div class="todo ${done ? 'done' : ''}">
      <button class="box" data-act="todo" data-id="${it.id}" aria-pressed="${done}" aria-label="Отметить: ${esc(title)}"><i>${done ? I.check : ''}</i></button>
      <details><summary><span class="t">${esc(title)}</span><p class="where-to">${esc(it.where)}</p></summary>
        <p>${esc(it.text)}</p>${it.link ? '<a href="https://www.gosuslugi.ru/" target="_blank" rel="noopener">Открыть Госуслуги</a>' : ''}
      </details>
    </div>`;
  };

  // ---------- city search ----------
  const cityList = q => {
    const nq = norm(q);
    const row = c => `<button class="city ${S.city && S.city.name === c.name ? 'on' : ''}" data-act="pick-city" data-name="${esc(c.name)}"><b>${esc(c.name)}</b><span>${esc(c.region)}</span></button>`;
    if (!nq) {
      const pop = D.popular.map(n => D.cities.find(c => c.name === n));
      const rest = D.cities.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru'));
      return `<h2 class="sec" style="padding:0 20px">Популярные</h2>${pop.map(row).join('')}<h2 class="sec" style="padding:0 20px">Все города <span>${D.cities.length}</span></h2>${rest.map(row).join('')}
        <p class="hint" style="padding:16px 20px">Нет вашего города? Начните вводить название в поиске, и его можно будет выбрать.</p>`;
    }
    const hits = D.cities.filter(c => norm(c.name).includes(nq) || norm(c.region).includes(nq))
      .sort((a, b) => (norm(b.name).startsWith(nq) - norm(a.name).startsWith(nq)) || a.name.localeCompare(b.name, 'ru'));
    const custom = `<button class="city" data-act="pick-custom" data-name="${esc(q.trim())}"><b>Выбрать «${esc(q.trim())}»</b><span>другой город</span></button>`;
    return hits.length ? hits.map(row).join('') + custom : `<div class="empty"><b>Такого города нет в списке</b>Выберите его вручную: мы покажем мам из вашего города, когда они появятся.</div>${custom}`;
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

  V.welcome = () => `<div class="welcome">
    <div class="art">${welcomeArt()}</div>
    <div class="body">
      <h1>Мама рядом</h1>
      <p>Находите мам с малышами того же возраста в своём дворе и выходите гулять вместе. Работает в любом городе России.</p>
      <div class="btns">
        <a class="btn" href="#city">Начать</a>
        <a class="btn ghost" href="#checklist">Чек-лист для новорождённого без регистрации</a>
      </div>
    </div>
  </div>`;

  V.city = () => `<div class="scr">
    ${S.onboarded ? backBtn('profile') : backBtn('welcome')}
    ${S.onboarded ? '' : steps(1)}
    <div class="head"><div><h1>Ваш город</h1><p>Покажем мам и прогулки рядом с вами.</p></div></div>
    <label for="city-q" class="hint">Поиск по городу или региону</label>
    <input class="input" id="city-q" type="search" placeholder="Например, Тюмень" autocomplete="off" style="margin-top:6px">
    <button class="geo" data-act="geo">${I.locate} Определить по геопозиции</button>
    <div id="geo-msg"></div>
    <div class="city-list" id="city-list">${cityList('')}</div>
  </div>`;

  V.area = () => `<div class="scr">
    ${backBtn('city')}
    ${S.onboarded ? '' : steps(2)}
    <div class="head"><div><h1>Ваш район или ЖК</h1><p>${esc(cityName())}. Так мы найдём мам, которые гуляют там же, где вы.</p></div></div>
    <div class="field"><label for="area">Район, ЖК или микрорайон</label>
      <input id="area" class="input" placeholder="Например, ЖК «Северный» или Заречье" value="${esc(S.area)}" autocomplete="off"></div>
    <p class="hint" id="area-err" hidden style="color:var(--rowan)">Напишите район или ЖК, чтобы мы нашли мам рядом.</p>
    <div class="note">${I.lock}<div>Мы не спрашиваем адрес. Другие мамы видят только район, а во время прогулки — примерную зону: двор, парк или набережную.</div></div>
    <div class="btns"><button class="btn" data-act="area-next">${S.onboarded ? 'Сохранить' : 'Дальше'}</button></div>
  </div>`;

  V.child = () => `<div class="scr">
    ${backBtn('area')}
    ${steps(3)}
    <div class="head"><div><h1>Сколько малышу?</h1><p>Подберём мам с детьми похожего возраста. Если детей несколько, выберите все варианты.</p></div></div>
    <div class="chips" role="group" aria-label="Возраст ребёнка">${D.ages.map(a => `<button class="chip ${S.kids.includes(a) ? 'on' : ''}" data-act="kid" data-v="${a}" aria-pressed="${S.kids.includes(a)}">${a}</button>`).join('')}</div>
    <div class="note">${I.shield}<div>Имя и фото ребёнка мы не спрашиваем и никому не показываем.</div></div>
    <div class="btns"><button class="btn" data-act="go" data-to="about" ${S.kids.length ? '' : 'disabled'}>Дальше</button></div>
  </div>`;

  V.about = () => `<div class="scr">
    ${backBtn('child')}
    ${steps(4)}
    <div class="head"><div><h1>Расскажите о себе</h1><p>Это увидят только проверенные мамы.</p></div></div>
    <div class="field"><label for="name">Как вас зовут</label><input id="name" class="input" value="${esc(S.name)}" autocomplete="given-name" placeholder="Имя"></div>
    <p class="hint" id="name-err" hidden style="color:var(--rowan)">Напишите имя, чтобы мамам было как к вам обратиться.</p>
    <div class="field"><label>Что вам интересно</label><div class="chips">${D.interests.map(a => `<button class="chip ${S.interests.includes(a) ? 'on' : ''}" data-act="interest" data-v="${a}" aria-pressed="${S.interests.includes(a)}">${a}</button>`).join('')}</div></div>
    <div class="field"><label>Когда обычно гуляете</label><div class="chips">${['Утром', 'Днём', 'Вечером'].map(a => `<button class="chip ${S.times.includes(a) ? 'on' : ''}" data-act="time" data-v="${a}" aria-pressed="${S.times.includes(a)}">${a}</button>`).join('')}</div></div>
    <div class="btns"><button class="btn" data-act="about-next">Дальше</button></div>
  </div>`;

  V.verify = () => `<div class="scr">
    ${backBtn('about')}
    ${steps(5)}
    <div class="head"><div><h1>Проверка по видеоселфи</h1><p>Ленту, прогулки и чаты видят только проверенные мамы. Это главное правило безопасности.</p></div></div>
    <div class="selfie ${S.verified ? 'passed' : ''}" id="selfie"><span class="ring"></span>${S.verified ? I.check.replace('width="22" height="22"', '') : I.face}</div>
    <p class="hint" id="selfie-hint" style="text-align:center">${S.verified ? 'Проверка пройдена.' : 'Нужно 3 секунды: посмотрите в камеру и медленно поверните голову.'}</p>
    <div class="btns">${S.verified ? '<button class="btn" data-act="finish">Перейти к мамам рядом</button>' : '<button class="btn" data-act="record" id="rec-btn">Записать видеоселфи</button>'}</div>
    <p class="hint" style="margin-top:14px">Видео смотрит только модератор, после проверки оно удаляется. В прототипе камера не включается.</p>
  </div>`;

  V.home = () => {
    const z = S.walking ? zoneById(S.walking.zone) : null;
    const left = S.walking ? Math.max(1, Math.round((S.walking.until - Date.now()) / 60000)) : 0;
    const walkers = D.walkingNow.filter(w => !S.blocked.includes(w.mom));
    const moms = visibleMoms().sort((a, b) => matches(b) - matches(a));
    const ask = S.meetAsk && momById(S.meetAsk);
    return `<div class="scr">
      <div class="head"><div>
        <button class="where" data-act="go" data-to="area">${I.near}<span><b>${esc(S.area)}</b>, ${esc(cityName())}</span></button>
        <h1>Сейчас гуляют рядом</h1>
      </div></div>
      <div class="map">${mapSvg()}</div>
      <div class="live"><button class="${S.walking ? 'on' : ''}" data-act="${S.walking ? 'stop-walk' : 'start-walk'}"><span class="pulse"></span>${S.walking ? 'Закончить прогулку' : 'Гуляю сейчас'}</button></div>
      <p class="live-note">${S.walking ? `Вы гуляете: ${esc(z.name)}, ещё ${left} мин. Мамы рядом видят только эту зону.` : 'Мамы рядом получат уведомление и смогут подойти.'}</p>
      ${ask ? `<div class="panel lamp"><h3>Как прошла прогулка с ${esc(ask.ins)}?</h3><p>Отметьте встречу. Так мамы видят, что с вами уже гуляли, а мы понимаем, что приложение работает.</p>
        <div class="acts"><button class="btn sm" data-act="met" data-v="yes">Мы встретились</button><button class="btn sm ghost" data-act="met" data-v="no">Не получилось</button></div></div>` : ''}
      <h2 class="sec">Уже на улице <span>${walkers.length} ${plural(walkers.length, ['мама', 'мамы', 'мам'])}</span></h2>
      ${walkers.length ? walkers.map(walkerRow).join('') : '<div class="empty"><b>Сейчас никто не гуляет</b>Нажмите «Гуляю сейчас», и мамы рядом узнают, что вы на улице.</div>'}
      <h2 class="sec">Мамы рядом <span>${S.settings.ageMatch && S.kids.length ? 'сначала с детьми ' + esc(S.kids.join(', ')) : 'все возрасты'}</span></h2>
      <div class="strip">${moms.map(m => `<a class="mom-card" href="#mom-${m.id}">${ava(m.name, m.hue)}<b>${esc(m.name)} ${okBadge}</b><span>${esc(m.kidNote)}</span><span>${esc(zoneById(m.zone).name)}</span></a>`).join('')}</div>
      <div class="panel"><h3>Позовите соседок</h3><p>В районе «${esc(S.area)}» пока ${moms.length} ${plural(moms.length, ['проверенная мама', 'проверенные мамы', 'проверенных мам'])}. Чем больше мам рядом, тем быстрее находится компания для прогулки.</p>
        <button class="btn sm" data-act="invite">Скопировать приглашение</button></div>
    </div>`;
  };

  V.walks = () => {
    const tab = S.walkTab;
    let list = allWalks();
    if (tab === 'mine') list = list.filter(w => S.going.includes(w.id) || w.host === 'me');
    if (tab === 'indoor') list = list.filter(w => w.indoor);
    list.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
    const days = [...new Set(list.map(w => w.day))];
    const body = list.length ? days.map(d => `<p class="day">${dayLabel(d)}</p>${list.filter(w => w.day === d).map(walkItem).join('')}`).join('')
      : `<div class="empty"><b>${tab === 'mine' ? 'Вы пока никуда не записались' : 'Прогулок пока нет'}</b>Создайте свою: мамы рядом с детьми того же возраста получат уведомление.</div>`;
    return `<div class="scr">
      <div class="head"><div><h1>Прогулки</h1><p>${esc(S.area)}, ${esc(cityName())}</p></div><button class="btn sm" data-act="new-walk">${I.plus}Создать</button></div>
      <div class="seg" role="tablist">${[['soon', 'Ближайшие'], ['mine', 'Мои'], ['indoor', 'В тепле']].map(([v, l]) => `<button role="tab" aria-selected="${tab === v}" class="${tab === v ? 'on' : ''}" data-act="wtab" data-v="${v}">${l}</button>`).join('')}</div>
      ${body}
    </div>`;
  };

  V.chats = () => {
    const ids = Object.keys(S.chats).filter(id => !S.blocked.includes(id));
    return `<div class="scr">
      <div class="head"><div><h1>Чаты</h1><p>Договориться о месте и времени прогулки.</p></div></div>
      ${ids.length ? ids.map(id => {
        const c = chatTitle(id), last = S.chats[id][S.chats[id].length - 1], un = S.unread[id];
        const pic = id.startsWith('g-') ? `<span class="ava" style="--ab:var(--lamp-soft);--af:var(--ink)" aria-hidden="true">${I.walks}</span>` : ava(c.title, c.hue);
        return `<div class="row"><a class="link" href="#chat-${id}">${pic}<span class="grow"><h3>${esc(c.title)}${un ? ` <span class="tag">${un}</span>` : ''}</h3><p>${last ? (last.who === 'me' ? 'Вы: ' : '') + esc(last.text) : ''}</p></span><span class="small muted">${last ? esc(last.t) : ''}</span></a></div>`;
      }).join('') : '<div class="empty"><b>Чатов пока нет</b>Напишите маме из ленты «Мамы рядом» или запишитесь на прогулку.</div>'}
    </div>`;
  };

  V.chat = id => {
    if (!S.chats[id]) S.chats[id] = [];
    S.unread[id] = 0; save();
    const c = chatTitle(id), group = id.startsWith('g-');
    const msgs = S.chats[id].map(m => {
      const from = !group || m.who === 'me' ? '' : `<span class="from">${esc((momById(m.who) || {}).name || '')}</span><br>`;
      return `<div class="msg ${m.who === 'me' ? 'me' : ''}">${from}${esc(m.text)}<small>${esc(m.t)}</small></div>`;
    }).join('');
    return `<div class="chat">
      <div class="chat-head">
        <a class="icon-btn" href="#chats" aria-label="Назад к чатам">${I.back}</a>
        ${group ? `<span class="ava" style="--ab:var(--lamp-soft);--af:var(--ink)" aria-hidden="true">${I.walks}</span>` : ava(c.title, c.hue)}
        <div class="grow"><b>${esc(c.title)} ${group ? '' : okBadge}</b><span class="sub">${esc(c.sub)}</span></div>
        ${group ? '' : `<button class="icon-btn" data-act="chat-menu" data-id="${id}" aria-label="Действия">${I.dots}</button>`}
      </div>
      ${S.safetySeen[id] ? '' : `<div class="note" style="margin:12px 14px 0">${I.shield}<div>Первую встречу назначайте днём в людном месте. Не отправляйте адрес и номер квартиры. <button class="back" style="min-height:0;padding:4px 0" data-act="safety-ok" data-id="${id}">Понятно</button></div></div>`}
      <div class="msgs" id="msgs">${msgs || '<p class="empty">Напишите первой: например, когда вы обычно гуляете.</p>'}</div>
      <form class="send" data-form="send" data-id="${id}"><label for="msg" class="hint" hidden>Сообщение</label><input class="input" id="msg" placeholder="Сообщение" autocomplete="off"><button aria-label="Отправить">${I.send}</button></form>
    </div>`;
  };

  V.checklist = () => {
    const all = D.checklist.flatMap(g => g.items), d = all.filter(i => S.done[i.id]).length;
    return `<div class="scr">
      ${S.onboarded ? '' : backBtn('welcome')}
      <div class="head"><div><h1>Первые 30 дней</h1><p>Документы, выплаты и врачи после роддома${region() ? `. Регион: ${esc(region())}` : ''}.</p></div></div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${d}"><i style="width:${Math.round(d / all.length * 100)}%"></i></div>
      <p class="small muted" style="margin:0">Сделано ${d} из ${all.length}</p>
      ${D.checklist.map(g => `<h2 class="sec">${esc(g.group)}</h2>${g.items.map(todoItem).join('')}`).join('')}
      <p class="hint" style="margin-top:16px">Тексты прототипа перед запуском проверяет юрист: сроки и правила выплат меняются.</p>
      ${S.onboarded ? '' : `<div class="panel"><h3>Ищете компанию для прогулок?</h3><p>Найдём мам с малышами того же возраста в вашем районе.</p><a class="btn sm" href="#city">Начать</a></div>`}
    </div>`;
  };

  V.profile = () => `<div class="scr">
    <div class="me">${myAva('lg')}<div><h1>${esc(S.name)} ${okBadge}</h1><p>${esc(S.kids.join(', '))}<br>${esc(S.area)}, ${esc(cityName())}</p></div></div>
    <div class="note">${I.shield}<div>Профиль проверен. Значок проверки видят другие мамы.</div></div>
    <h2 class="sec">Интересы</h2>
    <div class="chips">${S.interests.length ? S.interests.map(a => `<span class="chip on">${esc(a)}</span>`).join('') : '<span class="muted">Не выбраны</span>'}</div>
    <h2 class="sec">Приватность</h2>
    ${[['visible', 'Показывать меня в «Мамы рядом»', 'Если выключить, вас найдут только по прогулкам'],
      ['notify', 'Сообщать, когда кто-то гуляет рядом', 'Не чаще трёх раз в день'],
      ['ageMatch', 'Сначала мамы с детьми моего возраста', 'Остальных тоже видно, но ниже']].map(([k, t, s]) => `
      <div class="toggle"><span>${t}<small>${s}</small></span><button class="switch" role="switch" aria-checked="${S.settings[k]}" aria-label="${t}" data-act="setting" data-k="${k}"></button></div>`).join('')}
    <h2 class="sec">Безопасность</h2>
    <div class="row"><span class="grow"><h3>Правила сообщества</h3><p>Что можно и чего нельзя в приложении</p></span><button class="btn sm ghost" data-act="rules">Открыть</button></div>
    <div class="row"><span class="grow"><h3>Заблокированные</h3><p>${S.blocked.length ? S.blocked.map(id => esc(momById(id).name)).join(', ') : 'Никого'}</p></span>${S.blocked.length ? '<button class="btn sm ghost" data-act="unblock">Разблокировать</button>' : ''}</div>
    <h2 class="sec">Город и район</h2>
    <div class="row"><span class="grow"><h3>${esc(cityName())}</h3><p>${esc(S.area)}</p></span><a class="btn sm ghost" href="#city">Сменить</a></div>
    <h2 class="sec">Скоро в приложении</h2>
    <div class="soon">${D.soon.map(s => `<div><b>${esc(s.title)}</b><span>${esc(s.text)}</span></div>`).join('')}</div>
    <button class="textlink" data-act="reset">Сбросить прототип</button>
  </div>`;

  V.mom = id => {
    const m = momById(id);
    if (!m) return V.home();
    const common = m.interests.filter(i => S.interests.includes(i));
    return `<div class="scr">
      <a class="back" href="#home">${I.back}Назад</a>
      <div class="mom-hero">${ava(m.name, m.hue, 'lg')}<h1>${esc(m.name)} ${okBadge}</h1><p class="muted" style="margin:0">${esc(m.kidNote)}, обычно гуляет: ${esc(zoneById(m.zone).name)}</p></div>
      <div class="facts"><div><b>${m.walks}</b><span>${plural(m.walks, ['прогулка', 'прогулки', 'прогулок'])}</span></div><div><b>${esc(m.since)}</b><span>в приложении</span></div><div><b>${esc(m.kid)}</b><span>ребёнку</span></div></div>
      <p>${esc(m.about)}</p>
      <div class="chips">${m.interests.map(i => `<span class="chip ${common.includes(i) ? 'on' : ''}">${esc(i)}</span>`).join('')}</div>
      ${common.length ? `<p class="hint" style="margin-top:8px">Общее с вами: ${esc(common.join(', ').toLowerCase())}</p>` : ''}
      <div class="btns"><button class="btn" data-act="invite-walk" data-id="${m.id}">Позвать гулять</button><a class="btn ghost" href="#chat-${m.id}">Написать</a></div>
      <button class="textlink" data-act="report" data-id="${m.id}">Пожаловаться или заблокировать</button>
    </div>`;
  };

  // ---------- render & routing ----------
  const OPEN = ['welcome', 'city', 'area', 'child', 'about', 'verify', 'checklist'];
  const TABS = [['home', 'Рядом', I.near], ['walks', 'Прогулки', I.walks], ['chats', 'Чаты', I.chats], ['checklist', '30 дней', I.list], ['profile', 'Профиль', I.user]];

  const render = () => {
    const i = current.indexOf('-');
    const base = i > 0 ? current.slice(0, i) : current, id = i > 0 ? current.slice(i + 1) : '';
    sheetRoot.innerHTML = '';
    view.innerHTML = (V[base] || V.home)(id);
    const showTabs = S.onboarded && ['home', 'walks', 'chats', 'checklist', 'profile', 'mom'].includes(base);
    tabbar.hidden = !showTabs;
    const unread = Object.values(S.unread).some(n => n > 0);
    tabbar.innerHTML = TABS.map(([k, l, ic]) => `<a class="tab ${base === k ? 'on' : ''}" href="#${k}" ${base === k ? 'aria-current="page"' : ''}>${ic}${l}${k === 'chats' && unread ? '<i class="dot"></i>' : ''}</a>`).join('');
    document.querySelectorAll('.guide nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + current));
    view.scrollTop = 0;
    if (base === 'chat') view.scrollTop = view.scrollHeight;
  };

  const route = () => {
    let name = location.hash.slice(1);
    if (!name) name = S.onboarded ? 'home' : 'welcome';
    const base = name.split('-')[0];
    if (!S.onboarded && !OPEN.includes(base)) demoFill();
    if (['area', 'child', 'about', 'verify'].includes(base) && !S.city) name = 'city';
    current = name;
    render();
  };
  const go = to => { if (location.hash === '#' + to) route(); else location.hash = to; };

  // ---------- sheet & toast ----------
  const openSheet = html => {
    sheetRoot.innerHTML = `<div class="backdrop" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    sheetRoot.querySelector('.sheet button, .sheet input')?.focus();
  };
  const closeSheet = () => { sheetRoot.innerHTML = ''; };
  let toastTimer;
  const toast = (text, action) => {
    clearTimeout(toastTimer);
    toastRoot.innerHTML = `<div class="toast" role="status"><span class="grow">${esc(text)}</span>${action ? `<button data-act="toast-go" data-to="${action.to}">${esc(action.label)}</button>` : ''}</div>`;
    toastTimer = setTimeout(() => { toastRoot.innerHTML = ''; }, action ? 6000 : 3200);
  };
  const chipRow = (key, opts, cur) => `<div class="chips">${opts.map(([v, l]) => `<button class="chip ${cur === v ? 'on' : ''}" data-act="draft" data-k="${key}" data-v="${v}" aria-pressed="${cur === v}">${esc(l)}</button>`).join('')}</div>`;
  const addMsg = (id, who, text) => { (S.chats[id] = S.chats[id] || []).push({ who, text, t: hhmm(now()) }); };
  const replies = {
    anya: 'Отлично, я у пруда на лавочке, с зелёной коляской.', katya: 'Давай! Мы на площадке у второго корпуса.',
    marina: 'Ура, я как раз никого тут не знаю. Договорились!', lilia: 'Мы у моста, двойную коляску видно издалека.',
    olya: 'С радостью, только мы после сна, ближе к пяти.', sveta: 'Могу в обед, давай в 13:00?', dina: 'Мы ненадолго, но приходи!'
  };

  // ---------- sheets ----------
  const walkSheet = () => {
    const ages = S.kids.length ? S.kids : D.ages;
    openSheet(`<h2>Гуляю сейчас</h2><p>Мамы рядом с детьми похожего возраста получат уведомление. Точное место никто не увидит.</p>
      <div class="field"><label>Где вы</label>${chipRow('zone', D.zones.map(z => [z.id, z.name]), draft.zone)}</div>
      <div class="field"><label>Сколько ещё гуляете</label>${chipRow('min', [['30', '30 минут'], ['60', '1 час'], ['120', '2 часа']], draft.min)}</div>
      <div class="field"><label for="walk-note">Пара слов, если хотите</label><input id="walk-note" class="input" placeholder="Например, иду к горке" value="${esc(draft.note || '')}"></div>
      <p class="hint">Уведомление получат мамы с детьми ${esc(ages.join(', '))}.</p>
      <div class="btns"><button class="btn lamp" data-act="confirm-walk">Начать прогулку</button></div>`);
  };
  const newWalkSheet = () => {
    openSheet(`<h2>Новая прогулка</h2><p>Мамы рядом с детьми выбранного возраста получат приглашение.</p>
      <div class="field"><label for="nw-title">Название</label><input id="nw-title" class="input" placeholder="Например, круг вокруг пруда" value="${esc(draft.title || '')}"></div>
      <div class="field"><label>Когда</label>${chipRow('day', [0, 1, 2, 3].map(d => [String(d), dayLabel(d).split(',')[0]]), draft.day)}</div>
      <div class="field"><label for="nw-time">Время</label><input id="nw-time" type="time" class="input" value="${esc(draft.time || '11:00')}"></div>
      <div class="field"><label>Где</label>${chipRow('zone', D.zones.map(z => [z.id, z.name]), draft.zone)}</div>
      <div class="field"><label>Для кого</label>${chipRow('age', D.ages.map(a => [a, a]), draft.age)}</div>
      <label class="toggle" style="border:0"><span>В помещении<small>Игровая, кафе с детской зоной</small></span><button class="switch" role="switch" aria-checked="${!!draft.indoor}" data-act="draft-indoor" aria-label="В помещении"></button></label>
      <div class="btns"><button class="btn" data-act="create-walk">Создать прогулку</button></div>`);
  };
  const keepInputs = () => {
    const n = document.getElementById('walk-note'); if (n) draft.note = n.value;
    const t = document.getElementById('nw-title'); if (t) draft.title = t.value;
    const tm = document.getElementById('nw-time'); if (tm) draft.time = tm.value;
  };

  // ---------- actions ----------
  const A = {
    'go': el => go(el.dataset.to),
    'toast-go': el => { toastRoot.innerHTML = ''; go(el.dataset.to); },
    'close-sheet': () => closeSheet(),
    'reset': () => {
      timers.forEach(clearTimeout); timers.length = 0;
      S = fresh(); save(); draft = {}; closeSheet(); toastRoot.innerHTML = '';
      if (location.hash === '#welcome') route(); else location.hash = 'welcome';
    },
    'pick-city': el => {
      S.city = D.cities.find(c => c.name === el.dataset.name); save();
      go('area');
    },
    'pick-custom': el => {
      const name = el.dataset.name; if (!name) return;
      S.city = { name, region: '', custom: true }; save();
      go('area');
    },
    'geo': () => {
      const out = document.getElementById('geo-msg');
      const fail = () => { out.innerHTML = '<p class="hint">Не получилось определить. Выберите город из списка или найдите его в поиске.</p>'; };
      try {
        if (!navigator.geolocation) return fail();
        out.innerHTML = '<p class="hint">Определяем…</p>';
        navigator.geolocation.getCurrentPosition(p => {
          const { city, km } = nearestCity(p.coords.latitude, p.coords.longitude);
          out.innerHTML = `<div class="note">${I.near}<div>Похоже, вы ${km > 40 ? 'недалеко от города' : 'в городе'} ${esc(city.name)}. <button class="back" style="min-height:0;padding:4px 0" data-act="pick-city" data-name="${esc(city.name)}">Выбрать</button></div></div>`;
        }, fail, { timeout: 8000, maximumAge: 600000 });
      } catch (e) { fail(); }
    },
    'area-next': () => {
      const v = document.getElementById('area').value.trim();
      if (!v) { document.getElementById('area-err').hidden = false; return; }
      S.area = v; save();
      if (S.onboarded) { toast('Район сохранён'); go('home'); } else go('child');
    },
    'kid': el => { const v = el.dataset.v; S.kids = S.kids.includes(v) ? S.kids.filter(x => x !== v) : S.kids.concat(v); save(); render(); },
    'interest': el => { const v = el.dataset.v; S.interests = S.interests.includes(v) ? S.interests.filter(x => x !== v) : S.interests.concat(v); el.classList.toggle('on'); el.setAttribute('aria-pressed', S.interests.includes(v)); save(); },
    'time': el => { const v = el.dataset.v; S.times = S.times.includes(v) ? S.times.filter(x => x !== v) : S.times.concat(v); el.classList.toggle('on'); el.setAttribute('aria-pressed', S.times.includes(v)); save(); },
    'about-next': () => {
      const v = document.getElementById('name').value.trim();
      if (!v) { document.getElementById('name-err').hidden = false; return; }
      S.name = v; save(); go('verify');
    },
    'record': el => {
      const box = document.getElementById('selfie'), hint = document.getElementById('selfie-hint');
      el.disabled = true; el.textContent = 'Записываем…';
      box.classList.add('rec'); hint.textContent = 'Медленно поверните голову влево и вправо.';
      later(3000, () => {
        S.verified = true; save();
        if (current === 'verify') {
          render();
          document.getElementById('selfie-hint').textContent = 'Готово. Обычно видео смотрит модератор, в прототипе проверка проходит сразу.';
        }
      });
    },
    'finish': () => { S.onboarded = true; save(); go('home'); toast('Добро пожаловать! Вот кто гуляет рядом.'); },
    'start-walk': () => { draft = { zone: draft.zone || 'park', min: draft.min || '60', note: draft.note || '' }; walkSheet(); },
    'draft': el => {
      keepInputs(); draft[el.dataset.k] = el.dataset.v;
      el.parentElement.querySelectorAll('.chip').forEach(c => { const on = c === el; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    },
    'draft-indoor': el => { draft.indoor = !draft.indoor; el.setAttribute('aria-checked', draft.indoor); },
    'confirm-walk': () => {
      keepInputs();
      S.walking = { zone: draft.zone, until: Date.now() + Number(draft.min) * 60000, note: draft.note };
      S.answered = false; save(); closeSheet(); render();
      const n = visibleMoms().filter(matches).length;
      toast(`Вы гуляете. Уведомили ${n} ${plural(n, ['маму', 'мамы', 'мам'])} рядом.`);
      later(4500, () => {
        if (!S.walking || S.blocked.includes('anya')) return;
        addMsg('anya', 'anya', `Я тоже на улице! ${zoneById(S.walking.zone).name}, подойду минут через десять?`);
        S.unread.anya = (S.unread.anya || 0) + 1; S.answered = true; save();
        if (current === 'home' && !sheetRoot.innerHTML) render();
        toast('Аня откликнулась на вашу прогулку', { to: 'chat-anya', label: 'Ответить' });
      });
    },
    'stop-walk': () => {
      S.walking = null; if (S.answered) S.meetAsk = 'anya'; save(); render();
      toast('Прогулка закончена. Мамы больше не видят вашу зону.');
    },
    'met': el => {
      const id = S.meetAsk, m = momById(id); S.meetAsk = null;
      if (el.dataset.v === 'yes') {
        const w = { id: 'm' + Date.now(), day: 1, time: '11:00', title: `Снова гуляем с ${m.ins}`, zone: m.zone, host: 'me', age: m.kid, going: ['me', m.id] };
        S.myWalks.push(w); S.going.push(w.id);
        addMsg(id, 'me', 'Было здорово! Давай завтра в 11:00 снова?');
        save(); render();
        toast('Отметили встречу и позвали её завтра в 11:00', { to: 'walks', label: 'Прогулки' });
      } else { save(); render(); toast('Спасибо, учтём. В следующий раз получится.'); }
    },
    'join-now': el => {
      const id = el.dataset.id, m = momById(id);
      if (S.joined.includes(id)) { S.joined = S.joined.filter(x => x !== id); save(); render(); return; }
      S.joined.push(id); addMsg(id, 'me', 'Иду к вам, буду минут через 10!'); save(); render();
      toast(`Написали ${m.dat}, что вы идёте`, { to: 'chat-' + id, label: 'Чат' });
      later(2500, () => { addMsg(id, id, replies[id]); S.unread[id] = (S.unread[id] || 0) + 1; save(); if (current === 'home' && !sheetRoot.innerHTML) render(); });
      later(9000, () => { if (!S.meetAsk) { S.meetAsk = id; save(); if (current === 'home' && !sheetRoot.innerHTML) render(); } });
    },
    'invite': () => {
      const text = `Привет! Я гуляю с малышом в районе «${S.area}» через «Мама рядом». Присоединяйся, будем гулять вместе: https://example.com/invite`;
      try {
        navigator.clipboard.writeText(text).then(() => toast('Приглашение скопировано. Отправьте его в чат дома.'), () => openSheet(`<h2>Скопируйте приглашение</h2><p>Браузер не дал скопировать автоматически.</p><textarea class="input" readonly>${esc(text)}</textarea>`));
      } catch (e) { openSheet(`<h2>Скопируйте приглашение</h2><textarea class="input" readonly>${esc(text)}</textarea>`); }
    },
    'wtab': el => { S.walkTab = el.dataset.v; save(); render(); },
    'go-walk': el => {
      const id = el.dataset.id, w = allWalks().find(x => x.id === id);
      if (S.going.includes(id)) { S.going = S.going.filter(x => x !== id); toast('Вы больше не идёте на эту прогулку'); }
      else {
        S.going.push(id);
        const gid = 'g-' + id;
        if (!S.chats[gid]) S.chats[gid] = [];
        addMsg(gid, 'me', 'Всем привет, я тоже приду!');
        toast(`Записали: ${dayLabel(w.day).toLowerCase()} в ${w.time}`, { to: 'chat-' + gid, label: 'Чат прогулки' });
      }
      save(); render();
    },
    'new-walk': () => { draft = { day: '1', time: '11:00', zone: 'park', age: S.kids[0] || D.ages[2], title: '', indoor: false }; newWalkSheet(); },
    'create-walk': () => {
      keepInputs();
      const w = { id: 'm' + Date.now(), day: Number(draft.day), time: draft.time || '11:00', title: (draft.title || '').trim() || 'Прогулка с колясками', zone: draft.zone, host: 'me', age: draft.age, going: ['me'], indoor: !!draft.indoor };
      S.myWalks.push(w); S.going.push(w.id); S.walkTab = 'mine'; save(); closeSheet(); render();
      toast(`Прогулка создана. Мамы с детьми ${w.age} получат приглашение.`);
    },
    'safety-ok': el => { S.safetySeen[el.dataset.id] = true; save(); render(); },
    'chat-menu': el => {
      const id = el.dataset.id;
      openSheet(`<h2>${esc(momById(id).name)}</h2><div class="btns"><a class="btn ghost" href="#mom-${id}">Открыть профиль</a><button class="btn danger" data-act="report" data-id="${id}">Пожаловаться или заблокировать</button></div>`);
    },
    'report': el => {
      const m = momById(el.dataset.id); draft = { reason: '', block: true, who: m.id };
      openSheet(`<h2>Жалоба на ${esc(m.acc)}</h2><p>Модератор разберётся в течение суток. ${esc(m.name)} не узнает, кто пожаловался.</p>
        <div class="field"><label>Что случилось</label>${chipRow('reason', D.reportReasons.map(r => [r, r]), '')}</div>
        <div class="toggle" style="border:0"><span>Заблокировать<small>Она перестанет видеть вас и не сможет писать</small></span><button class="switch" role="switch" aria-checked="true" data-act="draft-block" aria-label="Заблокировать"></button></div>
        <p class="hint" id="rep-err" hidden style="color:var(--rowan)">Выберите причину жалобы.</p>
        <div class="btns"><button class="btn danger" data-act="send-report">Отправить жалобу</button></div>`);
    },
    'draft-block': el => { draft.block = !draft.block; el.setAttribute('aria-checked', draft.block); },
    'send-report': () => {
      if (!draft.reason) { document.getElementById('rep-err').hidden = false; return; }
      if (draft.block && !S.blocked.includes(draft.who)) S.blocked.push(draft.who);
      S.joined = S.joined.filter(x => x !== draft.who);
      if (S.meetAsk === draft.who) S.meetAsk = null;
      save(); closeSheet(); go('home');
      toast(draft.block ? 'Жалоба отправлена, пользователь заблокирован' : 'Жалоба отправлена. Модератор разберётся в течение суток.');
    },
    'unblock': () => { S.blocked = []; save(); render(); toast('Все разблокированы'); },
    'invite-walk': el => {
      const m = momById(el.dataset.id);
      openSheet(`<h2>Позвать ${esc(m.acc)} гулять</h2><p>Отправим приглашение в чат, дальше договоритесь о месте.</p>
        <div class="btns">${['Сейчас, я уже на улице', 'Сегодня вечером', 'Завтра утром'].map(t => `<button class="btn ghost" data-act="send-invite" data-id="${m.id}" data-v="${t}">${t}</button>`).join('')}</div>`);
    },
    'send-invite': el => {
      const id = el.dataset.id;
      addMsg(id, 'me', `Привет! Пойдём гулять: ${el.dataset.v.toLowerCase()}?`); save();
      later(2000, () => { addMsg(id, id, replies[id]); save(); if (current === 'chat-' + id) render(); });
      go('chat-' + id);
    },
    'todo': el => { const id = el.dataset.id; S.done[id] = !S.done[id]; save(); const y = view.scrollTop; render(); view.scrollTop = y; },
    'setting': el => { const k = el.dataset.k; S.settings[k] = !S.settings[k]; el.setAttribute('aria-checked', S.settings[k]); save(); },
    'rules': () => openSheet(`<h2>Правила сообщества</h2><p>Коротко о том, что делает приложение безопасным.</p>
      <div class="row"><span class="grow"><h3>Только проверенные мамы</h3><p>Каждый профиль проходит видеопроверку.</p></span></div>
      <div class="row"><span class="grow"><h3>Никаких адресов</h3><p>Мы показываем только зону: двор, парк, набережную.</p></span></div>
      <div class="row"><span class="grow"><h3>Без рекламы и продаж</h3><p>Профили, которые продают или собирают деньги, блокируются.</p></span></div>
      <div class="row"><span class="grow"><h3>Первая встреча днём</h3><p>В людном месте, пока вы не узнали друг друга.</p></span></div>
      <div class="btns"><button class="btn" data-act="close-sheet">Понятно</button></div>`),
    'send-check': el => { closeSheet(); doSend(el.dataset.id, true); },
    'edit-msg': () => { closeSheet(); document.getElementById('msg')?.focus(); }
  };

  const ADDRESS = /(кв\.|квартир|подъезд|этаж|домофон|\bдом\s*\d)/i;
  const doSend = (id, force) => {
    const input = document.getElementById('msg'); const text = input.value.trim();
    if (!text) return;
    if (!force && ADDRESS.test(text)) {
      openSheet(`<h2>Похоже, это адрес</h2><p>Советуем не отправлять адрес и номер квартиры до личной встречи. Договоритесь о месте во дворе или в парке.</p>
        <div class="btns"><button class="btn" data-act="edit-msg">Изменить сообщение</button><button class="btn ghost" data-act="send-check" data-id="${id}">Всё равно отправить</button></div>`);
      return;
    }
    addMsg(id, 'me', text); save(); render();
    const group = id.startsWith('g-');
    const who = group ? ((allWalks().find(w => 'g-' + w.id === id) || {}).host || 'anya') : id;
    if (momById(who)) later(1800, () => { addMsg(id, who, group ? 'Отлично, ждём!' : 'Договорились!'); save(); if (current === 'chat-' + id) render(); });
  };

  // ---------- events ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !A[el.dataset.act]) return;
    e.preventDefault();
    A[el.dataset.act](el, e);
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'city-q') document.getElementById('city-list').innerHTML = cityList(e.target.value);
  });
  document.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.dataset.form === 'send') doSend(e.target.dataset.id, false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetRoot.innerHTML) closeSheet(); });
  window.addEventListener('hashchange', route);

  // status bar clock and walk expiry
  const clock = document.getElementById('clock');
  const tick = () => {
    clock.textContent = hhmm(now());
    if (S.walking && Date.now() > S.walking.until) { S.walking = null; if (S.answered) S.meetAsk = 'anya'; save(); if (current === 'home') render(); }
  };
  tick(); setInterval(tick, 30000);
  route();
}
