export type ThemePreference = "auto" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const themeStorageKey = "blocklingo.theme";
export const themeOptions: readonly ThemePreference[] = [
  "auto",
  "light",
  "dark",
];

export function getThemePreference(
  storage: Pick<Storage, "getItem"> | null = themeStorage(),
): ThemePreference {
  try {
    const stored = storage?.getItem(themeStorageKey);
    if (stored === "light" || stored === "dark" || stored === "auto") {
      return stored;
    }
  } catch {
    // Privacy-restricted browsers may block localStorage.
  }
  return "auto";
}

export function setThemePreference(
  preference: ThemePreference,
  storage: Pick<Storage, "setItem"> | null = themeStorage(),
): void {
  try {
    storage?.setItem(themeStorageKey, preference);
  } catch {
    // A privacy-restricted browser may disallow localStorage.
  }
  applyTheme(preference);
}

export function applyTheme(
  preference: ThemePreference,
  root: Pick<HTMLElement, "dataset"> = document.documentElement,
): void {
  if (preference === "auto") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = preference;
  }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemTheme();
}

export function systemTheme(): ResolvedTheme {
  if (
    typeof matchMedia === "function"
    && matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

export function initTheme(): void {
  applyTheme(getThemePreference());
}

function themeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
