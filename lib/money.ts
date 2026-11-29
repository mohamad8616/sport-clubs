import type { Lang } from "./api";

/** Formats an amount in tomans with thousands separators. */
export function formatToman(amount: number, lang: Lang): string {
  const n = amount.toLocaleString(lang === "fa" ? "fa-IR" : "en-US");
  return lang === "fa" ? `${n} تومان` : `${n} toman`;
}
