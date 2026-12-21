// Отправка кода из SMS. Договора с SMS-сервисом пока нет: в режиме разработки код возвращается в ответе API,
// без режима разработки отправить нельзя. Настоящий сервис подключается здесь, интерфейс не меняется.
export type Sms = { available: boolean; send(phone: string, text: string): Promise<void> };

export const devSms: Sms = { available: true, async send() { /* код уходит в ответе API, а не в журнал */ } };
export const noSms: Sms = { available: false, async send() { throw new Error('sms_unavailable'); } };
