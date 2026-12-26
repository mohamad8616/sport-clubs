"use client";

import { useCallback, useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { useI18n } from "@/lib/i18n";

/**
 * Switches between full screen and a normal window (button or F11).
 * In a normal window the operating system's own title bar provides minimize, maximize and close.
 */
export function FullscreenToggle() {
  const { t } = useI18n();
  const [full, setFull] = useState(false);

  const sync = useCallback(async () => {
    try {
      setFull(await getCurrentWindow().isFullscreen());
    } catch (e) {
      console.error("Could not read the window state:", e);
    }
  }, []);

  const toggle = useCallback(async () => {
    try {
      const win = getCurrentWindow();
      if (await win.isFullscreen()) {
        await win.setFullscreen(false);
        await win.setSize(new LogicalSize(1200, 800));
        await win.center();
        setFull(false);
      } else {
        await win.setFullscreen(true);
        setFull(true);
      }
    } catch (e) {
      console.error("Could not change the window mode:", e);
    }
  }, []);

  useEffect(() => {
    sync();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", sync);
    };
  }, [sync, toggle]);

  const label = full ? t("fullscreen_exit") : t("fullscreen_enter");

  return (
    <button type="button" className="icon-btn" onClick={toggle} title={`${label} (F11)`} aria-label={label}>
      {full ? (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}
