"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import ku from "../locales/ku.json";
import type { Lang } from "./api";

const dictionaries: Record<Lang, Record<string, string>> = { en, fa, ku };

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialLang = "en",
  children,
}: {
  initialLang?: Lang;
  children: ReactNode;
}) {
  const [lang, setLang] = useState<Lang>(initialLang);

  useEffect(() => {
    // "ckb" is the standard language code for Central Kurdish (Sorani).
    document.documentElement.lang = lang === "ku" ? "ckb" : lang;
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
  }, [lang]);

  const t = (key: string, vars?: Record<string, string | number>) => {
    let text = dictionaries[lang][key] ?? dictionaries.en[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.replace(`{${name}}`, String(value));
      }
    }
    return text;
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
