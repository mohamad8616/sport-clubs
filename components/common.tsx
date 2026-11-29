"use client";

import { useI18n } from "@/lib/i18n";

/** Turns an error key from the Rust backend into translated text. */
export function useErrorText() {
  const { t } = useI18n();
  return (e: unknown) =>
    typeof e === "string" && e.startsWith("err_") ? t(e) : t("err_generic");
}
