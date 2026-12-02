"use client";

import { useI18n } from "@/lib/i18n";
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
