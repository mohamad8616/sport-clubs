"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { formatMoneyInput } from "@/lib/money";
import { toPersianDigits } from "@/lib/jalali";
import { useToast } from "./Toast";

/**
 * Turns an error from the Rust backend into translated text.
 * Errors are translation keys such as "err_member_name". A key may carry a number after a colon,
 * for example "err_login_locked:60" (seconds to wait).
 */
export function useErrorText() {
  const { t, lang } = useI18n();

  const nf = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));

  const waitText = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const rest = seconds % 60;
    const parts: string[] = [];
    if (mins > 0) parts.push(t("wait_min", { n: nf(mins) }));
    if (rest > 0 || mins === 0) parts.push(t("wait_sec", { n: nf(rest) }));
    return parts.join(" ");
  };

  return (e: unknown) => {
    console.error("Backend error:", e);
    if (typeof e === "string") {
      const withNumber = e.match(/^(err_[a-z_]+):(\d+)$/);
      if (withNumber) return t(withNumber[1], { time: waitText(Number(withNumber[2])) });
      if (e.startsWith("err_")) return t(e);
    }
    return t("err_generic");
  };
}

/**
 * Runs a backend call. On success it shows a green toast (if a message key is given),
 * on failure a red toast with the translated error. Returns true when it succeeded.
 */
export function useAction() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();

  return async function run(fn: () => Promise<unknown>, successKey?: string): Promise<boolean> {
    try {
      await fn();
      if (successKey) toast.success(t(successKey));
      return true;
    } catch (e) {
      toast.error(errorText(e));
      return false;
    }
  };
}

/** Text input for toman amounts that accepts Persian digits and shows thousands grouping. */
export function MoneyInput({
  id,
  value,
  onChange,
  className = "input",
  placeholder,
  ariaLabel,
  disabled,
  onBlur,
}: {
  id?: string;
  value: string;
  onChange: (formatted: string) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  onBlur?: () => void;
}) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      className={className}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      onBlur={onBlur}
      value={value}
      onChange={(e) => onChange(formatMoneyInput(e.target.value))}
    />
  );
}

/** Saves the enclosing form on Ctrl+S / Cmd+S without triggering the browser's Save Page dialog. */
export function useSaveShortcut(onSave: () => void, disabled = false) {
  const cb = useRef(onSave);
  cb.current = onSave;
  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        cb.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled]);
}
