import {
  useCallback,
  useState,
} from "react";

import { translate as t } from "../localization";
import type { CopyKey } from "../localization";
import {
  applyTheme,
  getThemePreference,
  setThemePreference,
  themeOptions,
} from "../theme";
import type { ThemePreference } from "../theme";

const themeLabelKeys: Record<ThemePreference, CopyKey> = {
  auto: "theme.auto",
  light: "theme.light",
  dark: "theme.dark",
};

export function ThemeToggle() {
  const [preference, setPreference] = useState<ThemePreference>(
    () => getThemePreference(),
  );

  const handleSelect = useCallback((next: ThemePreference) => {
    setThemePreference(next);
    applyTheme(next);
    setPreference(next);
  }, []);

  return (
    <div
      className="theme-toggle"
      role="group"
      aria-label={t("theme.switch")}
    >
      {themeOptions.map((option) => (
        <button
          key={option}
          type="button"
          className="theme-toggle__option"
          aria-pressed={preference === option}
          title={t(themeLabelKeys[option])}
          onClick={() => handleSelect(option)}
        >
          {t(themeLabelKeys[option])}
        </button>
      ))}
    </div>
  );
}
