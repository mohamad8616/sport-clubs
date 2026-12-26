import type { Lang } from "./api";
import { toEnglishDigits } from "./jalali";

/** Formats an amount in tomans with thousands separators. */
export function formatToman(amount: number, lang: Lang): string {
  const n = amount.toLocaleString(lang === "fa" ? "fa-IR" : "en-US");
  if (lang === "fa") return `${n} تومان`;
  if (lang === "ku") return `${n} تۆمان`;
  return `${n} toman`;
}

/** Formats a money draft string with thousands commas (accepts Persian/Arabic digits). */
export function formatMoneyInput(raw: string): string {
  const digits = toEnglishDigits(raw)
    .replace(/[^0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Parses a formatted money draft (or raw Persian-digit input) into an integer toman amount. */
export function parseMoneyInput(raw: string): number {
  const digits = toEnglishDigits(raw).replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
}
