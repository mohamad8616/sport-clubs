export type Theme = "dark" | "light";

/** Sets the color theme on the page. "dark" = black and yellow, "light" = white and orange. */
export function applyTheme(theme: string) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
}
