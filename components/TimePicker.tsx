"use client";

import { useI18n } from "@/lib/i18n";
import { toPersianDigits } from "@/lib/jalali";
import { Select } from "./Select";

/**
 * Any time, to the minute. Value and onChange use 24-hour "HH:MM";
 * the screen shows hour, minute and AM/PM (قبل از ظهر / بعد از ظهر in Persian).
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
  const hours = Array.from({ length: 12 }, (_, i) => i + 1).map((n) => ({ value: String(n), label: show(n) }));
  const minutes = Array.from({ length: 60 }, (_, i) => ({ value: String(i), label: show(i) }));
  const periods = [
    { value: "am", label: t("am") },
    { value: "pm", label: t("pm") },
  ];

  function update(newHour12: number, newMinute: number, newPeriod: "am" | "pm") {
    let h24 = newHour12 % 12;
    if (newPeriod === "pm") h24 += 12;
    onChange(`${String(h24).padStart(2, "0")}:${String(newMinute).padStart(2, "0")}`);
  }

  return (
    <div className="time-picker">
      <Select
        id={`${id}-hour`}
        className="compact"
        ariaLabel={t("hour")}
        value={String(hour12)}
        options={hours}
        onChange={(v) => update(Number(v), mm, period)}
      />
      <span className="colon">:</span>
      <Select
        id={`${id}-minute`}
        className="compact"
        ariaLabel={t("minute")}
        value={String(mm)}
        options={minutes}
        onChange={(v) => update(hour12, Number(v), period)}
      />
      <Select
        id={`${id}-period`}
        className="compact period"
        ariaLabel={t("am_pm")}
        value={period}
        options={periods}
        onChange={(v) => update(hour12, mm, v as "am" | "pm")}
      />
    </div>
  );
}
