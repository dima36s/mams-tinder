// MommyFlow — общие правила прототипа и сервера. Сервер читает этот же файл (server/src/rules.ts),
// поэтому проверка в приложении и на сервере одна и та же: сервер не доверяет приложению, но и не расходится с ним.
globalThis.MR_RULES = (() => {
  // Возраст ребёнка: другим мамам виден только диапазон. Хранится месяц и год рождения, диапазон считается на сегодня.
  const AGES = ['0–3 мес', '3–6 мес', '6–12 мес', '1–2 года', '2–3 года'];
  const ageMonths = (c, now = new Date()) => (now.getFullYear() - c.y) * 12 + (now.getMonth() + 1 - c.m);
  const rangeOf = n => n < 3 ? AGES[0] : n < 6 ? AGES[1] : n < 12 ? AGES[2] : n < 24 ? AGES[3] : AGES[4];

  const INTERESTS = ['Долгие прогулки', 'Кофе с собой', 'Слинг', 'Спорт с коляской', 'Книги', 'Развивашки',
    'Йога после родов', 'Готовка', 'Фото', 'Работа в декрете', 'Двойняшки', 'Особые дети'];
  const TIMES = ['Утром', 'Днём', 'Вечером'];
  const REPORT_REASONS = ['Ведёт себя грубо', 'Подозреваю, что это не мама', 'Просит деньги или рекламирует',
    'Спрашивает адрес или личные данные', 'Другое'];
  // «Гуляю сейчас»: сколько минут ещё, и заметка «что вы делаете».
  const WALK_MIN = 10, WALK_MAX = 240, NOTE_LEN = 80;
  // Свои интересы: до пяти, до 50 символов, без ссылок и номеров телефонов (их увидят другие мамы).
  const OWN_MAX = 5, OWN_LEN = 50;
  const ABOUT_LEN = 300;
  // Уточнение места встречи: ориентир до 60 символов. Название прогулки — до 60. Своё место района — до 40, у мамы до трёх.
  const DETAIL_LEN = 60, TITLE_LEN = 60, PLACE_LEN = 40, PLACES_MAX = 3;

  // Мобильный номер России: 10 цифр после +7, первая — 9.
  const normPhone = v => { let d = String(v || '').replace(/\D/g, ''); if (d.length === 11 && /^[78]/.test(d)) d = d.slice(1); return d; };
  const validPhone = v => /^9\d{9}$/.test(normPhone(v));

  const ikey = t => String(t).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  // Ссылки, @-контакты, адреса сайтов и номера телефонов (семь цифр и больше).
  const UNSAFE = /(https?:|www\.|t\.me|@[a-z0-9_]|[a-zа-я0-9-]+\.(ru|рф|com|net|org|me|su|io|info|рус|online|site)(?![a-zа-я0-9]))/i;
  const unsafeText = t => UNSAFE.test(t) || (String(t).match(/\d/g) || []).length >= 7;
  // Адрес в названии места или в уточнении: улица, дом, квартира, подъезд, «12/3».
  const PLACE_ADDR = /(^|[^а-яё])(ул\.|улиц|просп|пр-т|переул|пер\.|шоссе|бульв|б-р|д\.\s*\d|дом\s*\d|кв\.|квартир|подъезд|корп|стр\.\s*\d|строени|этаж)|\d+\s*[а-яё]?\s*[\/,]\s*\d/i;
  const detailBad = t => !!t && (unsafeText(t) || PLACE_ADDR.test(t));
  // Сообщение в чате, похожее на адрес: квартира, подъезд, этаж, домофон, «дом 5».
  const ADDRESS = /(кв\.|квартир|подъезд|этаж|домофон|\bдом\s*\d)/i;

  // Улица и дом из адресов района: одна улица пишется по-разному («улица Ломоносова», «Ломоносова»), дом — «22 корпус 1» = «22к1».
  const streetKey = n => String(n).toLowerCase().replace(/ё/g, 'е').replace(/(^|\s)(улица|ул\.?)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  const houseKey = h => String(h).toLowerCase().replace(/ё/g, 'е').replace(/корпус/g, 'к').replace(/строение/g, 'с').replace(/[\s.]/g, '');

  // Падежи женского имени для фраз «Позвать Аню», «с Аней», «к Ане», «у Ани». Имя приходит из подтверждения.
  // -ия: Мария → Марии, Марии, Марию, Марией; -я: Аня → Ани, Ане, Аню, Аней; -а: Анна → Анны, Ольга → Ольги, Маша → Машей;
  // -ь: Любовь → Любови, Любовью. Остальные (Кармен, Мари) не склоняются.
  const cases = name => {
    const n = String(name || '').trim(), base = n.slice(0, -1), end = n.slice(-1);
    const same = { name: n, gen: n, dat: n, acc: n, ins: n };
    if (n.length < 2) return same;
    if (/ия$/.test(n)) return { name: n, gen: base + 'и', dat: base + 'и', acc: base + 'ю', ins: base + 'ей' };
    if (end === 'я') return { name: n, gen: base + 'и', dat: base + 'е', acc: base + 'ю', ins: base + 'ей' };
    if (end === 'а') {
      const soft = /[гкхжчшщ]$/.test(base), hush = /[жчшщц]$/.test(base);
      return { name: n, gen: base + (soft ? 'и' : 'ы'), dat: base + 'е', acc: base + 'у', ins: base + (hush ? 'ей' : 'ой') };
    }
    if (end === 'ь') return { name: n, gen: base + 'и', dat: base + 'и', acc: n, ins: n + 'ю' };
    return same;
  };

  return { AGES, ageMonths, rangeOf, INTERESTS, TIMES, REPORT_REASONS, WALK_MIN, WALK_MAX, NOTE_LEN, OWN_MAX, OWN_LEN, ABOUT_LEN, DETAIL_LEN, TITLE_LEN, PLACE_LEN, PLACES_MAX, streetKey, houseKey, normPhone, validPhone,
    ikey, UNSAFE, unsafeText, PLACE_ADDR, detailBad, ADDRESS, cases };
})();
