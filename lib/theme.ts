export const THEMES = ["dark", "light", "ocean", "forest", "rose", "sand"] as const;
export type Theme = (typeof THEMES)[number];

/** Two colours that show each theme in Settings. */
export const THEME_SWATCH: Record<Theme, [string, string]> = {
  dark: ["#0b0b0c", "#facc15"],
  light: ["#ffffff", "#f97316"],
  ocean: ["#0d2740", "#22d3ee"],
  forest: ["#12271a", "#84cc16"],
  rose: ["#271320", "#f472b6"],
  sand: ["#fbf7f0", "#0d9488"],
};

export function isTheme(value: string): value is Theme {
  return (THEMES as readonly string[]).includes(value);
}

/** Sets the color theme on the page. Unknown names fall back to the default. */
export function applyTheme(theme: string) {
  document.documentElement.dataset.theme = isTheme(theme) ? theme : "dark";
}
