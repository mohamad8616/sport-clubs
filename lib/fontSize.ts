export const FONT_SIZES = ["small", "medium", "large"] as const;
export type FontSize = (typeof FONT_SIZES)[number];

export function isFontSize(value: string): value is FontSize {
  return (FONT_SIZES as readonly string[]).includes(value);
}

/** Sets the text size on the page. Unknown sizes fall back to the default. */
export function applyFontSize(size: string) {
  document.documentElement.dataset.fontSize = isFontSize(size) ? size : "medium";
}
