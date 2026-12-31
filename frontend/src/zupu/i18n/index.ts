import zh from './zh';
import type { TranslationKeys } from './zh';

export type Locale = 'zh' | 'en';

const STORAGE_KEY = 'zupu_locale';

export function detectLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'zh' || saved === 'en') return saved;
  return 'zh';
}

export function t(key: TranslationKeys, params?: Record<string, string | number>): string {
  let text = zh[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(`{${k}}`).join(String(v));
    }
  }
  return text;
}

export function isEnglish(): boolean {
  return false;
}
