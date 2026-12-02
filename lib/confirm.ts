"use client";

import { ask } from "@tauri-apps/plugin-dialog";
import { useI18n } from "./i18n";

/**
 * Returns a function that asks a yes/no question with the operating system's own dialog
 * (the same on Windows and Linux). If the dialog can't open, it falls back to the browser's.
 */
export function useConfirm() {
  const { t } = useI18n();
  return async (message: string, okLabel?: string): Promise<boolean> => {
    try {
      return await ask(message, {
        title: t("confirm_title"),
        kind: "warning",
        okLabel: okLabel ?? t("confirm_yes"),
        cancelLabel: t("cancel"),
      });
    } catch (e) {
      console.error("Native dialog failed, using the browser dialog:", e);
      return window.confirm(message);
    }
  };
}
