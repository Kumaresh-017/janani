import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Language } from './i18n';

const LANG_KEY = 'janani_lang';
const LANGS: Language[] = ['en', 'hi', 'mr', 'gu', 'ta'];

function readLang(): Language {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v && LANGS.includes(v as Language)) return v as Language;
  } catch { /* storage unavailable: fall back to English */ }
  return 'en';
}

type AppCtx = { lang: Language; setLang: (l: Language) => void; viewMode: 'mobile' | 'desktop'; setViewMode: (m: 'mobile' | 'desktop') => void };
const Ctx = createContext<AppCtx>({ lang: 'en', setLang: () => {}, viewMode: 'mobile', setViewMode: () => {} });

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(readLang);
  const [viewMode, setViewMode] = useState<'mobile' | 'desktop'>('mobile');

  function setLang(l: Language) {
    setLangState(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* storage unavailable: keep in memory only */ }
  }

  return <Ctx.Provider value={{ lang, setLang, viewMode, setViewMode }}>{children}</Ctx.Provider>;
}

export function useApp() { return useContext(Ctx); }
