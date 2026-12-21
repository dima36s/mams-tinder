// Общие правила с прототипом живут в js/rules.js: сервер читает тот же файл, что и браузер.
import { join } from 'node:path';

export type Rules = {
  AGES: string[]; ageMonths(c: { m: number; y: number }, now?: Date): number; rangeOf(months: number): string;
  INTERESTS: string[]; TIMES: string[]; REPORT_REASONS: string[]; WALK_MIN: number; WALK_MAX: number; NOTE_LEN: number; OWN_MAX: number; OWN_LEN: number; ABOUT_LEN: number; DETAIL_LEN: number; TITLE_LEN: number; PLACE_LEN: number; PLACES_MAX: number;
  streetKey(n: string): string; ADDRESS: RegExp; houseKey(h: string): string;
  normPhone(v: unknown): string; validPhone(v: unknown): boolean; ikey(t: string): string;
  unsafeText(t: string): boolean; PLACE_ADDR: RegExp; detailBad(t: string): boolean; ADDRESS: RegExp;
  cases(name: string): { name: string; gen: string; dat: string; acc: string; ins: string };
};

export const RULES_FILE = join(import.meta.dir, '..', '..', 'js', 'rules.js');

export async function loadRules(): Promise<Rules> {
  await import(RULES_FILE);
  return (globalThis as unknown as { MR_RULES: Rules }).MR_RULES;
}

export const R: Rules = await loadRules();
