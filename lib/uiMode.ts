export type UiMode = "full" | "simple";

const KEY = "gym:ui-mode";

/** Applies the display mode on the page and remembers it on this device. */
export function applyUiMode(mode: UiMode) {
  document.documentElement.dataset.uiMode = mode === "simple" ? "simple" : "full";
  try {
    localStorage.setItem(KEY, mode === "simple" ? "simple" : "full");
  } catch {
    /* storage unavailable */
  }
}

export function loadUiMode(): UiMode {
  try {
    return localStorage.getItem(KEY) === "simple" ? "simple" : "full";
  } catch {
    return "full";
  }
}
