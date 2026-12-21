// Ограничения частоты в памяти процесса: сколько раз за окно. Ключи — без персональных данных в журналах;
// адрес IP живёт только здесь и исчезает с окном. На нескольких серверах лимиты нужно перенести в общее хранилище.
export class Limits {
  private hits = new Map<string, number[]>();
  constructor(private now: () => Date) {}

  // true — можно; false — слишком часто. Записывает попытку, только если она разрешена.
  take(key: string, limit: number, windowMs: number): boolean {
    const t = this.now().getTime(), from = t - windowMs;
    const list = (this.hits.get(key) ?? []).filter(x => x > from);
    if (list.length >= limit) { this.hits.set(key, list); return false; }
    list.push(t); this.hits.set(key, list);
    if (this.hits.size > 50_000) this.sweep(from);
    return true;
  }

  private sweep(from: number) {
    for (const [k, v] of this.hits) if (!v.some(x => x > from)) this.hits.delete(k);
  }
}
