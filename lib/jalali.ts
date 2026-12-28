import type { Lang } from "./api";

export const FA_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];
/** Kurdish (Sorani) names of the Jalali months. */
export const KU_MONTHS = [
  "خاکەلێوە", "گوڵان", "جۆزەردان", "پووشپەڕ", "گەلاوێژ", "خەرمانان",
  "ڕەزبەر", "گەڵاڕێزان", "سەرماوەز", "بەفرانبار", "ڕێبەندان", "ڕەشەمە",
];
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

/** Converts Persian (۰-۹) and Arabic (٠-٩) digits in typed text to ASCII digits. */
export function toEnglishDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - "۰".charCodeAt(0)))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - "٠".charCodeAt(0)));
}

/** Converts a Gregorian date to a Jalali (Persian) date. */
export function gregorianToJalali(gy: number, gm: number, gd: number) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return { jy, jm, jd };
}

/** Converts a Jalali (Persian) date to a Gregorian date. */
export function jalaliToGregorian(jy: number, jm: number, jd: number) {
  const jy2 = jy + 1595;
  let days =
    -355668 +
    365 * jy2 +
    Math.floor(jy2 / 33) * 8 +
    Math.floor(((jy2 % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    days -= 1;
    gy += 100 * Math.floor(days / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const months = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 11 && gd > months[gm]) {
    gd -= months[gm];
    gm += 1;
  }
  return { gy, gm: gm + 1, gd };
}

/** True when the Jalali year has 30 days in Esfand. */
export function isJalaliLeap(jy: number): boolean {
  const { gy, gm, gd } = jalaliToGregorian(jy, 12, 30);
  const back = gregorianToJalali(gy, gm, gd);
  return back.jy === jy && back.jm === 12 && back.jd === 30;
}

export function jalaliDaysInMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeap(jy) ? 30 : 29;
}

/** Parses a Gregorian "YYYY-MM-DD" date into a Jalali date. */
export function isoToJalali(iso: string) {
  const [gy, gm, gd] = iso.split("-").map(Number);
  return gregorianToJalali(gy, gm, gd);
}

/** Formats a Jalali date as a Gregorian "YYYY-MM-DD" date. */
export function jalaliToIso(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${gy}-${p(gm)}-${p(gd)}`;
}

/** Adds Jalali months to a Gregorian "YYYY-MM-DD" date; the day is clamped to the target month. */
export function addJalaliMonths(iso: string, months: number): string {
  const { jy, jm, jd } = isoToJalali(iso);
  const total = jm - 1 + months;
  const ny = jy + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  const nd = Math.min(jd, jalaliDaysInMonth(ny, nm));
  return jalaliToIso(ny, nm, nd);
}

/** Moves a Gregorian "YYYY-MM-DD" date by a number of calendar days. */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

/**
 * Number of monthly periods (1..=120) needed to cover a subscription from `start` to `end`:
 * the smallest n for which start + n Jalali months is on or after `end` (a started month counts
 * as a whole month). Returns null when `end` is not after `start` or the period exceeds 10 years.
 */
export function billedMonths(startIso: string, endIso: string): number | null {
  if (!startIso || !endIso || endIso <= startIso) return null;
  for (let n = 1; n <= 120; n++) {
    if (addJalaliMonths(startIso, n) >= endIso) return n;
  }
  return null;
}

/**
 * Formats a "YYYY-MM-DD" date. English shows the Gregorian date; Persian and Kurdish show the
 * Jalali date with their own month names (Persian uses Persian digits, Kurdish uses Latin digits).
 */
export function formatDate(iso: string | null, lang: Lang): string {
  if (!iso) return "";
  if (lang === "en") return iso;
  const [gy, gm, gd] = iso.split("-").map(Number);
  const j = gregorianToJalali(gy, gm, gd);
  if (lang === "fa") return toPersianDigits(`${j.jd} ${FA_MONTHS[j.jm - 1]} ${j.jy}`);
  return `${j.jd} ${KU_MONTHS[j.jm - 1]} ${j.jy}`;
}
