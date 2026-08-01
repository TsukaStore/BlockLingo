import { translate as t } from "../../localization";
import type { LanguageOption } from "../../types";
import type { SettingsFormState } from "./settingsTypes";

export interface LanguageRouteSectionProps {
  form: SettingsFormState;
  languages: readonly LanguageOption[];
  onUserLanguageChange: (value: string) => void;
  onTargetLanguageChange: (value: string) => void;
}

export function LanguageRouteSection({
  form,
  languages,
  onUserLanguageChange,
  onTargetLanguageChange,
}: LanguageRouteSectionProps) {
  const subheadingKey = form.translationMode === "off"
    ? "settings.languageSubheadingOff"
    : form.translationMode === "incoming"
      ? "settings.languageSubheadingIncoming"
      : "settings.languageSubheading";
  const outgoingTargetActive = form.translationMode === "bidirectional";

  return (
    <section
      className="settings-section"
      id="settings-section-language"
      aria-labelledby="language-heading"
    >
      <div className="section-heading">
        <span>02</span>
        <div>
          <h3 id="language-heading">{t("settings.languageHeading")}</h3>
          <p>{t(subheadingKey)}</p>
        </div>
      </div>

      <div className="language-route-fields">
        <div className="field">
          <label htmlFor="user-language">{t("settings.userLanguage")}</label>
          <select
            id="user-language"
            name="userLanguage"
            value={form.userLanguage}
            required
            onChange={(event) => onUserLanguageChange(event.currentTarget.value)}
          >
            {languages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>
        </div>
        <svg viewBox="0 0 34 14" aria-hidden="true">
          <path d="M1 7h29M25 2l6 5-6 5" />
        </svg>
        <div className="field">
          <label htmlFor="target-language">
            {t("settings.targetLanguage")}
          </label>
          <select
            id="target-language"
            name="targetLanguage"
            value={form.targetLanguage}
            required
            aria-describedby={
              outgoingTargetActive ? undefined : "target-language-help"
            }
            onChange={(event) => (
              onTargetLanguageChange(event.currentTarget.value)
            )}
          >
            {languages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>
          <span
            className="field__help"
            id="target-language-help"
            hidden={outgoingTargetActive}
          >
            {t("settings.targetLanguageInactive")}
          </span>
        </div>
      </div>
    </section>
  );
}
