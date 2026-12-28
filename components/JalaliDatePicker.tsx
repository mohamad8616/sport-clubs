"use client";

import { KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  FA_MONTHS,
  KU_MONTHS,
  formatDate,
  isoToJalali,
  jalaliDaysInMonth,
  jalaliToIso,
  toEnglishDigits,
  toPersianDigits,
} from "@/lib/jalali";
import { toIso } from "@/lib/period";
import type { Lang } from "@/lib/api";

const pad = (n: number) => String(n).padStart(2, "0");
/** Saturday-first order of weekdays (0 = Sunday ... 6 = Saturday, as in `day_*` keys). */
const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

/** The text shown inside the input: Jalali numbers for Persian/Kurdish, Gregorian for English. */
function displayDate(iso: string, lang: Lang): string {
  if (!iso) return "";
  if (lang === "en") return iso;
  const j = isoToJalali(iso);
  const text = `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`;
  return lang === "fa" ? toPersianDigits(text) : text;
}

function validGregorian(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Parses typed text into a Gregorian "YYYY-MM-DD" date, or null when it is not a real date. */
function parseTyped(text: string, lang: Lang): string | null {
  const ascii = toEnglishDigits(text).trim();
  const parts = ascii.split(/[/\-.]/).map((p) => p.trim());
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const [y, m, d] = parts.map(Number);
  if (lang === "en") {
    return validGregorian(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  if (y < 1200 || y > 1600 || m < 1 || m > 12 || d < 1 || d > jalaliDaysInMonth(y, m)) return null;
  return jalaliToIso(y, m, d);
}

/**
 * Date field with a Jalali calendar. The date can be typed (e.g. 1405/10/08) or picked from the
 * calendar. Values are Gregorian "YYYY-MM-DD" strings, like every other date in the app.
 */
export function JalaliDatePicker({
  id,
  value,
  onChange,
  min,
  max,
  disabled,
  ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [text, setText] = useState(() => displayDate(value, lang));
  const [view, setView] = useState(() => isoToJalali(value || toIso(new Date())));
  const wrapRef = useRef<HTMLDivElement>(null);
  const popId = useId();

  useEffect(() => {
    setText(displayDate(value, lang));
  }, [value, lang]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const today = toIso(new Date());

  function allowed(iso: string): boolean {
    return !(min && iso < min) && !(max && iso > max);
  }

  function openCalendar() {
    if (disabled) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    setOpenUp(rect ? window.innerHeight - rect.bottom < 340 : false);
    setView(isoToJalali(value || today));
    setOpen(true);
  }

  function onInputChange(raw: string) {
    setText(raw);
    // Apply valid dates right away so saving with Ctrl+S never uses an old value.
    const iso = parseTyped(raw, lang);
    if (iso && allowed(iso)) {
      onChange(iso);
      setView(isoToJalali(iso));
    }
  }

  function onBlur() {
    // Show the stored date again in the standard format (reverts incomplete or invalid text).
    setText(displayDate(value, lang));
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      const iso = parseTyped(text, lang);
      if (iso && allowed(iso)) {
        onChange(iso);
        setView(isoToJalali(iso));
        setText(displayDate(iso, lang));
      } else {
        setText(displayDate(value, lang));
      }
      setOpen(false);
    } else if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      openCalendar();
    }
  }

  function choose(iso: string) {
    if (!allowed(iso)) return;
    onChange(iso);
    setView(isoToJalali(iso));
    setOpen(false);
  }

  function shiftMonth(delta: number) {
    setView((v) => {
      const total = v.jm - 1 + delta;
      const ny = v.jy + Math.floor(total / 12);
      const nm = ((total % 12) + 12) % 12 + 1;
      return { jy: ny, jm: nm, jd: v.jd };
    });
  }

  function shiftYear(delta: number) {
    setView((v) => ({ ...v, jy: v.jy + delta }));
  }

  const digit = (n: number | string) => (lang === "fa" ? toPersianDigits(n) : String(n));
  const monthName = (m: number) =>
    lang === "fa" ? FA_MONTHS[m - 1] : lang === "ku" ? KU_MONTHS[m - 1] : t(`jmonth_${m}`);
  const rtl = lang !== "en";
  const prevGlyph = rtl ? "›" : "‹";
  const nextGlyph = rtl ? "‹" : "›";
  const prevYearGlyph = rtl ? "»" : "«";
  const nextYearGlyph = rtl ? "«" : "»";

  const firstIso = jalaliToIso(view.jy, view.jm, 1);
  const [fy, fm, fd] = firstIso.split("-").map(Number);
  const firstWeekday = new Date(fy, fm - 1, fd).getDay();
  const offset = (firstWeekday + 1) % 7; // Saturday is the first column
  const dayCount = jalaliDaysInMonth(view.jy, view.jm);

  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= dayCount; d++) cells.push(d);

  return (
    <div ref={wrapRef} className={`datepicker ${open ? "open" : ""} ${openUp ? "open-up" : ""}`}>
      <div className="datepicker-row">
        <input
          id={id}
          className="input datepicker-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popId : undefined}
          disabled={disabled}
          value={text}
          placeholder={lang === "fa" ? "۱۴۰۵/۱۰/۰۸" : lang === "ku" ? "1405/10/08" : "2026-12-29"}
          onChange={(e) => onInputChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="datepicker-btn"
          aria-label={t("choose_date")}
          title={t("choose_date")}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openCalendar())}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M16 3v4M8 3v4M3 10h18" />
          </svg>
        </button>
      </div>

      {open && (
        <div id={popId} className="datepicker-pop" role="dialog" aria-label={t("choose_date")}>
          <div className="datepicker-head">
            <div className="datepicker-nav">
              <button type="button" aria-label={t("prev_year")} title={t("prev_year")} onClick={() => shiftYear(-1)}>
                {prevYearGlyph}
              </button>
              <button type="button" aria-label={t("prev_month")} title={t("prev_month")} onClick={() => shiftMonth(-1)}>
                {prevGlyph}
              </button>
            </div>
            <span className="datepicker-title">
              {monthName(view.jm)} {digit(view.jy)}
            </span>
            <div className="datepicker-nav">
              <button type="button" aria-label={t("next_month")} title={t("next_month")} onClick={() => shiftMonth(1)}>
                {nextGlyph}
              </button>
              <button type="button" aria-label={t("next_year")} title={t("next_year")} onClick={() => shiftYear(1)}>
                {nextYearGlyph}
              </button>
            </div>
          </div>

          <div className="datepicker-grid" role="grid">
            {WEEK_ORDER.map((w) => (
              <span key={`w${w}`} className="datepicker-wday" role="columnheader">
                {t(`wday_${w}`)}
              </span>
            ))}
            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} className="datepicker-blank" />;
              const iso = jalaliToIso(view.jy, view.jm, d);
              const isSelected = iso === value;
              const isToday = iso === today;
              const isDisabled = !allowed(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  className={`datepicker-day ${isSelected ? "selected" : ""} ${isToday ? "today" : ""}`}
                  disabled={isDisabled}
                  aria-pressed={isSelected}
                  aria-label={`${d} ${monthName(view.jm)} ${view.jy}`}
                  onClick={() => choose(iso)}
                >
                  {digit(d)}
                </button>
              );
            })}
          </div>

          <div className="datepicker-foot">
            <button
              type="button"
              className="btn btn-small"
              disabled={!allowed(today)}
              onClick={() => {
                choose(today);
                setView(isoToJalali(today));
              }}
            >
              {t("today")}
            </button>
            <span className="muted small">{value ? formatDate(value, lang) : ""}</span>
          </div>
        </div>
      )}
    </div>
  );
}
