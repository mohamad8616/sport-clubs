import { gregorianToJalali } from "./jalali";

const pad = (n: number) => String(n).padStart(2, "0");

/** Local date as "YYYY-MM-DD". */
export function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The current Jalali date, from the device clock. */
export function currentJalali() {
  const d = new Date();
  return gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** First and last Gregorian day ("YYYY-MM-DD") of a Jalali month. */
export function jalaliMonthBounds(jy: number, jm: number): { from: string; to: string } {
  // Farvardin 1 falls in March, so scan a window that covers the whole Jalali year.
  const origin = new Date(jy + 621, 2, 1);
  let first: Date | null = null;
  let last: Date | null = null;
  for (let i = -31; i < 400; i++) {
    const d = new Date(origin.getFullYear(), origin.getMonth(), origin.getDate() + i);
    const j = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
    if (j.jy === jy && j.jm === jm) {
      if (!first) first = d;
      last = d;
    }
  }
  if (!first || !last) {
    return { from: toIso(origin), to: toIso(origin) };
  }
  return { from: toIso(first), to: toIso(last) };
}
