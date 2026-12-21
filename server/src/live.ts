// Живые обновления по WebSocket: сервер шлёт только «что изменилось» (moms, walking, walks, requests, chat:<id>).
// Содержимое приложение запрашивает обычным запросом — там проверяются права. Так через сокет не уходит ничего лишнего.
import type { ServerWebSocket } from 'bun';

export type LiveData = { user: string };

export class Live {
  private socks = new Map<string, Set<ServerWebSocket<LiveData>>>();

  add(ws: ServerWebSocket<LiveData>) {
    const set = this.socks.get(ws.data.user) ?? new Set();
    set.add(ws); this.socks.set(ws.data.user, set);
  }

  remove(ws: ServerWebSocket<LiveData>) {
    const set = this.socks.get(ws.data.user);
    if (!set) return;
    set.delete(ws);
    if (!set.size) this.socks.delete(ws.data.user);
  }

  send(users: Iterable<string>, topic: string) {
    const msg = JSON.stringify({ t: topic });
    for (const u of new Set(users)) for (const ws of this.socks.get(u) ?? []) ws.send(msg);
  }

  // A signed-out or deleted mom: her open connections close.
  drop(user: string) {
    for (const ws of this.socks.get(user) ?? []) ws.close(4001, 'signed out');
    this.socks.delete(user);
  }

  get handlers() {
    return {
      open: (ws: ServerWebSocket<LiveData>) => this.add(ws),
      close: (ws: ServerWebSocket<LiveData>) => this.remove(ws),
      message: () => { /* the app only listens */ },
      idleTimeout: 120
    };
  }
}
