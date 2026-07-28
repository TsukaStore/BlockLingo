import { translate as t } from "../../localization";
import type { CopyKey } from "../../localization";
import type { TranslationMode } from "../../types";

interface TranslationModeOption {
  value: TranslationMode;
  labelKey: CopyKey;
  helpKey: CopyKey;
}

const translationModeOptions: readonly TranslationModeOption[] = [
  {
    value: "off",
    labelKey: "settings.modeOff",
    helpKey: "settings.modeOffHelp",
  },
  {
    value: "incoming",
    labelKey: "settings.modeIncoming",
    helpKey: "settings.modeIncomingHelp",
  },
  {
    value: "bidirectional",
    labelKey: "settings.modeBidirectional",
    helpKey: "settings.modeBidirectionalHelp",
  },
];

export interface TranslationModeFieldsetProps {
  value: TranslationMode;
  onChange: (value: TranslationMode) => void;
}

export function TranslationModeFieldset({
  value,
  onChange,
}: TranslationModeFieldsetProps) {
  return (
    <fieldset className="translation-mode">
      <legend>{t("settings.translationMode")}</legend>
      <div className="translation-mode__options">
        {translationModeOptions.map((option) => (
          <label
            className="translation-mode__option"
            data-selected={option.value === value || undefined}
            key={option.value}
          >
            <input
              type="radio"
              name="translationMode"
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>
              <strong>{t(option.labelKey)}</strong>
              <small>{t(option.helpKey)}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
