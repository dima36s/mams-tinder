// Общие правила прототипа и сервера (js/rules.js): одно правило — два места проверки.
import { expect, test } from 'bun:test';
import { loadRules } from '../src/rules';

const R = await loadRules();

test('a phone is 10 digits after +7, mobile only', () => {
  expect(R.normPhone('+7 (912) 345-67-89')).toBe('9123456789');
  expect(R.normPhone('89123456789')).toBe('9123456789');
  expect(R.validPhone('+7 912 345 67 89')).toBe(true);
  expect(R.validPhone('+7 495 345 67 89')).toBe(false);
  expect(R.validPhone('12345')).toBe(false);
  expect(R.validPhone(undefined)).toBe(false);
});

test('links, contacts and phone numbers are unsafe text', () => {
  for (const t of ['пишите в t.me/anya', 'https://x.ru', 'мой @anya_k', 'сайт mama.ru', '8 912 345 67 89']) expect(R.unsafeText(t)).toBe(true);
  for (const t of ['Вязание', 'Бассейн по средам', 'Гуляем в 11:00', 'Двойняшки 2024']) expect(R.unsafeText(t)).toBe(false);
});

test('a meeting detail has no address, house number, link or phone', () => {
  expect(R.detailBad('у главного входа')).toBe(false);
  expect(R.detailBad('')).toBe(false);
  for (const t of ['ул. Ленина 5', 'дом 12', 'кв. 4', 'подъезд 2', '12/3', 'https://x.ru']) expect(R.detailBad(t)).toBe(true);
});

test('a chat message that names a flat or an entrance looks like an address', () => {
  expect(R.ADDRESS.test('Мы в кв. 12, третий подъезд')).toBe(true);
  expect(R.ADDRESS.test('Встречаемся у фонтана')).toBe(false);
});

test('the child\'s age range is counted from the month and year of birth', () => {
  const now = new Date(2026, 11, 21);
  expect(R.ageMonths({ m: 4, y: 2026 }, now)).toBe(8);
  expect(R.rangeOf(R.ageMonths({ m: 4, y: 2026 }, now))).toBe('6–12 мес');
  expect(R.rangeOf(0)).toBe('0–3 мес');
  expect(R.rangeOf(30)).toBe('2–3 года');
  expect(R.AGES).toHaveLength(5);
});

test('standard interests and time slots are one list for both', () => {
  expect(R.INTERESTS).toContain('Долгие прогулки');
  expect(R.TIMES).toEqual(['Утром', 'Днём', 'Вечером']);
  expect(R.OWN_MAX).toBe(5);
  expect(R.OWN_LEN).toBe(50);
});

// Names come from verification and are used in phrases like «Позвать Аню гулять», «с Аней», «к Ане».
test('a woman\'s first name is declined: genitive, dative, accusative, instrumental', () => {
  const c = (n: string) => { const x = R.cases(n); return [x.gen, x.dat, x.acc, x.ins]; };
  expect(c('Аня')).toEqual(['Ани', 'Ане', 'Аню', 'Аней']);
  expect(c('Анна')).toEqual(['Анны', 'Анне', 'Анну', 'Анной']);
  expect(c('Ольга')).toEqual(['Ольги', 'Ольге', 'Ольгу', 'Ольгой']);
  expect(c('Маша')).toEqual(['Маши', 'Маше', 'Машу', 'Машей']);
  expect(c('Мария')).toEqual(['Марии', 'Марии', 'Марию', 'Марией']);
  expect(c('Наталья')).toEqual(['Натальи', 'Наталье', 'Наталью', 'Натальей']);
  expect(c('Любовь')).toEqual(['Любови', 'Любови', 'Любовь', 'Любовью']);
  expect(c('Айгуль')).toEqual(['Айгули', 'Айгули', 'Айгуль', 'Айгулью']);
  expect(c('Ирина')).toEqual(['Ирины', 'Ирине', 'Ирину', 'Ириной']);
  expect(c('Лиза')).toEqual(['Лизы', 'Лизе', 'Лизу', 'Лизой']);
  // Names that do not decline stay as they are.
  expect(c('Кармен')).toEqual(['Кармен', 'Кармен', 'Кармен', 'Кармен']);
  expect(c('Мари')).toEqual(['Мари', 'Мари', 'Мари', 'Мари']);
  expect(R.cases('Аня').name).toBe('Аня');
});
