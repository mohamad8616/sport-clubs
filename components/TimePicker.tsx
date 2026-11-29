"use client";

import { useI18n } from "@/lib/i18n";
import { toPersianDigits } from "@/lib/jalali";

/**
 * Lets the user pick any time, to the minute.
 * Value and onChange use 24-hour "HH:MM". The screen shows hour, minute, and AM/PM.
 */
export function TimePicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, lang } = useI18n();

  const [hh, mm] = value.split(":").map(Number);
  const period: "am" | "pm" = hh < 12 ? "am" : "pm";
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;

  const show = (n: number) => {
    const text = String(n).padStart(2, "0");
    return lang === "fa" ? toPersianDigits(text) : text;
  };

  function update(newHour12: number, newMinute: number, newPeriod: "am" | "pm") {
    let h24 = newHour12 % 12;
    if (newPeriod === "pm") h24 += 12;
    onChange(`${String(h24).padStart(2, "0")}:${String(newMinute).padStart(2, "0")}`);
  }

  return (
    <div className="time-picker">
      <select
        id={`${id}-hour`}
        className="select compact"
        aria-label={t("hour")}
        value={hour12}
        onChange={(e) => update(Number(e.target.value), mm, period)}
      >
        {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {show(n)}
          </option>
        ))}
      </select>
      <span className="colon">:</span>
      <select
        id={`${id}-minute`}
        className="select compact"
        aria-label={t("minute")}
        value={mm}
        onChange={(e) => update(hour12, Number(e.target.value), period)}
      >
        {Array.from({ length: 60 }, (_, i) => i).map((n) => (
          <option key={n} value={n}>
            {show(n)}
          </option>
        ))}
      </select>
      <select
        id={`${id}-period`}
        className="select compact"
        aria-label={t("am_pm")}
        value={period}
        onChange={(e) => update(hour12, mm, e.target.value as "am" | "pm")}
      >
        <option value="am">{t("am")}</option>
        <option value="pm">{t("pm")}</option>
      </select>
    </div>
  );
}
