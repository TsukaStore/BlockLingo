import {
  API_PATHS,
  DEFAULT_SETTINGS,
  LANGUAGE_LABELS,
  MAX_VISIBLE_MODELS,
} from "../constants";
import {
  clearFieldError,
  requiredElementById,
  setButtonLoading,
  setFieldError,
} from "../dom";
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
} from "../types";

type ModelRequestKeyMode = "none" | "entered" | "saved";
type ModelStatus = "idle" | "pending" | "success" | "error";
type ToastState = "success" | "error";

export interface SettingsDialogApi {
  request(path: string, options?: RequestInit): Promise<unknown>;
}

export interface SettingsDialogOptions {
  api: SettingsDialogApi;
  initialSettings?: Readonly<Settings>;
  availableModels?: unknown;
  availableLanguages?: readonly LanguageOption[];
  canManageSettings?: boolean;
  onSettingsApplied?: (settings: Settings) => void;
  refreshBootstrap?: () => void | Promise<void>;
  stripAccessTokenFromUrl?: () => void;
  showToast?: (
    title: string,
    copy?: string,
    state?: ToastState,
  ) => void;
}

export interface SettingsDialogUpdate {
  settings?: Readonly<Settings>;
  availableModels?: unknown;
  availableLanguages?: readonly LanguageOption[];
  canManageSettings?: boolean;
  populateForm?: boolean;
}

interface SettingsDialogElements {
  openButton: HTMLButtonElement;
  dialog: HTMLDialogElement;
  closeButton: HTMLButtonElement;
  form: HTMLFormElement;
  accessNote: HTMLElement;
  apiEndpoint: HTMLInputElement;
  apiEndpointError: HTMLElement;
  apiModel: HTMLInputElement;
  modelOptions: HTMLDataListElement;
  fetchModels: HTMLButtonElement;
  fetchModelsLabel: HTMLElement;
  modelsStatus: HTMLElement;
  modelCatalog: HTMLElement;
  apiKey: HTMLInputElement;
  apiKeyState: HTMLElement;
  apiKeyError: HTMLElement;
  clearApiKey: HTMLInputElement;
  translationEnabled: HTMLInputElement;
  userLanguage: HTMLSelectElement;
  targetLanguage: HTMLSelectElement;
  bindAddress: HTMLSelectElement;
  serverPort: HTMLInputElement;
  serverPortError: HTMLElement;
  accessToken: HTMLInputElement;
  accessTokenState: HTMLElement;
  testApi: HTMLButtonElement;
  testResult: HTMLElement;
  actions: HTMLElement;
  saveSettings: HTMLButtonElement;
}

export class SettingsDialog {
  private readonly elements: SettingsDialogElements;
  private readonly document: Document;
  private settings: Settings;
  private availableModels: string[];
  private availableLanguages: LanguageOption[];
  private canManageSettings: boolean;
  private settingsFormDirty = false;
  private modelsEndpoint = "";
  private modelInputRevision = 0;
  private modelsRequestGeneration = 0;
  private modelsAbortController: AbortController | null = null;
  private testRequestGeneration = 0;
  private testAbortController: AbortController | null = null;

  constructor(
    private readonly options: SettingsDialogOptions,
    root: Document = document,
  ) {
    this.elements = collectElements(root);
    this.document = this.elements.dialog.ownerDocument;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...options.initialSettings,
    };
    this.availableModels = normalizeModelList(options.availableModels);
    this.availableLanguages = normalizeLanguages(options.availableLanguages);
    this.canManageSettings = options.canManageSettings ?? true;

    this.bindEvents();
    this.updateManagePermission();
    this.populateSettingsForm();
  }

  isOpen(): boolean {
    return this.elements.dialog.open;
  }

  getSettings(): Settings {
    return { ...this.settings };
  }

  update(update: SettingsDialogUpdate): void {
    if (update.availableModels !== undefined) {
      this.availableModels = normalizeModelList(update.availableModels);
    }
    if (update.availableLanguages !== undefined) {
      this.availableLanguages = normalizeLanguages(update.availableLanguages);
    }
    if (update.canManageSettings !== undefined) {
      this.canManageSettings = update.canManageSettings;
      this.updateManagePermission();
    }

    const hasSettings = update.settings !== undefined;
    if (update.settings) {
      this.settings = {
        ...this.settings,
        ...update.settings,
      };
    }

    this.hydrateOptions();
    const shouldPopulate = update.populateForm
      ?? (hasSettings && !this.elements.dialog.open);
    if (shouldPopulate) {
      this.populateSettingsForm();
    }
  }

  async open(): Promise<void> {
    this.populateSettingsForm();
    this.settingsFormDirty = false;
    if (!this.elements.dialog.open) {
      this.elements.dialog.showModal();
    }

    try {
      const latest = await this.options.api.request(API_PATHS.settings);
      const nextSettings = normalizeSettings(latest ?? {}, this.settings);
      this.update({
        settings: nextSettings,
        populateForm: !this.settingsFormDirty,
      });
      this.options.onSettingsApplied?.({ ...nextSettings });
    } catch (error) {
      this.showToast(
        "设置未能刷新",
        friendlyError(error, "已显示上次获取的设置。"),
        "error",
      );
    }
  }

  close(): void {
    this.elements.dialog.close();
  }

  private bindEvents(): void {
    this.elements.openButton.addEventListener("click", () => {
      void this.open();
    });
    this.elements.closeButton.addEventListener("click", () => {
      this.close();
    });
    this.elements.dialog.addEventListener("click", (event) => {
      if (event.target !== this.elements.dialog) {
        return;
      }
      const bounds = this.elements.dialog.getBoundingClientRect();
      if (
        event.clientX < bounds.left
        || event.clientX > bounds.right
        || event.clientY < bounds.top
        || event.clientY > bounds.bottom
      ) {
        this.close();
      }
    });
    this.elements.dialog.addEventListener("close", () => {
      this.invalidateModelsRequest();
      this.invalidateTestRequest();
    });
    this.elements.form.addEventListener("submit", (event) => {
      void this.save(event);
    });
    this.elements.testApi.addEventListener("click", () => {
      void this.testConnection();
    });
    this.elements.fetchModels.addEventListener("click", () => {
      void this.fetchAvailableModels();
    });

    this.elements.clearApiKey.addEventListener("change", () => {
      this.invalidateModelsRequest();
      this.invalidateTestRequest({ changed: true });
      this.elements.apiKey.disabled =
        !this.canManageSettings || this.elements.clearApiKey.checked;
      if (this.elements.clearApiKey.checked) {
        this.elements.apiKey.value = "";
      }
      clearFieldError(this.elements.apiKey, this.elements.apiKeyError);
      this.updateApiKeyHint();
      if (this.elements.clearApiKey.checked) {
        this.setModelsStatus(
          "已选择清除密钥；下一次获取模型将不携带密钥。",
        );
      } else {
        this.resetModelDiscoveryHint();
      }
    });
    this.elements.translationEnabled.addEventListener("change", () => {
      this.updateTranslationFormRequirement();
      this.updateApiKeyHint();
    });
    this.elements.form.addEventListener("input", () => {
      this.settingsFormDirty = true;
    });
    this.elements.form.addEventListener("change", () => {
      this.settingsFormDirty = true;
    });
    this.elements.apiEndpoint.addEventListener("input", () => {
      this.handleEndpointInput();
    });
    this.elements.apiModel.addEventListener("input", () => {
      this.handleModelInput();
    });
    this.elements.apiKey.addEventListener("input", () => {
      this.handleApiKeyInput();
    });
    this.elements.serverPort.addEventListener("input", () => {
      clearFieldError(
        this.elements.serverPort,
        this.elements.serverPortError,
      );
    });
  }

  private updateManagePermission(): void {
    const readOnly = !this.canManageSettings;
    this.elements.openButton.hidden = false;
    this.elements.openButton.querySelector("span")?.replaceChildren(
      readOnly ? "查看设置" : "调谐设置",
    );
    this.elements.openButton.title = readOnly
      ? "查看设置（只读）"
      : "调谐设置";
    this.elements.openButton.setAttribute(
      "aria-label",
      readOnly ? "查看设置（只读）" : "调谐设置",
    );
    this.elements.dialog.dataset.readOnly = String(readOnly);
    this.elements.accessNote.hidden = !readOnly;
    this.elements.actions.hidden = readOnly;

    const managedControls: Array<
      HTMLInputElement | HTMLSelectElement | HTMLButtonElement
    > = [
      this.elements.apiEndpoint,
      this.elements.apiModel,
      this.elements.fetchModels,
      this.elements.apiKey,
      this.elements.clearApiKey,
      this.elements.translationEnabled,
      this.elements.userLanguage,
      this.elements.targetLanguage,
      this.elements.bindAddress,
      this.elements.serverPort,
      this.elements.accessToken,
      this.elements.testApi,
      this.elements.saveSettings,
    ];
    for (const control of managedControls) {
      control.disabled = readOnly;
    }
    if (!readOnly) {
      this.elements.apiKey.disabled = this.elements.clearApiKey.checked;
    }
    for (
      const button of
        this.elements.modelCatalog.querySelectorAll<HTMLButtonElement>("button")
    ) {
      button.disabled = readOnly;
    }
  }

  private handleEndpointInput(): void {
    this.invalidateModelsRequest();
    this.invalidateTestRequest({ changed: true });
    clearFieldError(
      this.elements.apiEndpoint,
      this.elements.apiEndpointError,
    );
    this.updateApiKeyHint();

    const endpoint = this.elements.apiEndpoint.value.trim();
    if (this.modelsEndpoint && this.modelsEndpoint !== endpoint) {
      this.availableModels = [];
      this.modelsEndpoint = "";
      this.hydrateOptions();
      this.elements.fetchModelsLabel.textContent = "获取模型";
      this.setModelsStatus(
        "端点已更改。可从新端点获取模型，手动模型名不会被覆盖。",
      );
    } else if (
      this.settings.apiKeyConfigured
      && !this.draftEndpointMatchesSaved()
      && !this.draftApiKeyValue()
    ) {
      this.setModelsStatus(
        "端点已更改。获取模型将不携带旧密钥；需要鉴权时请输入新密钥。",
      );
    } else {
      this.resetModelDiscoveryHint();
    }
  }

  private handleModelInput(): void {
    this.invalidateTestRequest({ changed: true });
    this.modelInputRevision += 1;
    this.elements.apiModel.setCustomValidity("");
    this.renderModelCatalog();

    const model = this.elements.apiModel.value.trim();
    if (!model) {
      this.resetModelDiscoveryHint();
    } else if (this.availableModels.includes(model)) {
      this.setModelsStatus(`已选择端点返回的 ${model}。`, "success");
    } else {
      this.setModelsStatus(
        "使用手动模型名；获取或刷新列表不会覆盖此值。",
      );
    }
  }

  private handleApiKeyInput(): void {
    this.invalidateModelsRequest();
    this.invalidateTestRequest({ changed: true });
    clearFieldError(this.elements.apiKey, this.elements.apiKeyError);
    this.updateApiKeyHint();
    if (this.draftApiKeyValue()) {
      this.setModelsStatus(
        "已输入新密钥；下次获取模型会使用它，但不会自动保存。",
      );
    } else {
      this.resetModelDiscoveryHint();
    }
  }

  private setModelsStatus(
    message: string,
    status: ModelStatus = "idle",
  ): void {
    this.elements.modelsStatus.textContent = message;
    if (status === "idle") {
      delete this.elements.modelsStatus.dataset.state;
    } else {
      this.elements.modelsStatus.dataset.state = status;
    }
  }

  private modelCatalogLimitNote(
    count = this.availableModels.length,
  ): string {
    return count > MAX_VISIBLE_MODELS
      ? ` 列表展示前 ${MAX_VISIBLE_MODELS} 个，输入框可检索全部。`
      : "";
  }

  private renderModelCatalog(): void {
    const selected = this.elements.apiModel.value.trim();
    const visibleModels = this.availableModels.slice(0, MAX_VISIBLE_MODELS);
    if (
      selected
      && this.availableModels.includes(selected)
      && !visibleModels.includes(selected)
    ) {
      visibleModels.push(selected);
    }

    this.elements.modelCatalog.replaceChildren();
    this.elements.modelCatalog.hidden = visibleModels.length === 0;
    const selectedIndex = visibleModels.indexOf(selected);
    const tabStopIndex = selectedIndex >= 0 ? selectedIndex : 0;

    visibleModels.forEach((model, index) => {
      const button = this.document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "radio");
      button.dataset.model = model;
      button.textContent = model;
      button.title = model;
      button.tabIndex = index === tabStopIndex ? 0 : -1;
      button.disabled = !this.canManageSettings;
      button.setAttribute("aria-checked", String(model === selected));
      button.addEventListener("click", () => {
        this.selectCatalogModel(button);
      });
      button.addEventListener("keydown", (event) => {
        this.moveWithinModelCatalog(event);
      });
      this.elements.modelCatalog.append(button);
    });
  }

  private selectCatalogModel(
    button: HTMLButtonElement,
    options: { focus?: boolean } = {},
  ): void {
    const model = button.dataset.model;
    if (!model) {
      return;
    }

    this.invalidateTestRequest({ changed: true });
    this.elements.apiModel.value = model;
    this.elements.apiModel.setCustomValidity("");
    this.settingsFormDirty = true;
    this.modelInputRevision += 1;
    for (
      const candidate of
        this.elements.modelCatalog.querySelectorAll<HTMLButtonElement>("button")
    ) {
      const selected = candidate === button;
      candidate.setAttribute("aria-checked", String(selected));
      candidate.tabIndex = selected ? 0 : -1;
    }
    if (options.focus) {
      button.focus();
    }
    this.setModelsStatus(
      `已选择 ${model}；保存设置后用于翻译。`,
      "success",
    );
  }

  private moveWithinModelCatalog(event: KeyboardEvent): void {
    const buttons = Array.from(
      this.elements.modelCatalog.querySelectorAll<HTMLButtonElement>("button"),
    );
    if (buttons.length === 0) {
      return;
    }

    const current = event.currentTarget;
    if (!(current instanceof HTMLButtonElement)) {
      return;
    }
    const currentIndex = buttons.indexOf(current);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = buttons.length - 1;
    } else {
      return;
    }

    const nextButton = buttons[nextIndex];
    if (!nextButton) {
      return;
    }
    event.preventDefault();
    this.selectCatalogModel(nextButton, { focus: true });
  }

  private hydrateOptions(): void {
    for (const language of this.availableLanguages) {
      ensureSelectOption(
        this.elements.userLanguage,
        language.code,
        language.label,
      );
      ensureSelectOption(
        this.elements.targetLanguage,
        language.code,
        language.label,
      );
    }
    ensureSelectOption(
      this.elements.userLanguage,
      this.settings.userLanguage,
      this.languageLabel(this.settings.userLanguage),
    );
    ensureSelectOption(
      this.elements.targetLanguage,
      this.settings.targetLanguage,
      this.languageLabel(this.settings.targetLanguage),
    );

    this.availableModels = normalizeModelList(this.availableModels);
    this.elements.modelOptions.replaceChildren();
    for (const model of this.availableModels) {
      const option = this.document.createElement("option");
      option.value = model;
      if (option.value) {
        this.elements.modelOptions.append(option);
      }
    }
    this.renderModelCatalog();
  }

  private languageLabel(code: string): string {
    if (!code) {
      return "自动识别";
    }
    const exactLabel = LANGUAGE_LABELS[code];
    if (exactLabel) {
      return exactLabel;
    }
    const baseCode = code.split(/[-_]/)[0] ?? "";
    const baseLabel = LANGUAGE_LABELS[baseCode];
    if (baseLabel) {
      return baseLabel;
    }
    return this.availableLanguages.find((language) => language.code === code)
      ?.label ?? code;
  }

  private updateApiKeyHint(): void {
    const entered = this.draftApiKeyValue().length > 0;
    if (this.elements.clearApiKey.checked) {
      this.elements.apiKeyState.textContent =
        "保存后会清除密钥；获取模型与测试都会按无密钥草稿执行。";
      return;
    }
    if (entered) {
      this.elements.apiKeyState.textContent =
        "已输入新密钥；可直接获取模型或测试，保存后替换旧值。";
      return;
    }
    if (
      this.settings.apiKeyConfigured
      && !this.elements.translationEnabled.checked
      && !this.elements.apiEndpoint.value.trim()
    ) {
      this.elements.apiKeyState.textContent =
        "翻译已关闭且端点为空；保存时会保留原端点与已保存密钥。";
      return;
    }
    if (
      this.settings.apiKeyConfigured
      && !this.draftEndpointMatchesSaved()
    ) {
      this.elements.apiKeyState.textContent =
        "端点已更改。为防止泄漏，旧密钥不会发送或保留；需要鉴权时请输入新密钥。";
      return;
    }
    if (this.settings.apiKeyConfigured) {
      this.elements.apiKeyState.textContent =
        "已安全保存。留空会继续使用；输入新值将替换。";
      return;
    }
    this.elements.apiKeyState.textContent = endpointLikelyRequiresKey(
      this.elements.apiEndpoint.value,
    )
      ? "尚未保存密钥；当前端点通常需要鉴权。"
      : "尚未保存密钥；免鉴权端点可留空。";
  }

  private resetModelDiscoveryHint(): void {
    this.elements.fetchModelsLabel.textContent =
      this.availableModels.length > 0 ? "刷新模型" : "获取模型";
    this.renderModelCatalog();
    if (this.availableModels.length > 0) {
      this.setModelsStatus(
        `可用模型：${this.availableModels.length} 个。选择列表不会覆盖手动输入。${this.modelCatalogLimitNote()}`,
        "success",
      );
    } else if (!this.elements.apiModel.value.trim()) {
      this.setModelsStatus(
        this.settings.apiKeyConfigured && this.draftEndpointMatchesSaved()
          ? "尚未选择模型。可使用已保存密钥获取，或直接填写模型名。"
          : "尚未选择模型。可直接获取；密钥留空时，请求不会携带密钥。",
      );
    } else {
      this.setModelsStatus(
        "当前使用手动模型名；可获取列表进行核对或切换。",
      );
    }
  }

  private updateTranslationFormRequirement(): void {
    const required = this.elements.translationEnabled.checked;
    this.elements.apiEndpoint.required = required;
    this.elements.apiModel.required = required;
    if (!required) {
      clearFieldError(
        this.elements.apiEndpoint,
        this.elements.apiEndpointError,
      );
      this.elements.apiModel.setCustomValidity("");
      this.setModelsStatus(
        "聊天翻译已在此草稿中关闭，消息将原文直发；仍可获取模型或测试连接。",
      );
    } else {
      this.resetModelDiscoveryHint();
    }
  }

  private populateSettingsForm(): void {
    if (
      this.modelsEndpoint
      && this.modelsEndpoint !== this.settings.endpoint
    ) {
      this.availableModels = [];
      this.modelsEndpoint = "";
    }
    this.hydrateOptions();
    this.elements.apiEndpoint.value = this.settings.endpoint || "";
    this.elements.apiModel.value = this.settings.model || "";
    this.elements.apiModel.setCustomValidity("");
    this.elements.apiKey.value = "";
    this.elements.clearApiKey.checked = false;
    this.elements.translationEnabled.checked =
      this.settings.translationEnabled;
    this.elements.apiKey.disabled = !this.canManageSettings;
    clearFieldError(this.elements.apiKey, this.elements.apiKeyError);
    this.updateApiKeyHint();

    this.elements.userLanguage.value = this.settings.userLanguage;
    this.elements.targetLanguage.value = this.settings.targetLanguage;
    ensureSelectOption(
      this.elements.bindAddress,
      this.settings.bindAddress,
      this.settings.bindAddress,
    );
    this.elements.bindAddress.value = this.settings.bindAddress;
    this.elements.serverPort.value = String(this.settings.port);

    this.elements.accessToken.value = "";
    this.elements.accessTokenState.textContent =
      this.settings.accessTokenConfigured
        ? "已设置访问口令；输入至少 16 个字符即可安全轮换。"
        : "访问口令由游戏自动生成；输入至少 16 个字符可轮换。";

    clearFieldError(
      this.elements.apiEndpoint,
      this.elements.apiEndpointError,
    );
    clearFieldError(
      this.elements.serverPort,
      this.elements.serverPortError,
    );
    this.elements.testResult.textContent = "";
    delete this.elements.testResult.dataset.state;
    this.resetModelDiscoveryHint();
    this.updateTranslationFormRequirement();
    this.updateManagePermission();
  }

  private validate(options: { apiOnly?: boolean } = {}): boolean {
    const apiOnly = options.apiOnly ?? false;
    clearFieldError(
      this.elements.apiEndpoint,
      this.elements.apiEndpointError,
    );
    clearFieldError(
      this.elements.serverPort,
      this.elements.serverPortError,
    );
    let valid = true;

    const requiresTranslationConfig =
      apiOnly || this.elements.translationEnabled.checked;
    const endpointValue = this.elements.apiEndpoint.value.trim();
    if (requiresTranslationConfig || endpointValue) {
      try {
        const endpoint = new URL(endpointValue);
        if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
          throw new Error("Unsupported API endpoint protocol");
        }
      } catch {
        setFieldError(
          this.elements.apiEndpoint,
          this.elements.apiEndpointError,
          "API 端点需要是完整的 http:// 或 https:// 地址。",
        );
        valid = false;
      }
    }

    if (
      requiresTranslationConfig
      && !this.elements.apiModel.value.trim()
    ) {
      this.elements.apiModel.setCustomValidity("请填写模型名称");
      valid = false;
    } else {
      this.elements.apiModel.setCustomValidity("");
    }

    if (!apiOnly) {
      const port = Number(this.elements.serverPort.value);
      if (
        !Number.isInteger(port)
        || port < 1024
        || port > 65535
      ) {
        setFieldError(
          this.elements.serverPort,
          this.elements.serverPortError,
          "端口需要是 1024 到 65535 之间的整数。",
        );
        valid = false;
      }
      if (!this.elements.form.checkValidity()) {
        valid = false;
      }
    }

    if (!valid) {
      this.elements.form.reportValidity();
    }
    return valid;
  }

  private validateDiscoveryEndpoint(): boolean {
    clearFieldError(
      this.elements.apiEndpoint,
      this.elements.apiEndpointError,
    );
    try {
      const endpoint = new URL(this.elements.apiEndpoint.value.trim());
      if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
        throw new Error("Unsupported API endpoint protocol");
      }
      return true;
    } catch {
      setFieldError(
        this.elements.apiEndpoint,
        this.elements.apiEndpointError,
        "先填写完整的 http:// 或 https:// API 端点，再获取模型。",
      );
      this.elements.apiEndpoint.focus();
      return false;
    }
  }

  private modelRequestKeyMode(): ModelRequestKeyMode {
    if (this.shouldClearDraftKey()) {
      return "none";
    }
    if (this.draftApiKeyValue()) {
      return "entered";
    }
    if (
      this.settings.apiKeyConfigured
      && this.draftEndpointMatchesSaved()
    ) {
      return "saved";
    }
    return "none";
  }

  private draftEndpointMatchesSaved(): boolean {
    return this.elements.apiEndpoint.value.trim()
      === String(this.settings.endpoint || "").trim();
  }

  private draftApiKeyValue(): string {
    return this.elements.apiKey.value.trim();
  }

  private shouldClearDraftKey(): boolean {
    return this.elements.clearApiKey.checked
      || Boolean(
        this.settings.apiKeyConfigured
        && !this.draftApiKeyValue()
        && !this.draftEndpointMatchesSaved(),
      );
  }

  private invalidateModelsRequest(): void {
    this.modelsRequestGeneration += 1;
    this.modelsAbortController?.abort();
    this.modelsAbortController = null;
    setButtonLoading(this.elements.fetchModels, false);
  }

  private invalidateTestRequest(
    options: { changed?: boolean } = {},
  ): void {
    const hadResult = Boolean(
      this.testAbortController
      || this.elements.testResult.textContent.trim()
      || this.elements.testResult.dataset.state,
    );
    this.testRequestGeneration += 1;
    this.testAbortController?.abort();
    this.testAbortController = null;
    setButtonLoading(this.elements.testApi, false);
    if (options.changed && hadResult) {
      this.elements.testResult.textContent =
        "设置已更改；请重新测试连接。";
      delete this.elements.testResult.dataset.state;
    } else if (!options.changed) {
      this.elements.testResult.textContent = "";
      delete this.elements.testResult.dataset.state;
    }
  }

  private async fetchAvailableModels(): Promise<void> {
    if (!this.canManageSettings) {
      return;
    }
    if (!this.validateDiscoveryEndpoint()) {
      return;
    }

    const endpoint = this.elements.apiEndpoint.value.trim();
    const requestApiKey = this.draftApiKeyValue();
    const requestClearKey = this.shouldClearDraftKey();
    const modelRevision = this.modelInputRevision;
    const keyMode = this.modelRequestKeyMode();
    this.modelsAbortController?.abort();
    const requestGeneration = this.modelsRequestGeneration + 1;
    this.modelsRequestGeneration = requestGeneration;
    const abortController = new AbortController();
    this.modelsAbortController = abortController;
    const payload: ModelListRequest = { endpoint };
    if (requestClearKey) {
      payload.clearApiKey = true;
    } else if (keyMode === "entered") {
      payload.apiKey = requestApiKey;
    }

    clearFieldError(this.elements.apiKey, this.elements.apiKeyError);
    this.settingsFormDirty = true;
    this.setModelsStatus(
      keyMode === "none"
        ? "正在读取模型列表；本次请求不携带 API 密钥…"
        : keyMode === "saved"
          ? "正在使用已安全保存的密钥读取模型列表…"
          : "正在使用输入的新密钥读取模型列表…",
      "pending",
    );
    setButtonLoading(this.elements.fetchModels, true);

    try {
      const response = await this.options.api.request(API_PATHS.models, {
        method: "POST",
        body: JSON.stringify(payload),
        signal: abortController.signal,
      });
      const requestIsCurrent =
        requestGeneration === this.modelsRequestGeneration
        && this.elements.dialog.open
        && endpoint === this.elements.apiEndpoint.value.trim()
        && requestApiKey === this.draftApiKeyValue()
        && requestClearKey === this.shouldClearDraftKey()
        && keyMode === this.modelRequestKeyMode();
      if (!requestIsCurrent) {
        return;
      }

      const responseRecord = isRecord(response) ? response : null;
      const responseData = responseRecord?.data;
      const dataRecord = isRecord(responseData) ? responseData : null;
      const models = normalizeModelList(firstDefined(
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

      this.availableModels = models;
      this.modelsEndpoint = endpoint;
      this.hydrateOptions();
      this.elements.fetchModelsLabel.textContent = "刷新模型";

      if (models.length === 0) {
        this.setModelsStatus(
          "端点没有返回模型。你仍可在上方直接填写模型名。",
          "error",
        );
        return;
      }

      const currentModel = this.elements.apiModel.value.trim();
      const firstModel = models[0];
      if (
        !currentModel
        && this.modelInputRevision === modelRevision
        && firstModel
      ) {
        this.invalidateTestRequest({ changed: true });
        this.elements.apiModel.value = firstModel;
        this.elements.apiModel.setCustomValidity("");
        this.settingsFormDirty = true;
        this.renderModelCatalog();
        this.setModelsStatus(
          `已找到 ${models.length} 个模型${timing}，并选择 ${firstModel}。保存前可继续更改。${this.modelCatalogLimitNote(models.length)}`,
          "success",
        );
      } else {
        this.renderModelCatalog();
        this.setModelsStatus(
          currentModel
            ? `已找到 ${models.length} 个模型${timing}；已保留手动填写的 ${currentModel}。${this.modelCatalogLimitNote(models.length)}`
            : `已找到 ${models.length} 个模型${timing}；已保留你刚刚清空的模型字段。${this.modelCatalogLimitNote(models.length)}`,
          "success",
        );
      }
    } catch (error) {
      if (
        abortController.signal.aborted
        || requestGeneration !== this.modelsRequestGeneration
      ) {
        return;
      }
      if (isAuthenticationFailure(error)) {
        const message = keyMode === "none"
          ? "端点拒绝了无密钥请求。若服务需要鉴权，请输入 API 密钥后重试。"
          : "端点拒绝了当前 API 密钥。请输入替换密钥或检查已保存密钥。";
        this.setModelsStatus(message, "error");
        setFieldError(
          this.elements.apiKey,
          this.elements.apiKeyError,
          message,
        );
      } else {
        this.setModelsStatus(
          friendlyError(
            error,
            "模型列表获取失败。请检查端点后重试；模型名仍可手动输入。",
          ),
          "error",
        );
      }
    } finally {
      if (requestGeneration === this.modelsRequestGeneration) {
        this.modelsAbortController = null;
        setButtonLoading(this.elements.fetchModels, false);
      }
    }
  }

  private settingsPayload(): SettingsDraft {
    const endpoint = this.elements.apiEndpoint.value.trim();
    const model = this.elements.apiModel.value.trim();
    const payload: SettingsDraft = {
      userLanguage: this.elements.userLanguage.value,
      targetLanguage: this.elements.targetLanguage.value,
      translationEnabled: this.elements.translationEnabled.checked,
      bindAddress: this.elements.bindAddress.value,
      port: Number(this.elements.serverPort.value),
    };
    if (this.elements.translationEnabled.checked || endpoint) {
      payload.endpoint = endpoint;
    }
    if (this.elements.translationEnabled.checked || model) {
      payload.model = model;
    }

    const draftApiKey = this.elements.apiKey.value.trim();
    const endpointWillChange =
      Boolean(endpoint) && !this.draftEndpointMatchesSaved();
    if (
      this.elements.clearApiKey.checked
      || (
        this.settings.apiKeyConfigured
        && !draftApiKey
        && endpointWillChange
      )
    ) {
      payload.clearApiKey = true;
    } else if (draftApiKey) {
      payload.apiKey = draftApiKey;
    }

    if (this.elements.accessToken.value) {
      payload.accessToken = this.elements.accessToken.value;
    }
    return payload;
  }

  private testPayload(): ConnectionTestRequest {
    const payload: ConnectionTestRequest = {
      endpoint: this.elements.apiEndpoint.value.trim(),
      model: this.elements.apiModel.value.trim(),
    };
    if (this.shouldClearDraftKey()) {
      payload.clearApiKey = true;
    } else if (this.draftApiKeyValue()) {
      payload.apiKey = this.draftApiKeyValue();
    }
    return payload;
  }

  private async save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!this.canManageSettings) {
      return;
    }
    if (!this.validate()) {
      return;
    }

    const payload = this.settingsPayload();
    setButtonLoading(this.elements.saveSettings, true);

    try {
      const response = await this.options.api.request(API_PATHS.settings, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const fallback = {
        ...this.settings,
        ...payload,
        apiKeyConfigured: payload.clearApiKey
          ? false
          : Boolean(payload.apiKey || this.settings.apiKeyConfigured),
        accessTokenConfigured: Boolean(
          payload.accessToken || this.settings.accessTokenConfigured,
        ),
      };
      const responseRecord = isRecord(response) ? response : null;
      const settingsSource =
        responseRecord?.settings ?? response ?? fallback;
      const nextSettings = normalizeSettings(settingsSource, this.settings);
      this.update({
        settings: nextSettings,
        populateForm: true,
      });
      this.options.onSettingsApplied?.({ ...nextSettings });

      try {
        await this.options.refreshBootstrap?.();
        this.options.stripAccessTokenFromUrl?.();
      } catch {
        // A bind or port change may restart the local server before refresh.
      }

      this.close();
      const restartScheduled = Boolean(
        responseRecord?.restartScheduled
        || responseRecord?.restartRequired,
      );
      this.showToast(
        "设置已应用",
        restartScheduled
          ? "监听地址已更新；若页面断开，请使用新的地址重新打开。"
          : "新的翻译路线会用于接下来的消息。",
      );
    } catch (error) {
      this.showToast(
        "设置没有保存",
        friendlyError(error, "请检查字段后再试。"),
        "error",
      );
    } finally {
      setButtonLoading(this.elements.saveSettings, false);
    }
  }

  private async testConnection(): Promise<void> {
    if (!this.canManageSettings) {
      return;
    }
    if (!this.validate({ apiOnly: true })) {
      return;
    }

    clearFieldError(this.elements.apiKey, this.elements.apiKeyError);
    const endpoint = this.elements.apiEndpoint.value.trim();
    const model = this.elements.apiModel.value.trim();
    const requestApiKey = this.draftApiKeyValue();
    const requestClearKey = this.shouldClearDraftKey();
    const keyMode = this.elements.clearApiKey.checked
      ? "none"
      : this.modelRequestKeyMode();
    this.testAbortController?.abort();
    const requestGeneration = this.testRequestGeneration + 1;
    this.testRequestGeneration = requestGeneration;
    const abortController = new AbortController();
    this.testAbortController = abortController;
    this.elements.testResult.textContent = keyMode === "none"
      ? "正在不带 API 密钥测试模型；若服务要求鉴权会返回明确错误…"
      : keyMode === "saved"
        ? "正在使用已保存密钥测试模型；这通常只需要几秒…"
        : "正在使用输入的新密钥测试模型；这通常只需要几秒…";
    this.elements.testResult.dataset.state = "pending";
    setButtonLoading(this.elements.testApi, true);

    try {
      const result = await this.options.api.request(API_PATHS.test, {
        method: "POST",
        body: JSON.stringify(this.testPayload()),
        signal: abortController.signal,
      });
      const requestIsCurrent =
        requestGeneration === this.testRequestGeneration
        && this.elements.dialog.open
        && endpoint === this.elements.apiEndpoint.value.trim()
        && model === this.elements.apiModel.value.trim()
        && requestApiKey === this.draftApiKeyValue()
        && requestClearKey === this.shouldClearDraftKey()
        && keyMode === this.modelRequestKeyMode();
      if (!requestIsCurrent) {
        return;
      }

      const resultRecord = isRecord(result) ? result : null;
      const latency = numberValue(firstDefined(
        resultRecord?.latencyMs,
        resultRecord?.latency,
        0,
      ));
      const testedModel = String(
        firstDefined(resultRecord?.model, model) ?? model,
      );
      this.elements.testResult.dataset.state = "success";
      this.elements.testResult.textContent = latency > 0
        ? `连接成功 · ${testedModel} · ${Math.round(latency)} ms`
        : `连接成功 · ${testedModel}`;
    } catch (error) {
      if (
        abortController.signal.aborted
        || requestGeneration !== this.testRequestGeneration
      ) {
        return;
      }

      this.elements.testResult.dataset.state = "error";
      const authFailure = isAuthenticationFailure(error);
      this.elements.testResult.textContent = authFailure
        ? keyMode === "none"
          ? "端点拒绝了无密钥测试。若服务需要鉴权，请输入 API 密钥后重试。"
          : "端点拒绝了当前 API 密钥。请检查密钥后重试。"
        : friendlyError(
            error,
            "模型连接失败。请检查端点与模型名称后重试。",
          );
      if (authFailure) {
        setFieldError(
          this.elements.apiKey,
          this.elements.apiKeyError,
          this.elements.testResult.textContent,
        );
      }
    } finally {
      if (requestGeneration === this.testRequestGeneration) {
        this.testAbortController = null;
        setButtonLoading(this.elements.testApi, false);
      }
    }
  }

  private showToast(
    title: string,
    copy = "",
    state: ToastState = "success",
  ): void {
    this.options.showToast?.(title, copy, state);
  }
}

function collectElements(root: Document): SettingsDialogElements {
  return {
    openButton: requiredElementById("open-settings", root),
    dialog: requiredElementById("settings-dialog", root),
    closeButton: requiredElementById("close-settings", root),
    form: requiredElementById("settings-form", root),
    accessNote: requiredElementById("settings-access-note", root),
    apiEndpoint: requiredElementById("api-endpoint", root),
    apiEndpointError: requiredElementById("api-endpoint-error", root),
    apiModel: requiredElementById("api-model", root),
    modelOptions: requiredElementById("model-options", root),
    fetchModels: requiredElementById("fetch-models", root),
    fetchModelsLabel: requiredElementById("fetch-models-label", root),
    modelsStatus: requiredElementById("models-status", root),
    modelCatalog: requiredElementById("model-catalog", root),
    apiKey: requiredElementById("api-key", root),
    apiKeyState: requiredElementById("api-key-state", root),
    apiKeyError: requiredElementById("api-key-error", root),
    clearApiKey: requiredElementById("clear-api-key", root),
    translationEnabled: requiredElementById("translation-enabled", root),
    userLanguage: requiredElementById("user-language", root),
    targetLanguage: requiredElementById("target-language", root),
    bindAddress: requiredElementById("bind-address", root),
    serverPort: requiredElementById("server-port", root),
    serverPortError: requiredElementById("server-port-error", root),
    accessToken: requiredElementById("access-token", root),
    accessTokenState: requiredElementById("access-token-state", root),
    testApi: requiredElementById("test-api", root),
    testResult: requiredElementById("test-result", root),
    actions: requiredElementById("settings-actions", root),
    saveSettings: requiredElementById("save-settings", root),
  };
}

function ensureSelectOption(
  select: HTMLSelectElement,
  value: string,
  label: string,
): void {
  if (!value) {
    return;
  }
  const existing = Array.from(select.options).find(
    (option) => option.value === value,
  );
  if (existing) {
    if (label) {
      existing.textContent = label;
    }
    return;
  }

  const option = select.ownerDocument.createElement("option");
  option.value = value;
  option.textContent = label || value;
  select.append(option);
}

function normalizeLanguages(
  languages: readonly LanguageOption[] | undefined,
): LanguageOption[] {
  if (!languages) {
    return [];
  }
  return languages
    .map((language) => ({
      code: String(language.code || ""),
      label: String(language.label || language.code || ""),
    }))
    .filter((language) => language.code);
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

function errorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  return typeof error.status === "number" ? error.status : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (isRecord(error) && typeof error.message === "string") {
    return error.message;
  }
  return "";
}

function isAuthenticationFailure(error: unknown): boolean {
  const status = errorStatus(error);
  return status === 401
    || status === 403
    || /(?:http\s*)?(?:401|403)|unauthori[sz]ed|forbidden/i.test(
      errorMessage(error),
    );
}

function friendlyError(error: unknown, fallback: string): string {
  const status = errorStatus(error);
  if (status === 401 || status === 403) {
    return "访问被拒绝。请确认局域网访问口令或 API 密钥是否正确。";
  }
  if (status === 429) {
    return "模型服务当前请求过多。请稍后再试。";
  }
  return errorMessage(error) || fallback;
}
