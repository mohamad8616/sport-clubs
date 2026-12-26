import type { Lang } from "./api";
import { toPersianDigits } from "./jalali";

/** "HH:MM" to minutes since midnight. */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Formats a number for display in the current language. */
export function num(value: number, lang: Lang): string {
  return lang === "fa" ? toPersianDigits(String(value)) : String(value);
}

/**
 * Shows a 24-hour "HH:MM" time as 12-hour time with AM/PM (English),
 * قبل از ظهر/بعد از ظهر (Persian), or پ.ن/د.ن (Kurdish).
 */
export function formatTime(hhmm: string, lang: Lang): string {
  const total = toMinutes(hhmm);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const text = `${h12}:${String(m).padStart(2, "0")}`;
  if (lang === "ku") return `${text} ${h < 12 ? "پ.ن" : "د.ن"}`;
  const period =
    lang === "fa"
      ? h < 12
        ? "قبل از ظهر"
        : "بعد از ظهر"
      : h < 12
        ? "AM"
        : "PM";
  const full = `${text} ${period}`;
  return lang === "fa" ? toPersianDigits(full) : full;
}
