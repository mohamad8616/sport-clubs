"use client";

import { useEffect, useState } from "react";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useI18n } from "@/lib/i18n";

export function FullscreenToggle() {
  const { t } = useI18n();
  const [fullscreen, setFullscreen] = useState(false);

  async function toggleFullscreen() {
    const currentWindow = getCurrentWindow();
    try {
      if (await currentWindow.isFullscreen()) {
        await currentWindow.setFullscreen(false);
        await currentWindow.setSize(new LogicalSize(1200, 800));
        await currentWindow.center();
        setFullscreen(false);
      } else {
        await currentWindow.setFullscreen(true);
        setFullscreen(true);
      }
    } catch (e) {
      console.error("Fullscreen toggle failed:", e);
    }
  }

  useEffect(() => {
    getCurrentWindow()
      .isFullscreen()
      .then(setFullscreen)
      .catch((e) => console.error("Fullscreen state failed:", e));

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "F11") {
        event.preventDefault();
        void toggleFullscreen();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = t(fullscreen ? "window_mode" : "full_screen");

  return (
    <button
      type="button"
      className="btn"
      onClick={toggleFullscreen}
      title={label}
      aria-label={label}
    >
      {fullscreen ? (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M8 3v5H3m18 0h-5V3M3 16h5v5m13-5h-5v5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}
