"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { toEnglishDigits, toPersianDigits } from "@/lib/jalali";
import { Select } from "./Select";

const pad = (n: number) => String(n).padStart(2, "0");

function show(n: number, lang: Lang) {
  const text = pad(n);
  return lang === "fa" ? toPersianDigits(text) : text;
}

/** Keeps only the first two digits; Persian and Arabic digits become English digits. */
function digitsOnly(raw: string) {
  return toEnglishDigits(raw).replace(/[^0-9]/g, "").slice(0, 2);
}

function stepValue(value: number, delta: number, min: number, max: number) {
  const span = max - min + 1;
  return ((((value - min + delta) % span) + span) % span) + min;
}

/**
 * Any time, to the minute. Value and onChange use 24-hour "HH:MM";
 * the screen shows hour, minute and AM/PM (قبل از ظهر / بعد از ظهر in Persian).
 * Hour and minute are text inputs: type the digits, or use the Up/Down arrow keys.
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

  const [hourText, setHourText] = useState(() => show(hour12, lang));
  const [minuteText, setMinuteText] = useState(() => show(mm, lang));
  const editing = useRef<"hour" | "minute" | null>(null);
  const minuteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing.current !== "hour") setHourText(show(hour12, lang));
  }, [hour12, lang]);

  useEffect(() => {
    if (editing.current !== "minute") setMinuteText(show(mm, lang));
  }, [mm, lang]);

  const periods = [
    { value: "am", label: t("am") },
    { value: "pm", label: t("pm") },
  ];

  function update(newHour12: number, newMinute: number, newPeriod: "am" | "pm") {
    let h24 = newHour12 % 12;
    if (newPeriod === "pm") h24 += 12;
    onChange(`${pad(h24)}:${pad(newMinute)}`);
  }

  function changeHour(raw: string) {
    const text = digitsOnly(raw);
    setHourText(text);
    if (text === "") return;
    const n = Number(text);
    if (n >= 1 && n <= 12) update(n, mm, period);
  }

  function changeMinute(raw: string) {
    const text = digitsOnly(raw);
    setMinuteText(text);
    if (text === "") return;
    const n = Number(text);
    if (n >= 0 && n <= 59) update(hour12, n, period);
  }

  function endEdit(part: "hour" | "minute") {
    editing.current = null;
    if (part === "hour") setHourText(show(hour12, lang));
    else setMinuteText(show(mm, lang));
  }

  function onHourKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = stepValue(hour12, e.key === "ArrowUp" ? 1 : -1, 1, 12);
      update(next, mm, period);
      setHourText(show(next, lang));
    } else if (e.key === ":") {
      e.preventDefault();
      minuteRef.current?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

  function onMinuteKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = stepValue(mm, e.key === "ArrowUp" ? 1 : -1, 0, 59);
      update(hour12, next, period);
      setMinuteText(show(next, lang));
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

  return (
    <div className="time-picker">
      <input
        id={`${id}-hour`}
        className="time-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={2}
        dir="ltr"
        aria-label={t("hour")}
        value={hourText}
        onFocus={(e) => {
          editing.current = "hour";
          e.currentTarget.select();
        }}
        onChange={(e) => changeHour(e.target.value)}
        onBlur={() => endEdit("hour")}
        onKeyDown={onHourKey}
      />
      <span className="colon" aria-hidden="true">
        :
      </span>
      <input
        ref={minuteRef}
        id={`${id}-minute`}
        className="time-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={2}
        dir="ltr"
        aria-label={t("minute")}
        value={minuteText}
        onFocus={(e) => {
          editing.current = "minute";
          e.currentTarget.select();
        }}
        onChange={(e) => changeMinute(e.target.value)}
        onBlur={() => endEdit("minute")}
        onKeyDown={onMinuteKey}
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
