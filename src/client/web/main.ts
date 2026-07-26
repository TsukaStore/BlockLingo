import { ApiClient, ApiError } from "./api";
import { Composer, type TranslationSetupIssue } from "./components/composer";
import { ConnectionStatus } from "./components/connection-status";
import { MessageFeed } from "./components/message-feed";
import { Notifications } from "./components/notifications";
import { SettingsDialog } from "./components/settings-dialog";
import { StationShell } from "./components/station-shell";
import { API_PATHS, DEFAULT_SETTINGS } from "./constants";
import { requiredElementById } from "./dom";
import {
  firstDefined,
  hasAny,
  isRecord,
  languageLabel,
  normalizeAvailableLanguages,
  normalizeSettings,
  safeShareUrl,
  shareAddressLabel,
} from "./normalizers";
import { EventStream } from "./services/event-stream";
import type {
  ChatMessage,
  LanguageOption,
  Settings,
  UnknownRecord,
} from "./types";

interface DeliverySignature {
  signature: string;
  channel: "generic" | "named";
  time: number;
}

interface AppState {
  settings: Settings;
  playerName: string;
  canManageSettings: boolean;
  availableLanguages: LanguageOption[];
  lastEventDelivery: DeliverySignature | null;
  needsHistorySync: boolean;
  initialized: boolean;
}

const state: AppState = {
  settings: { ...DEFAULT_SETTINGS },
  playerName: "你",
  canManageSettings: true,
  availableLanguages: [],
  lastEventDelivery: null,
  needsHistorySync: false,
  initialized: false,
};

const api = new ApiClient();
const notifications = new Notifications();
const connection = new ConnectionStatus();
const stationShell = new StationShell();
const messageFeed = new MessageFeed({
  feed: requiredElementById("message-feed"),
  list: requiredElementById("message-list"),
  emptyState: requiredElementById("empty-state"),
  template: requiredElementById("message-template"),
  announcer: requiredElementById("stream-announcer"),
  getContext: () => ({
    playerName: state.playerName,
    settings: state.settings,
    availableLanguages: state.availableLanguages,
  }),
  onRetry: (message) => postMessageText(message.text, message.id),
});

let settingsDialog!: SettingsDialog;
const composer = new Composer({
  getSetupIssue: translationSetupIssue,
  canManageSettings: () => state.canManageSettings,
  isTranslationEnabled: () => state.settings.translationEnabled,
  onSubmit: (text) => postMessageText(text),
  onConfigure: () => settingsDialog.open(),
  onBlockedSubmit: (issue) => {
    notifications.show(
      "发送前需要完成翻译设置",
      issue.copy,
      "error",
    );
  },
});

settingsDialog = new SettingsDialog({
  api,
  initialSettings: state.settings,
  onSettingsApplied: renderSettings,
  refreshBootstrap: async () => {
    const bootstrap = await api.request(API_PATHS.bootstrap);
    applyBootstrap(bootstrap);
  },
  stripAccessTokenFromUrl: () => api.stripAccessTokenFromUrl(),
  showToast: (title, copy, toastState) => {
    notifications.show(title, copy, toastState);
  },
});

const eventStream = new EventStream({
  onOpen: async (source) => {
    connection.set("connected");
    if (!state.needsHistorySync) {
      return;
    }
    try {
      const bootstrap = await api.request(API_PATHS.bootstrap);
      if (!eventStream.isCurrent(source)) {
        return;
      }
      applyBootstrap(bootstrap, { mergeHistory: true });
      api.stripAccessTokenFromUrl();
      state.needsHistorySync = false;
    } catch (error) {
      notifications.show(
        "历史消息未能同步",
        friendlyError(
          error,
          "实时连接已恢复；稍后重连时会再次补齐。",
        ),
        "error",
      );
    }
  },
  onEvent: handleEvent,
  onError: () => {
    state.needsHistorySync = true;
    connection.set(navigator.onLine ? "reconnecting" : "offline", {
      message: navigator.onLine
        ? "浏览器会自动重连；已显示的消息不会丢失。"
        : "这台设备似乎已离线。恢复网络后可立即重连。",
    });
  },
  onUnsupported: () => {
    connection.set("offline", {
      message: "当前浏览器不支持流式事件，请换用较新的浏览器。",
    });
  },
});

stationShell.onCopyPairingAddress((shareUrl) => {
  void copyPairingAddress(shareUrl);
});
connection.onRetry(() => {
  void retryConnection();
});
window.addEventListener("online", connectEventStream);
window.addEventListener("offline", () => {
  state.needsHistorySync = true;
  connection.set("offline", {
    message: "这台设备似乎已离线。恢复网络后可立即重连。",
  });
});
window.addEventListener("beforeunload", () => eventStream.close());

void initialize();

function translationSetupIssue(
  settings = state.settings,
): TranslationSetupIssue | null {
  if (!settings.translationEnabled) {
    return null;
  }
  if (!settings.endpoint.trim()) {
    return {
      code: "endpoint",
      title: "翻译端点尚未配置",
      copy: "填写 Chat Completions 端点和模型后即可发送。",
    };
  }
  if (!settings.model.trim()) {
    return {
      code: "model",
      title: "尚未选择翻译模型",
      copy: "获取模型列表并选择，或直接输入模型名；API 密钥仅在服务要求时填写。",
    };
  }
  return null;
}

function renderSettings(settings: Settings): void {
  state.settings = {
    ...state.settings,
    ...settings,
  };
  const label = (code: string): string => languageLabel(
    code,
    state.availableLanguages,
  );
  stationShell.setRoute(state.settings, label);
  composer.setRoute(label(state.settings.targetLanguage));
  messageFeed.refresh();
}

function applyBootstrap(
  raw: unknown,
  options: { mergeHistory?: boolean } = {},
): void {
  const bootstrap = recordOrEmpty(raw);
  const player = recordValue(bootstrap.player);
  const settings = normalizeSettings(bootstrap, state.settings);
  state.playerName = String(firstDefined(
    player?.name,
    bootstrap.playerName,
    bootstrap.username,
    state.playerName,
  ));

  const settingsRecord = recordValue(bootstrap.settings);
  const settingsApi = recordValue(settingsRecord?.api);
  const availableModels = firstDefined(
    bootstrap.availableModels,
    bootstrap.models,
    settingsRecord?.availableModels,
    settingsApi?.models,
  );
  state.availableLanguages = normalizeAvailableLanguages(firstDefined(
    bootstrap.availableLanguages,
    bootstrap.languages,
    settingsRecord?.availableLanguages,
    state.availableLanguages,
  ));

  const capabilities = recordValue(bootstrap.capabilities);
  state.canManageSettings = firstDefined(
    bootstrap.canManageSettings,
    bootstrap.settingsAllowed,
    capabilities?.settings,
    capabilities?.manageSettings,
    true,
  ) !== false;

  const station = recordValue(bootstrap.server)
    ?? recordValue(bootstrap.station)
    ?? {};
  const shareUrl = safeShareUrl(firstDefined(
    bootstrap.shareUrl,
    station.shareUrl,
    station.lanUrl,
  ));
  stationShell.setManagementEnabled(state.canManageSettings);
  stationShell.setStation({
    shareUrl,
    name: String(firstDefined(
      station.name,
      bootstrap.serverName,
      "MC / LOCAL",
    )),
    address: String(firstDefined(
      shareUrl
        ? shareAddressLabel(shareUrl, window.location.host)
        : undefined,
      station.lanUrl,
      station.address,
      bootstrap.lanUrl,
      window.location.host,
    )),
  });

  renderSettings(settings);
  settingsDialog.update({
    settings,
    availableLanguages: state.availableLanguages,
    canManageSettings: state.canManageSettings,
    populateForm: !settingsDialog.isOpen(),
    ...(availableModels !== undefined ? { availableModels } : {}),
  });

  const chat = recordValue(bootstrap.chat);
  const messages = firstDefined(
    bootstrap.messages,
    bootstrap.history,
    chat?.messages,
  );
  if (Array.isArray(messages)) {
    if (options.mergeHistory) {
      messageFeed.mergeMessages(messages);
    } else {
      messageFeed.replaceMessages(messages);
    }
  }
}

function connectEventStream(): void {
  connection.set(state.initialized ? "reconnecting" : "connecting");
  eventStream.connect(api.url(API_PATHS.events));
}

async function retryConnection(): Promise<void> {
  try {
    const bootstrap = await api.request(API_PATHS.bootstrap);
    applyBootstrap(bootstrap);
    api.stripAccessTokenFromUrl();
    state.needsHistorySync = true;
    connectEventStream();
  } catch (error) {
    connection.set("offline", {
      message: friendlyError(error, "重连失败，请稍后再试。"),
    });
  }
}

async function initialize(): Promise<void> {
  connection.set("connecting");
  renderSettings(state.settings);

  try {
    const bootstrap = await api.request(API_PATHS.bootstrap);
    applyBootstrap(bootstrap);
    api.stripAccessTokenFromUrl();
    state.initialized = true;
    state.needsHistorySync = true;
    connectEventStream();
  } catch (error) {
    state.initialized = true;
    state.needsHistorySync = true;
    connection.set("offline", {
      message: friendlyError(
        error,
        "无法载入 BlockLingo。请确认游戏仍在运行。",
      ),
    });
  }
}

async function postMessageText(
  text: string,
  existingId: string | null = null,
): Promise<void> {
  const cleanText = text.trim();
  if (!cleanText) {
    return;
  }

  const issue = translationSetupIssue();
  if (issue) {
    notifications.show(
      "发送前需要完成翻译设置",
      issue.copy,
      "error",
    );
    if (state.canManageSettings) {
      await settingsDialog.open();
    }
    return;
  }

  let localMessage: ChatMessage | null;
  if (existingId && messageFeed.hasMessage(existingId)) {
    localMessage = messageFeed.resetMessageForRetry(existingId);
  } else {
    localMessage = messageFeed.upsertMessage({
      sender: state.playerName,
      text: cleanText,
      translation: "",
      sourceLanguage: state.settings.userLanguage,
      targetLanguage: state.settings.targetLanguage,
      direction: "outgoing",
      timestamp: new Date().toISOString(),
      status: "pending",
      local: true,
    }, { forceScroll: true });
  }
  if (!localMessage) {
    return;
  }

  try {
    const response = await api.request(API_PATHS.messages, {
      method: "POST",
      body: JSON.stringify({ text: cleanText }),
    });
    const responseRecord = recordValue(response);
    const responseMessage = recordValue(responseRecord?.message)
      ?? recordValue(responseRecord?.data)
      ?? (
        responseRecord
        && hasAny(responseRecord, [
          "text",
          "original",
          "translation",
        ])
          ? responseRecord
          : null
      );

    if (responseMessage) {
      messageFeed.removeMessage(localMessage.id);
      messageFeed.upsertMessage(responseMessage, { forceScroll: true });
    } else if (messageFeed.hasMessage(localMessage.id)) {
      messageFeed.updateMessage(localMessage.id, {
        status: "streaming",
        error: "",
      });
    }
  } catch (error) {
    messageFeed.updateMessage(
      localMessage.id,
      {
        status: "error",
        error: friendlyError(
          error,
          "消息没能发到游戏。请检查连接后再次发送。",
        ),
      },
      { allowStatusRegression: true },
    );
  }
}

function handleEvent(
  eventName: string,
  event: MessageEvent<string>,
): void {
  if (!event.data || event.data === ":" || event.data === "ping") {
    return;
  }

  let envelope: UnknownRecord;
  try {
    const parsed: unknown = JSON.parse(event.data);
    if (!isRecord(parsed)) {
      return;
    }
    envelope = parsed;
  } catch {
    return;
  }

  const type = String(firstDefined(
    envelope.type,
    envelope.event,
    eventName,
    "message",
  )).toLowerCase().replaceAll("/", ".");
  const payload = recordValue(envelope.payload) ?? envelope;
  const matchesType = (...candidates: string[]): boolean => (
    candidates.some((candidate) => (
      type === candidate || type.endsWith(`.${candidate}`)
    ))
  );

  const deliveryChannel = eventName === "message" ? "generic" : "named";
  const deliverySignature = `${type}\n${JSON.stringify(payload)}`;
  const deliveryTime = performance.now();
  const previousDelivery = state.lastEventDelivery;
  if (
    previousDelivery
    && previousDelivery.signature === deliverySignature
    && previousDelivery.channel !== deliveryChannel
    && deliveryTime - previousDelivery.time < 500
  ) {
    return;
  }
  state.lastEventDelivery = {
    signature: deliverySignature,
    channel: deliveryChannel,
    time: deliveryTime,
  };

  if (matchesType("hello", "ready", "connected", "heartbeat", "ping")) {
    connection.set("connected");
    return;
  }

  if (
    matchesType("snapshot", "chat.snapshot", "messages.snapshot")
    || Array.isArray(payload.messages)
  ) {
    const messages = Array.isArray(payload.messages)
      ? payload.messages
      : Array.isArray(payload.data)
        ? payload.data
        : [];
    messageFeed.replaceMessages(messages);
    return;
  }

  if (matchesType("settings", "settings.updated", "configuration.updated")) {
    const settings = normalizeSettings(
      payload.settings ?? payload,
      state.settings,
    );
    renderSettings(settings);
    settingsDialog.update({
      settings,
      populateForm: false,
    });
    return;
  }

  if (matchesType("message.removed", "chat.removed")) {
    messageFeed.removeMessage(String(firstDefined(
      payload.messageId,
      payload.id,
      "",
    )));
    return;
  }

  if (matchesType("translation.started", "translation.start")) {
    messageFeed.updateMessage(String(firstDefined(
      payload.messageId,
      payload.id,
      "",
    )), {
      status: "streaming",
      error: "",
    });
    return;
  }

  if (matchesType("translation.delta", "translation.chunk", "translation.stream")) {
    messageFeed.applyTranslationDelta(payload);
    return;
  }

  if (matchesType("translation.completed", "translation.complete", "translation.done")) {
    const payloadMessage = recordValue(payload.message);
    const id = String(firstDefined(
      payload.messageId,
      payload.id,
      payloadMessage?.id,
      "",
    ));
    const fullRecord = payloadMessage ?? (
      hasAny(payload, ["text", "original", "originalText", "content"])
        ? payload
        : null
    );
    const existing = messageFeed.getMessage(id);
    const completedMessage = fullRecord
      ? messageFeed.upsertMessage({
          ...fullRecord,
          status: "complete",
        })
      : messageFeed.updateMessage(id, {
          translation: String(firstDefined(
            payload.translation,
            payload.text,
            existing?.translation,
            "",
          )),
          targetLanguage: String(firstDefined(
            payload.targetLanguage,
            payload.target_language,
            existing?.targetLanguage,
            state.settings.userLanguage,
          )),
          status: "complete",
          error: "",
        });
    messageFeed.announceTranslation(completedMessage);
    return;
  }

  if (matchesType("translation.error", "message.error", "chat.error")) {
    const payloadMessage = recordValue(payload.message);
    const errorObject = recordValue(payload.error);
    const id = String(firstDefined(
      payload.messageId,
      payload.id,
      payloadMessage?.id,
      "",
    ));
    const error = firstDefined(
      errorObject?.message,
      payload.error,
      payload.messageText,
      payload.detail,
      "翻译未能完成。请检查模型设置。",
    );
    const fullRecord = payloadMessage ?? (
      hasAny(payload, ["text", "original", "originalText", "content"])
        ? payload
        : null
    );
    if (fullRecord) {
      messageFeed.upsertMessage({
        ...fullRecord,
        status: "error",
        error: String(error),
      });
    } else {
      messageFeed.updateMessage(id, {
        status: "error",
        error: String(error),
      });
    }
    return;
  }

  const possibleMessage = recordValue(payload.message)
    ?? recordValue(payload.data)
    ?? payload;
  if (
    hasAny(possibleMessage, [
      "text",
      "original",
      "originalText",
      "content",
      "messageText",
    ])
    || hasAny(possibleMessage, ["translation", "translatedText"])
  ) {
    messageFeed.upsertMessage(possibleMessage);
  }
}

async function copyPairingAddress(shareUrl: string): Promise<void> {
  try {
    await copyText(shareUrl);
    notifications.show(
      "配对地址已复制",
      "请在同一局域网设备的浏览器中打开。",
    );
  } catch {
    notifications.show(
      "无法写入剪贴板",
      "请允许浏览器访问剪贴板后再试。",
      "error",
    );
  }
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // LAN pages commonly run over plain HTTP; use the selection fallback.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) {
    throw new Error("Clipboard unavailable");
  }
}

function friendlyError(error: unknown, fallback: string): string {
  const status = error instanceof ApiError
    ? error.status
    : numberProperty(error, "status");
  if (status === 401 || status === 403) {
    return "访问被拒绝。请确认局域网访问口令或 API 密钥是否正确。";
  }
  if (status === 429) {
    return "模型服务当前请求过多。请稍后再试。";
  }
  return error instanceof Error && error.message
    ? error.message
    : fallback;
}

function numberProperty(value: unknown, key: string): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return typeof value[key] === "number" ? value[key] : undefined;
}

function recordValue(value: unknown): UnknownRecord | null {
  return isRecord(value) ? value : null;
}

function recordOrEmpty(value: unknown): UnknownRecord {
  return recordValue(value) ?? {};
}
