import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  FormEvent,
  KeyboardEvent,
  MouseEvent,
} from "react";

import { ApiError } from "../api";
import {
  apiPaths,
  languageLabels,
  maxVisibleModels,
} from "../constants";
import { translate as t } from "../localization";
import type { CopyKey } from "../localization";
import {
  firstDefined,
  isRecord,
  normalizeModelList,
  normalizeSettings,
} from "../normalizers";
import type {
  ConnectionTestRequest,
  LanguageOption,
  ModelListRequest,
  Settings,
  SettingsDraft,
  ToastState,
  TranslationPreferencesDraft,
  TranslationMode,
} from "../types";
import { LanAccessSection } from "./settings/LanAccessSection";
import { LanguageRouteSection } from "./settings/LanguageRouteSection";
import type {
  LocalizedStatus,
  SettingsFieldErrors,
  SettingsFormState,
} from "./settings/settingsTypes";
import { TranslationModelSection } from "./settings/TranslationModelSection";

type ModelRequestKeyMode = "none" | "entered" | "saved";

export interface SettingsDialogProps {
  open: boolean;
  api: {
    request(path: string, options?: RequestInit): Promise<unknown>;
    stripAccessTokenFromUrl(): void;
  };
  settings: Settings;
  availableModels: readonly string[];
  availableLanguages: readonly LanguageOption[];
  canManageSettings: boolean;
  onClose: () => void;
  onSettingsApplied: (settings: Settings) => void;
  onRefreshBootstrap: () => Promise<void>;
  onShowToast: (
    title: string,
    copy?: string,
    state?: ToastState,
  ) => void;
}

export function SettingsDialog({
  open,
  api,
  settings,
  availableModels,
  availableLanguages,
  canManageSettings,
  onClose,
  onSettingsApplied,
  onRefreshBootstrap,
  onShowToast,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const latestSettingsRef = useRef(settings);
  const latestModelsRef = useRef(availableModels);
  const formStateRef = useRef<SettingsFormState>(toForm(settings));
  const dirtyRef = useRef(false);
  const modelRevisionRef = useRef(0);
  const modelsEndpointRef = useRef("");
  const modelsGenerationRef = useRef(0);
  const modelsAbortRef = useRef<AbortController | null>(null);
  const testGenerationRef = useRef(0);
  const testAbortRef = useRef<AbortController | null>(null);

  const [form, setForm] = useState<SettingsFormState>(() => toForm(settings));
  const [models, setModels] = useState<string[]>(() => [...availableModels]);
  const [modelsStatus, setModelsStatus] = useState<LocalizedStatus | null>(null);
  const [testStatus, setTestStatus] = useState<LocalizedStatus | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SettingsFieldErrors>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [saving, setSaving] = useState(false);

  latestSettingsRef.current = settings;
  latestModelsRef.current = availableModels;
  formStateRef.current = form;

  const languages = useMemo(
    () => mergeLanguageOptions(
      availableLanguages,
      form.userLanguage,
      form.targetLanguage,
    ),
    [availableLanguages, form.targetLanguage, form.userLanguage],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      modelsGenerationRef.current += 1;
      modelsAbortRef.current?.abort();
      modelsAbortRef.current = null;
      testGenerationRef.current += 1;
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      setFetchingModels(false);
      setTestingConnection(false);
      setForm(toForm(settings));
      setModels([...availableModels]);
      return;
    }

    const currentSettings = latestSettingsRef.current;
    dirtyRef.current = false;
    modelsEndpointRef.current = "";
    setForm(toForm(currentSettings));
    setModels([...latestModelsRef.current]);
    setModelsStatus(null);
    setTestStatus(null);
    setFieldErrors({});

    const abortController = new AbortController();
    void api.request(apiPaths.settings, {
      signal: abortController.signal,
    }).then((latest) => {
      const nextSettings = normalizeSettings(latest ?? {}, currentSettings);
      onSettingsApplied(nextSettings);
      if (!dirtyRef.current) {
        setForm(toForm(nextSettings));
      }
    }).catch((error) => {
      if (abortController.signal.aborted) {
        return;
      }
      onShowToast(
        t("settings.refreshFailedTitle"),
        friendlyError(error, t("settings.refreshFailedCopy")),
        "error",
      );
    });

    return () => abortController.abort();
  }, [
    api,
    onSettingsApplied,
    onShowToast,
    open,
  ]);

  useEffect(() => {
    const translationRequired = form.translationMode !== "off";
    modelInputRef.current?.setCustomValidity(
      translationRequired && !form.model.trim()
        ? t("settings.modelRequired")
        : "",
    );
  }, [form.model, form.translationMode]);

  useEffect(() => () => {
    modelsAbortRef.current?.abort();
    testAbortRef.current?.abort();
  }, []);

  const markDirty = () => {
    dirtyRef.current = true;
  };

  const invalidateModelsRequest = () => {
    modelsGenerationRef.current += 1;
    modelsAbortRef.current?.abort();
    modelsAbortRef.current = null;
    setFetchingModels(false);
  };

  const invalidateTestRequest = (changed: boolean) => {
    const hadResult = Boolean(testAbortRef.current || testStatus);
    testGenerationRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setTestingConnection(false);
    if (changed && hadResult) {
      setTestStatus({ key: "settings.testChanged" });
    } else if (!changed) {
      setTestStatus(null);
    }
  };

  const updateForm = <Key extends keyof SettingsFormState>(
    key: Key,
    value: SettingsFormState[Key],
  ) => {
    markDirty();
    setForm((current) => {
      const next = { ...current, [key]: value };
      formStateRef.current = next;
      return next;
    });
  };

  const endpointMatchesSaved = (
    endpoint = form.endpoint,
  ) => endpoint.trim() === settings.endpoint.trim();

  const draftApiKey = () => form.apiKey.trim();

  const shouldClearDraftKey = () => (
    form.clearApiKey
    || Boolean(
      settings.apiKeyConfigured
      && !draftApiKey()
      && !endpointMatchesSaved()
    )
  );

  const modelRequestKeyMode = (): ModelRequestKeyMode => {
    if (shouldClearDraftKey()) {
      return "none";
    }
    if (draftApiKey()) {
      return "entered";
    }
    if (settings.apiKeyConfigured && endpointMatchesSaved()) {
      return "saved";
    }
    return "none";
  };

  const handleEndpointChange = (value: string) => {
    invalidateModelsRequest();
    invalidateTestRequest(true);
    setFieldErrors((current) => ({ ...current, endpoint: undefined }));
    updateForm("endpoint", value);
    const endpoint = value.trim();
    if (
      modelsEndpointRef.current
      && modelsEndpointRef.current !== endpoint
    ) {
      setModels([]);
      modelsEndpointRef.current = "";
      setModelsStatus({ key: "settings.endpointChanged" });
    } else if (
      settings.apiKeyConfigured
      && endpoint !== settings.endpoint.trim()
      && !form.apiKey.trim()
    ) {
      setModelsStatus({ key: "settings.endpointChangedNoOldKey" });
    } else {
      setModelsStatus(null);
    }
  };

  const handleModelChange = (value: string) => {
    invalidateTestRequest(true);
    modelRevisionRef.current += 1;
    updateForm("model", value);
    const model = value.trim();
    setModelsStatus(
      !model
        ? null
        : models.includes(model)
          ? {
              key: "settings.selectedReturnedModel",
              values: { model },
              state: "success",
            }
          : { key: "settings.manualModel" },
    );
  };

  const handleApiKeyChange = (value: string) => {
    invalidateModelsRequest();
    invalidateTestRequest(true);
    setFieldErrors((current) => ({ ...current, apiKey: undefined }));
    updateForm("apiKey", value);
    setModelsStatus(
      value.trim()
        ? { key: "settings.newKeyForModels" }
        : null,
    );
  };

  const handleClearApiKeyChange = (checked: boolean) => {
    invalidateModelsRequest();
    invalidateTestRequest(true);
    setFieldErrors((current) => ({ ...current, apiKey: undefined }));
    markDirty();
    setForm((current) => {
      const next = {
        ...current,
        clearApiKey: checked,
        apiKey: checked ? "" : current.apiKey,
      };
      formStateRef.current = next;
      return next;
    });
    setModelsStatus(
      checked ? { key: "settings.clearKeyStatus" } : null,
    );
  };

  const handleTranslationModeChange = (mode: TranslationMode) => {
    updateForm("translationMode", mode);
    setModelsStatus(
      mode === "off"
        ? { key: "settings.modeOffDraft" }
        : null,
    );
  };

  const selectModel = (model: string) => {
    invalidateTestRequest(true);
    modelRevisionRef.current += 1;
    updateForm("model", model);
    setModelsStatus({
      key: "settings.selectedForSave",
      values: { model },
      state: "success",
    });
  };

  const handleModelKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    const visibleModels = modelCatalog(models, form.model);
    if (visibleModels.length === 0) {
      return;
    }
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % visibleModels.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + visibleModels.length)
        % visibleModels.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = visibleModels.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextModel = visibleModels[nextIndex];
    if (!nextModel) {
      return;
    }
    selectModel(nextModel);
    requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-model-index="${nextIndex}"]`,
        )
        ?.focus();
    });
  };

  const fetchAvailableModels = async () => {
    if (!canManageSettings || !validateDiscoveryEndpoint(form.endpoint)) {
      setFieldErrors((current) => ({
        ...current,
        endpoint: "settings.discoveryEndpointInvalid",
      }));
      dialogRef.current?.querySelector<HTMLInputElement>("#api-endpoint")?.focus();
      return;
    }

    setFieldErrors((current) => ({
      ...current,
      endpoint: undefined,
      apiKey: undefined,
    }));
    const endpoint = form.endpoint.trim();
    const requestApiKey = form.apiKey.trim();
    const requestClearKey = shouldClearDraftKey();
    const modelRevision = modelRevisionRef.current;
    const keyMode = modelRequestKeyMode();
    modelsAbortRef.current?.abort();
    const generation = modelsGenerationRef.current + 1;
    modelsGenerationRef.current = generation;
    const abortController = new AbortController();
    modelsAbortRef.current = abortController;
    const payload: ModelListRequest = { endpoint };
    if (requestClearKey) {
      payload.clearApiKey = true;
    } else if (keyMode === "entered") {
      payload.apiKey = requestApiKey;
    }

    markDirty();
    setFetchingModels(true);
    setModelsStatus({
      key: keyMode === "none"
        ? "settings.modelsLoadingNoKey"
        : keyMode === "saved"
          ? "settings.modelsLoadingSavedKey"
          : "settings.modelsLoadingNewKey",
      state: "pending",
    });

    try {
      const response = await api.request(apiPaths.models, {
        method: "POST",
        body: JSON.stringify(payload),
        signal: abortController.signal,
      });
      if (
        abortController.signal.aborted
        || generation !== modelsGenerationRef.current
      ) {
        return;
      }
      const responseRecord = isRecord(response) ? response : null;
      const responseData = responseRecord?.data;
      const dataRecord = isRecord(responseData) ? responseData : null;
      const nextModels = normalizeModelList(firstDefined(
        responseRecord?.models,
        dataRecord?.models,
        responseData,
        Array.isArray(response) ? response : undefined,
      ));
      const latency = numberValue(firstDefined(
        responseRecord?.latencyMs,
        responseRecord?.latency,
        0,
      ));
      const timing = latency > 0 ? ` · ${Math.round(latency)} ms` : "";

      setModels(nextModels);
      modelsEndpointRef.current = endpoint;
      if (nextModels.length === 0) {
        setModelsStatus({ key: "settings.modelsEmpty", state: "error" });
        return;
      }

      const currentModel = formStateRef.current.model.trim();
      const firstModel = nextModels[0];
      if (
        !currentModel
        && modelRevisionRef.current === modelRevision
        && firstModel
      ) {
        updateForm("model", firstModel);
        setModelsStatus({
          key: "settings.modelsFoundSelected",
          values: {
            count: nextModels.length,
            timing,
            model: firstModel,
          },
          includeModelLimit: true,
          state: "success",
        });
      } else {
        setModelsStatus({
          key: currentModel
            ? "settings.modelsFoundPreserved"
            : "settings.modelsFoundCleared",
          values: {
            count: nextModels.length,
            timing,
            model: currentModel,
          },
          includeModelLimit: true,
          state: "success",
        });
      }
    } catch (error) {
      if (
        abortController.signal.aborted
        || generation !== modelsGenerationRef.current
      ) {
        return;
      }
      if (isAuthenticationFailure(error)) {
        const key = keyMode === "none"
          ? "settings.modelsAuthNoKey"
          : "settings.modelsAuthCurrent";
        setModelsStatus({ key, state: "error" });
        setFieldErrors((current) => ({ ...current, apiKey: key }));
      } else {
        setModelsStatus({
          text: friendlyError(error, t("settings.modelsFailed")),
          state: "error",
        });
      }
    } finally {
      if (generation === modelsGenerationRef.current) {
        modelsAbortRef.current = null;
        setFetchingModels(false);
      }
    }
  };

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const translationRequired = canManageSettings
      && form.translationMode !== "off";
    modelInputRef.current?.setCustomValidity(
      translationRequired && !form.model.trim()
        ? t("settings.modelRequired")
        : "",
    );
    if (
      canManageSettings
      && !validateSettings(form, false, setFieldErrors)
    ) {
      formRef.current?.reportValidity();
      return;
    }

    const saveRequest = settingsSaveRequest(
      canManageSettings,
      form,
      settings,
    );
    setSaving(true);
    try {
      const response = await api.request(saveRequest.path, {
        method: "PUT",
        body: JSON.stringify(saveRequest.payload),
      });
      let fallback: Settings = {
        ...settings,
        ...saveRequest.payload,
      };
      if (saveRequest.path === apiPaths.settings) {
        fallback = {
          ...fallback,
          apiKeyConfigured: saveRequest.payload.clearApiKey
            ? false
            : Boolean(
              saveRequest.payload.apiKey
              || settings.apiKeyConfigured
            ),
          accessTokenConfigured: Boolean(
            saveRequest.payload.accessToken
            || settings.accessTokenConfigured,
          ),
        };
      }
      const responseRecord = isRecord(response) ? response : null;
      const nextSettings = normalizeSettings(
        responseRecord?.settings ?? response ?? fallback,
        settings,
      );
      onSettingsApplied(nextSettings);
      try {
        await onRefreshBootstrap();
        api.stripAccessTokenFromUrl();
      } catch {
        // A bind or port change may restart the local server first.
      }
      onClose();
      const restartScheduled = Boolean(
        responseRecord?.restartScheduled
        || responseRecord?.restartRequired,
      );
      onShowToast(
        t("settings.appliedTitle"),
        restartScheduled
          ? t("settings.appliedRestart")
          : t("settings.appliedRoute"),
      );
    } catch (error) {
      onShowToast(
        t("settings.saveFailedTitle"),
        friendlyError(error, t("settings.saveFailedCopy")),
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    modelInputRef.current?.setCustomValidity(
      !form.model.trim() ? t("settings.modelRequired") : "",
    );
    if (!canManageSettings || !validateSettings(form, true, setFieldErrors)) {
      formRef.current?.reportValidity();
      return;
    }

    setFieldErrors((current) => ({ ...current, apiKey: undefined }));
    const endpoint = form.endpoint.trim();
    const model = form.model.trim();
    const requestApiKey = form.apiKey.trim();
    const requestClearKey = shouldClearDraftKey();
    const keyMode = form.clearApiKey ? "none" : modelRequestKeyMode();
    testAbortRef.current?.abort();
    const generation = testGenerationRef.current + 1;
    testGenerationRef.current = generation;
    const abortController = new AbortController();
    testAbortRef.current = abortController;
    setTestingConnection(true);
    setTestStatus({
      key: keyMode === "none"
        ? "settings.testNoKey"
        : keyMode === "saved"
          ? "settings.testSavedKey"
          : "settings.testNewKey",
      state: "pending",
    });

    const payload: ConnectionTestRequest = { endpoint, model };
    if (requestClearKey) {
      payload.clearApiKey = true;
    } else if (requestApiKey) {
      payload.apiKey = requestApiKey;
    }

    try {
      const result = await api.request(apiPaths.test, {
        method: "POST",
        body: JSON.stringify(payload),
        signal: abortController.signal,
      });
      if (
        abortController.signal.aborted
        || generation !== testGenerationRef.current
      ) {
        return;
      }
      const resultRecord = isRecord(result) ? result : null;
      const latency = numberValue(firstDefined(
        resultRecord?.latencyMs,
        resultRecord?.latency,
        0,
      ));
      const testedModel = String(firstDefined(
        resultRecord?.model,
        model,
      ));
      setTestStatus({
        key: latency > 0
          ? "settings.testSuccessLatency"
          : "settings.testSuccess",
        values: {
          model: testedModel,
          latency: Math.round(latency),
        },
        state: "success",
      });
    } catch (error) {
      if (
        abortController.signal.aborted
        || generation !== testGenerationRef.current
      ) {
        return;
      }
      if (isAuthenticationFailure(error)) {
        const key = keyMode === "none"
          ? "settings.testAuthNoKey"
          : "settings.testAuthCurrent";
        setTestStatus({ key, state: "error" });
        setFieldErrors((current) => ({ ...current, apiKey: key }));
      } else {
        setTestStatus({
          text: friendlyError(error, t("settings.testFailed")),
          state: "error",
        });
      }
    } finally {
      if (generation === testGenerationRef.current) {
        testAbortRef.current = null;
        setTestingConnection(false);
      }
    }
  };

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left
      || event.clientX > bounds.right
      || event.clientY < bounds.top
      || event.clientY > bounds.bottom
    ) {
      onClose();
    }
  };

  const defaultModelsStatus = modelStatusFallback(
    form,
    settings,
    models,
  );
  const activeModelsStatus = modelsStatus ?? defaultModelsStatus;
  const modelsStatusText = localizedStatusText(activeModelsStatus, models.length);
  const testStatusText = testStatus
    ? localizedStatusText(testStatus, models.length)
    : "";
  const apiKeyHint = apiKeyHintText(form, settings);
  const accessTokenHint = settings.accessTokenConfigured
    ? t("settings.accessTokenConfigured")
    : t("settings.accessTokenGenerated");

  const modelComplete = !canManageSettings
    || (Boolean(form.model.trim())
      && Boolean(form.endpoint.trim()));
  const navItems: ReadonlyArray<{
    targetId: string;
    label: string;
    complete: boolean;
  }> = [
    {
      targetId: "settings-section-model",
      label: t("settings.sectionMode"),
      complete: true,
    },
    {
      targetId: "settings-section-model",
      label: canManageSettings
        ? t("settings.sectionModel")
        : t("settings.modeOff"),
      complete: modelComplete,
    },
    {
      targetId: "settings-section-language",
      label: t("settings.sectionLanguage"),
      complete: Boolean(form.userLanguage.trim()),
    },
    ...(canManageSettings
      ? [{
          targetId: "settings-section-lan",
          label: t("settings.sectionLan"),
          complete: settings.accessTokenConfigured,
        }]
      : []),
  ];

  const scrollToSection = (targetId: string) => {
    const prefersReducedMotion = typeof matchMedia === "function"
      && matchMedia("(prefers-reduced-motion: reduce)").matches;
    dialogRef.current
      ?.querySelector(`#${targetId}`)
      ?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
  };

  return (
    <dialog
      ref={dialogRef}
      className="settings-drawer"
      id="settings-dialog"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={handleDialogClick}
    >
      <form ref={formRef} id="settings-form" onSubmit={saveSettings}>
        <header className="drawer-header">
          <div>
            <span className="drawer-header__index">{t("label.control")}</span>
            <h2 id="settings-title">{t("settings.title")}</h2>
            <ol
              className="drawer-section-nav"
              aria-label={t("settings.navSection")}
            >
              {navItems.map((item) => (
                <li
                  key={item.label}
                  data-complete={item.complete || undefined}
                >
                  <i aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => scrollToSection(item.targetId)}
                  >
                    {item.label}
                  </button>
                  <span className="sr-only">
                    {item.complete
                      ? t("settings.navStatusReady")
                      : t("settings.navStatusPending")}
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <button
            className="icon-button"
            id="close-settings"
            type="button"
            aria-label={t("action.closeSettings")}
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className="drawer-body">
          <p className="drawer-intro">
            {t(
              canManageSettings
                ? "settings.intro"
                : "settings.lanIntro",
            )}
          </p>

          <TranslationModelSection
            form={form}
            showProviderSettings={canManageSettings}
            models={models}
            modelsStatus={modelsStatusText}
            modelsStatusState={activeModelsStatus.state}
            endpointError={
              fieldErrors.endpoint ? t(fieldErrors.endpoint) : undefined
            }
            apiKeyError={
              fieldErrors.apiKey ? t(fieldErrors.apiKey) : undefined
            }
            apiKeyHint={apiKeyHint}
            fetchModelsLabel={
              models.length > 0
                ? t("action.refreshModels")
                : t("action.fetchModels")
            }
            fetchingModels={fetchingModels}
            modelInputRef={modelInputRef}
            onEndpointChange={handleEndpointChange}
            onModelChange={handleModelChange}
            onApiKeyChange={handleApiKeyChange}
            onClearApiKeyChange={handleClearApiKeyChange}
            onTranslationModeChange={handleTranslationModeChange}
            onFetchModels={() => void fetchAvailableModels()}
            onSelectModel={selectModel}
            onModelKeyDown={handleModelKeyDown}
          />

          <LanguageRouteSection
            form={form}
            languages={languages}
            onUserLanguageChange={(value) => updateForm("userLanguage", value)}
            onTargetLanguageChange={(value) => (
              updateForm("targetLanguage", value)
            )}
          />

          {canManageSettings ? (
            <LanAccessSection
              form={form}
              readOnly={false}
              portError={fieldErrors.port ? t(fieldErrors.port) : undefined}
              accessTokenHint={accessTokenHint}
              onBindAddressChange={(value) => updateForm("bindAddress", value)}
              onPortChange={(value) => {
                setFieldErrors((current) => ({
                  ...current,
                  port: undefined,
                }));
                updateForm("port", value);
              }}
              onAccessTokenChange={(value) => updateForm("accessToken", value)}
            />
          ) : null}
        </div>

        <footer className="drawer-footer">
          {canManageSettings ? (
            <div
              className="test-result"
              id="test-result"
              role="status"
              aria-live="polite"
              data-state={testStatus?.state}
            >
              {testStatusText}
            </div>
          ) : null}
          <div
            className="drawer-footer__actions"
            id="settings-actions"
          >
            {canManageSettings ? (
              <button
                className="secondary-button"
                id="test-api"
                type="button"
                data-loading={testingConnection || undefined}
                disabled={testingConnection || saving}
                onClick={() => void testConnection()}
              >
                {t("action.testModel")}
              </button>
            ) : null}
            <button
              className="primary-button"
              id="save-settings"
              type="submit"
              data-loading={saving || undefined}
              disabled={saving || testingConnection}
            >
              {t("action.saveSettings")}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

function toForm(settings: Readonly<Settings>): SettingsFormState {
  return {
    endpoint: settings.endpoint || "",
    model: settings.model || "",
    apiKey: "",
    clearApiKey: false,
    translationMode: settings.translationMode,
    userLanguage: settings.userLanguage,
    targetLanguage: settings.targetLanguage,
    bindAddress: settings.bindAddress,
    port: String(settings.port),
    accessToken: "",
  };
}

function mergeLanguageOptions(
  available: readonly LanguageOption[],
  ...selectedCodes: readonly string[]
): LanguageOption[] {
  const options = new Map<string, string>();
  for (const [code, label] of Object.entries(languageLabels)) {
    if (code !== "auto") {
      options.set(code, label);
    }
  }
  for (const language of available) {
    options.set(language.code, language.label || language.code);
  }
  for (const code of selectedCodes) {
    if (code && !options.has(code)) {
      options.set(code, code === "auto" ? t("language.auto") : code);
    }
  }
  return Array.from(options, ([code, label]) => ({ code, label }));
}

function modelCatalog(
  models: readonly string[],
  selectedModel: string,
): string[] {
  const visible = models.slice(0, maxVisibleModels);
  if (
    selectedModel
    && models.includes(selectedModel)
    && !visible.includes(selectedModel)
  ) {
    visible.push(selectedModel);
  }
  return visible;
}

function modelStatusFallback(
  form: Readonly<SettingsFormState>,
  settings: Readonly<Settings>,
  models: readonly string[],
): LocalizedStatus {
  if (form.translationMode === "off") {
    return { key: "settings.modeOffDraft" };
  }
  if (models.length > 0) {
    return {
      key: "settings.modelsAvailable",
      values: { count: models.length },
      includeModelLimit: true,
      state: "success",
    };
  }
  if (!form.model.trim()) {
    return {
      key: settings.apiKeyConfigured
        && form.endpoint.trim() === settings.endpoint.trim()
        ? "settings.modelMissingSavedKey"
        : "settings.modelMissingNoKey",
    };
  }
  return { key: "settings.manualModelCurrent" };
}

function localizedStatusText(
  status: LocalizedStatus,
  modelCount: number,
): string {
  if (status.text !== undefined) {
    return status.text;
  }
  if (!status.key) {
    return "";
  }
  const limit = status.includeModelLimit && modelCount > maxVisibleModels
    ? t("settings.modelLimit", { limit: maxVisibleModels })
    : "";
  return t(status.key, {
    ...status.values,
    limit,
  });
}

function apiKeyHintText(
  form: Readonly<SettingsFormState>,
  settings: Readonly<Settings>,
): string {
  if (form.clearApiKey) {
    return t("settings.keyClearPending");
  }
  if (form.apiKey.trim()) {
    return t("settings.keyReplacePending");
  }
  if (
    settings.apiKeyConfigured
    && form.translationMode === "off"
    && !form.endpoint.trim()
  ) {
    return t("settings.keyPreservedWhileDisabled");
  }
  if (
    settings.apiKeyConfigured
    && form.endpoint.trim() !== settings.endpoint.trim()
  ) {
    return t("settings.keyDroppedForEndpoint");
  }
  if (settings.apiKeyConfigured) {
    return t("settings.keySaved");
  }
  return endpointLikelyRequiresKey(form.endpoint)
    ? t("settings.keyMissingLikely")
    : t("settings.keyMissingOptional");
}

function validateSettings(
  form: Readonly<SettingsFormState>,
  apiOnly: boolean,
  setErrors: (
    value: SettingsFieldErrors
    | ((current: SettingsFieldErrors) => SettingsFieldErrors),
  ) => void,
): boolean {
  const errors: SettingsFieldErrors = {};
  const requiresTranslation = apiOnly || form.translationMode !== "off";
  const endpointValue = form.endpoint.trim();
  if (requiresTranslation || endpointValue) {
    if (!validateDiscoveryEndpoint(endpointValue)) {
      errors.endpoint = "settings.endpointInvalid";
    }
  }
  const modelValid = !requiresTranslation || Boolean(form.model.trim());
  const port = Number(form.port);
  if (
    !apiOnly
    && (!Number.isInteger(port) || port < 1024 || port > 65535)
  ) {
    errors.port = "settings.portInvalid";
  }
  setErrors(errors);
  return !errors.endpoint && !errors.port && modelValid;
}

function validateDiscoveryEndpoint(value: string): boolean {
  try {
    const endpoint = new URL(value.trim());
    return endpoint.protocol === "http:" || endpoint.protocol === "https:";
  } catch {
    return false;
  }
}

function settingsPayload(
  form: Readonly<SettingsFormState>,
  settings: Readonly<Settings>,
): SettingsDraft {
  const endpoint = form.endpoint.trim();
  const model = form.model.trim();
  const payload: SettingsDraft = {
    userLanguage: form.userLanguage,
    targetLanguage: form.targetLanguage,
    translationMode: form.translationMode,
    bindAddress: form.bindAddress,
    port: Number(form.port),
  };
  if (form.translationMode !== "off" || endpoint) {
    payload.endpoint = endpoint;
  }
  if (form.translationMode !== "off" || model) {
    payload.model = model;
  }
  const apiKey = form.apiKey.trim();
  const endpointChanged = Boolean(endpoint)
    && endpoint !== settings.endpoint.trim();
  if (
    form.clearApiKey
    || (settings.apiKeyConfigured && !apiKey && endpointChanged)
  ) {
    payload.clearApiKey = true;
  } else if (apiKey) {
    payload.apiKey = apiKey;
  }
  if (form.accessToken) {
    payload.accessToken = form.accessToken;
  }
  return payload;
}

type SettingsSaveRequest =
  | {
    path: typeof apiPaths.settings;
    payload: SettingsDraft;
  }
  | {
    path: typeof apiPaths.preferences;
    payload: TranslationPreferencesDraft;
  };

export function settingsSaveRequest(
  canManageSettings: boolean,
  form: Readonly<SettingsFormState>,
  settings: Readonly<Settings>,
): SettingsSaveRequest {
  if (canManageSettings) {
    return {
      path: apiPaths.settings,
      payload: settingsPayload(form, settings),
    };
  }
  return {
    path: apiPaths.preferences,
    payload: {
      userLanguage: form.userLanguage,
      targetLanguage: form.targetLanguage,
      translationMode: form.translationMode,
    },
  };
}

function endpointLikelyRequiresKey(endpoint: string): boolean {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    return host === "api.openai.com"
      || host.endsWith(".openai.azure.com")
      || host === "api.deepseek.com"
      || host === "api.groq.com"
      || host === "api.mistral.ai"
      || host === "api.x.ai"
      || host === "openrouter.ai"
      || host === "generativelanguage.googleapis.com";
  } catch {
    return false;
  }
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isAuthenticationFailure(error: unknown): boolean {
  const status = error instanceof ApiError
    ? error.status
    : isRecord(error) && typeof error.status === "number"
      ? error.status
      : undefined;
  const message = error instanceof Error
    ? error.message
    : isRecord(error) && typeof error.message === "string"
      ? error.message
      : "";
  return status === 401
    || status === 403
    || /(?:http\s*)?(?:401|403)|unauthori[sz]ed|forbidden/i.test(message);
}

function friendlyError(error: unknown, fallback: string): string {
  const status = error instanceof ApiError
    ? error.status
    : isRecord(error) && typeof error.status === "number"
      ? error.status
      : undefined;
  if (status === 401 || status === 403) {
    return t("error.accessDenied");
  }
  if (status === 429) {
    return t("error.rateLimited");
  }
  return error instanceof Error && error.message
    ? error.message
    : fallback;
}
