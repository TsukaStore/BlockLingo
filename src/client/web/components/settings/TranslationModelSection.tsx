import type {
  KeyboardEvent,
  RefObject,
} from "react";

import { maxVisibleModels } from "../../constants";
import { translate as t } from "../../localization";
import type { TranslationMode } from "../../types";
import type { SettingsFormState } from "./settingsTypes";
import { TranslationModeFieldset } from "./TranslationModeFieldset";

export interface TranslationModelSectionProps {
  form: SettingsFormState;
  showProviderSettings: boolean;
  models: readonly string[];
  modelsStatus: string;
  modelsStatusState?: "pending" | "success" | "error";
  endpointError?: string;
  apiKeyError?: string;
  apiKeyHint: string;
  fetchModelsLabel: string;
  fetchingModels: boolean;
  modelInputRef: RefObject<HTMLInputElement | null>;
  onEndpointChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onClearApiKeyChange: (checked: boolean) => void;
  onTranslationModeChange: (mode: TranslationMode) => void;
  onFetchModels: () => void;
  onSelectModel: (model: string) => void;
  onModelKeyDown: (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => void;
}

export function TranslationModelSection({
  form,
  showProviderSettings,
  models,
  modelsStatus,
  modelsStatusState,
  endpointError,
  apiKeyError,
  apiKeyHint,
  fetchModelsLabel,
  fetchingModels,
  modelInputRef,
  onEndpointChange,
  onModelChange,
  onApiKeyChange,
  onClearApiKeyChange,
  onTranslationModeChange,
  onFetchModels,
  onSelectModel,
  onModelKeyDown,
}: TranslationModelSectionProps) {
  const visibleModels = models.slice(0, maxVisibleModels);
  if (form.model && models.includes(form.model) && !visibleModels.includes(form.model)) {
    visibleModels.push(form.model);
  }
  const selectedIndex = visibleModels.indexOf(form.model);
  const tabStopIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const translationRequired = form.translationMode !== "off";
  const headingId = showProviderSettings
    ? "api-heading"
    : "translation-mode-heading";

  return (
    <section
      className="settings-section"
      id="settings-section-model"
      aria-labelledby={headingId}
    >
      <div className="section-heading">
        <span>01</span>
        <div>
          <h3 id={headingId}>
            {t(
              showProviderSettings
                ? "settings.apiHeading"
                : "settings.modeHeading",
            )}
          </h3>
          <p>
            {t(
              showProviderSettings
                ? "settings.apiSubheading"
                : "settings.modeLanSubheading",
            )}
          </p>
        </div>
      </div>

      <TranslationModeFieldset
        value={form.translationMode}
        onChange={onTranslationModeChange}
      />

      {showProviderSettings ? (
        <>
          <div className="field field--wide">
            <label htmlFor="api-endpoint">{t("settings.endpointLabel")}</label>
            <input
              id="api-endpoint"
              name="endpoint"
              type="url"
              inputMode="url"
              autoComplete="url"
              value={form.endpoint}
              placeholder="https://api.example.com/v1/chat/completions"
              required={translationRequired}
              aria-describedby="api-endpoint-help api-endpoint-error"
              aria-invalid={Boolean(endpointError)}
              onChange={(event) => onEndpointChange(event.currentTarget.value)}
            />
            <span className="field__help" id="api-endpoint-help">
              {t("settings.endpointHelp")}
            </span>
            <span
              className="field__error"
              id="api-endpoint-error"
              hidden={!endpointError}
            >
              {endpointError}
            </span>
          </div>

          <div className="field-grid model-key-grid">
            <div className="field">
              <label htmlFor="api-model">{t("settings.modelLabel")}</label>
              <div className="model-input-row">
                <input
                  ref={modelInputRef}
                  id="api-model"
                  name="model"
                  type="text"
                  autoComplete="off"
                  list="model-options"
                  value={form.model}
                  placeholder="gpt-4.1-mini"
                  required={translationRequired}
                  aria-describedby="models-status"
                  onChange={(event) => onModelChange(event.currentTarget.value)}
                />
                <button
                  className="model-fetch-button"
                  id="fetch-models"
                  type="button"
                  data-loading={fetchingModels || undefined}
                  disabled={fetchingModels}
                  onClick={onFetchModels}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M20 7h-6V1M4 17h6v6M19 12a7 7 0 0 0-11.9-5L4 10M5 12a7 7 0 0 0 11.9 5l3.1-3" />
                  </svg>
                  <span id="fetch-models-label">{fetchModelsLabel}</span>
                </button>
              </div>
              <datalist id="model-options">
                {models.map((model) => <option key={model} value={model} />)}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="api-key">{t("settings.apiKeyLabel")}</label>
              <input
                id="api-key"
                name="apiKey"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                placeholder={t("settings.apiKeyPlaceholder")}
                aria-describedby="api-key-state api-key-error"
                aria-invalid={Boolean(apiKeyError)}
                disabled={form.clearApiKey}
                onChange={(event) => onApiKeyChange(event.currentTarget.value)}
              />
              <span className="field__help" id="api-key-state">
                {apiKeyHint}
              </span>
              <span
                className="field__error"
                id="api-key-error"
                hidden={!apiKeyError}
              >
                {apiKeyError}
              </span>
            </div>
          </div>

          <div className="model-discovery" id="model-discovery">
            <div
              className="model-status"
              id="models-status"
              role="status"
              aria-live="polite"
              data-state={modelsStatusState}
            >
              {modelsStatus}
            </div>
            <div
              className="model-catalog"
              id="model-catalog"
              role="radiogroup"
              aria-label={t("settings.modelsAria")}
              hidden={visibleModels.length === 0}
            >
              {visibleModels.map((model, index) => (
                <button
                  key={model}
                  type="button"
                  role="radio"
                  data-model-index={index}
                  aria-checked={model === form.model}
                  tabIndex={index === tabStopIndex ? 0 : -1}
                  title={model}
                  onClick={() => onSelectModel(model)}
                  onKeyDown={(event) => onModelKeyDown(event, index)}
                >
                  {model}
                </button>
              ))}
            </div>
          </div>

          <label className="check-row" htmlFor="clear-api-key">
            <input
              id="clear-api-key"
              name="clearApiKey"
              type="checkbox"
              checked={form.clearApiKey}
              onChange={(event) => (
                onClearApiKeyChange(event.currentTarget.checked)
              )}
            />
            <span>
              <strong>{t("settings.clearApiKey")}</strong>
              <small>{t("settings.clearApiKeyHelp")}</small>
            </span>
          </label>
        </>
      ) : null}
    </section>
  );
}
