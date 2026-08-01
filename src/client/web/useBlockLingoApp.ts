import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { ApiClient, ApiError } from "./api";
import { apiPaths, defaultSettings } from "./constants";
import { translate as t } from "./localization";
import type { CopyKey, UiLocale } from "./localization";
import {
  applyTranslationDelta as applyMessageDelta,
  mergeMessages,
  removeMessage,
  replaceMessages,
  resetMessageForRetry,
  updateMessage,
  upsertMessage,
} from "./messageState";
import {
  firstDefined,
  hasAny,
  isRecord,
  normalizeAvailableLanguages,
  normalizeModelList,
  normalizeSettings,
  safeShareUrl,
  shareAddressLabel,
} from "./normalizers";
import { EventStream } from "./services/eventStream";
import {
  translatesIncoming,
  translatesOutgoing,
} from "./translationModes";
import type {
  ChatMessage,
  ChatMessagePatch,
  ConnectionPresentation,
  LanguageOption,
  MessageFeedContext,
  Settings,
  StationPresentation,
  ToastMessage,
  ToastState,
  TranslationSetupIssue,
  UnknownRecord,
} from "./types";

interface DeliverySignature {
  signature: string;
  channel: "generic" | "named";
  time: number;
}

export interface BlockLingoAppController {
  api: ApiClient;
  settings: Settings;
  playerName: string;
  canManageSettings: boolean;
  availableLanguages: LanguageOption[];
  availableModels: string[];
  station: StationPresentation;
  connection: ConnectionPresentation;
  messages: ChatMessage[];
  toasts: ToastMessage[];
  announcement: string;
  settingsOpen: boolean;
  forceScrollVersion: number;
  setupIssue: TranslationSetupIssue | null;
  outgoingSetupIssue: TranslationSetupIssue | null;
  openSettings: () => void;
  closeSettings: () => void;
  retryConnection: () => Promise<void>;
  sendMessage: (text: string, existingId?: string | null) => Promise<void>;
  copyPairingAddress: () => Promise<void>;
  removeToast: (id: number) => void;
  applySettings: (settings: Settings) => void;
  refreshBootstrap: () => Promise<void>;
  showToast: (title: string, copy?: string, state?: ToastState) => void;
}

const DEFAULT_STATION: StationPresentation = {
  name: "MC / LOCAL",
  address: "",
  shareUrl: "",
};

export function useBlockLingoApp(
  locale: UiLocale,
): BlockLingoAppController {
  const apiRef = useRef<ApiClient | null>(null);
  if (!apiRef.current) {
    apiRef.current = new ApiClient();
  }
  const api = apiRef.current;

  const [settings, setSettings] = useState<Settings>({ ...defaultSettings });
  const settingsRef = useRef(settings);
  const [playerName, setPlayerName] = useState(() => t("message.you"));
  const playerNameRef = useRef(playerName);
  const playerNameIsFallbackRef = useRef(true);
  const [canManageSettings, setCanManageSettings] = useState(true);
  const canManageSettingsRef = useRef(canManageSettings);
  const [availableLanguages, setAvailableLanguages] = useState<LanguageOption[]>([]);
  const availableLanguagesRef = useRef(availableLanguages);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [station, setStation] = useState<StationPresentation>(DEFAULT_STATION);
  const [connection, setConnection] = useState<ConnectionPresentation>({
    state: "connecting",
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef(messages);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(0);
  const [announcement, setAnnouncement] = useState("");
  const announcementTimerRef = useRef<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [forceScrollVersion, setForceScrollVersion] = useState(0);

  const eventStreamRef = useRef<EventStream | null>(null);
  const initializedRef = useRef(false);
  const needsHistorySyncRef = useRef(false);
  const deliveryRef = useRef<DeliverySignature | null>(null);

  const commitSettings = useCallback((nextSettings: Settings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
  }, []);

  const commitMessages = useCallback((nextMessages: ChatMessage[]) => {
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
  }, []);

  const messageContext = useCallback((): MessageFeedContext => ({
    playerName: playerNameRef.current,
    settings: settingsRef.current,
    availableLanguages: availableLanguagesRef.current,
  }), []);

  const showToast = useCallback((
    title: string,
    copy = "",
    state: ToastState = "success",
  ) => {
    toastIdRef.current += 1;
    const toast: ToastMessage = {
      id: toastIdRef.current,
      title,
      copy,
      state,
    };
    setToasts((current) => [...current, toast]);
  }, []);

  const removeToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const announceTranslation = useCallback((
    message: Readonly<ChatMessage> | null,
  ) => {
    if (!message?.translation) {
      return;
    }
    if (announcementTimerRef.current !== null) {
      window.clearTimeout(announcementTimerRef.current);
    }
    const sender = message.sender || t("message.player");
    const label = message.translation === message.text
      ? t("message.passthroughAnnouncement", {
          sender,
          translation: message.translation,
        })
      : t("message.translationAnnouncement", {
          sender,
          translation: message.translation,
        });
    setAnnouncement("");
    announcementTimerRef.current = window.setTimeout(() => {
      setAnnouncement(label);
      announcementTimerRef.current = null;
    }, 40);
  }, []);

  const applySettings = useCallback((nextSettings: Settings) => {
    commitSettings({
      ...settingsRef.current,
      ...nextSettings,
    });
  }, [commitSettings]);

  const applyBootstrap = useCallback((
    raw: unknown,
    options: { mergeHistory?: boolean } = {},
  ) => {
    const bootstrap = recordOrEmpty(raw);
    const player = recordValue(bootstrap.player);
    const nextSettings = normalizeSettings(
      bootstrap,
      settingsRef.current,
    );

    const nextPlayerNameValue = firstDefined(
      player?.name,
      bootstrap.playerName,
      bootstrap.username,
    );
    let nextPlayerName = playerNameRef.current;
    if (nextPlayerNameValue !== undefined) {
      nextPlayerName = String(nextPlayerNameValue);
      playerNameRef.current = nextPlayerName;
      playerNameIsFallbackRef.current = false;
      setPlayerName(nextPlayerName);
    }

    const settingsRecord = recordValue(bootstrap.settings);
    const settingsApi = recordValue(settingsRecord?.api);
    const modelsValue = firstDefined(
      bootstrap.availableModels,
      bootstrap.models,
      settingsRecord?.availableModels,
      settingsApi?.models,
    );
    if (modelsValue !== undefined) {
      setAvailableModels(normalizeModelList(modelsValue));
    }

    const nextLanguages = normalizeAvailableLanguages(firstDefined(
      bootstrap.availableLanguages,
      bootstrap.languages,
      settingsRecord?.availableLanguages,
      availableLanguagesRef.current,
    ));
    availableLanguagesRef.current = nextLanguages;
    setAvailableLanguages(nextLanguages);

    const capabilities = recordValue(bootstrap.capabilities);
    const nextCanManage = firstDefined(
      bootstrap.canManageSettings,
      bootstrap.settingsAllowed,
      capabilities?.settings,
      capabilities?.manageSettings,
      true,
    ) !== false;
    canManageSettingsRef.current = nextCanManage;
    setCanManageSettings(nextCanManage);

    const stationValue = recordValue(bootstrap.server)
      ?? recordValue(bootstrap.station)
      ?? {};
    const shareUrl = safeShareUrl(firstDefined(
      bootstrap.shareUrl,
      stationValue.shareUrl,
      stationValue.lanUrl,
    ));
    setStation({
      shareUrl,
      name: String(firstDefined(
        stationValue.name,
        bootstrap.serverName,
        "MC / LOCAL",
      )),
      address: String(firstDefined(
        shareUrl
          ? shareAddressLabel(shareUrl, window.location.host)
          : undefined,
        stationValue.lanUrl,
        stationValue.address,
        bootstrap.lanUrl,
        window.location.host,
      )),
    });

    commitSettings(nextSettings);

    const chat = recordValue(bootstrap.chat);
    const messageInputs = firstDefined(
      bootstrap.messages,
      bootstrap.history,
      chat?.messages,
    );
    if (Array.isArray(messageInputs)) {
      const context: MessageFeedContext = {
        playerName: nextPlayerName,
        settings: nextSettings,
        availableLanguages: nextLanguages,
      };
      const nextMessages = options.mergeHistory
        ? mergeMessages(messagesRef.current, messageInputs, context)
        : replaceMessages(messageInputs, context);
      commitMessages(nextMessages);
      setForceScrollVersion((version) => version + 1);
    }
  }, [commitMessages, commitSettings]);

  const mutateMessage = useCallback((
    id: string,
    patch: ChatMessagePatch,
    options: { allowStatusRegression?: boolean } = {},
  ): ChatMessage | null => {
    const mutation = updateMessage(
      messagesRef.current,
      id,
      patch,
      messageContext(),
      options,
    );
    commitMessages(mutation.messages);
    return mutation.message;
  }, [commitMessages, messageContext]);

  const upsert = useCallback((
    input: unknown,
    options: { forceScroll?: boolean } = {},
  ): ChatMessage | null => {
    const mutation = upsertMessage(
      messagesRef.current,
      input,
      messageContext(),
    );
    commitMessages(mutation.messages);
    if (options.forceScroll) {
      setForceScrollVersion((version) => version + 1);
    }
    return mutation.message;
  }, [commitMessages, messageContext]);

  const handleEvent = useCallback((
    eventName: string,
    event: MessageEvent<string>,
  ) => {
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
    const matchesType = (...candidates: string[]) => (
      candidates.some((candidate) => (
        type === candidate || type.endsWith(`.${candidate}`)
      ))
    );

    const channel = eventName === "message" ? "generic" : "named";
    const signature = `${type}\n${JSON.stringify(payload)}`;
    const time = performance.now();
    const previous = deliveryRef.current;
    if (
      previous
      && previous.signature === signature
      && previous.channel !== channel
      && time - previous.time < 500
    ) {
      return;
    }
    deliveryRef.current = { signature, channel, time };

    if (matchesType("hello", "ready", "connected", "heartbeat", "ping")) {
      setConnection({ state: "connected" });
      return;
    }

    if (
      matchesType("snapshot", "chat.snapshot", "messages.snapshot")
      || Array.isArray(payload.messages)
    ) {
      const messageInputs = Array.isArray(payload.messages)
        ? payload.messages
        : Array.isArray(payload.data)
          ? payload.data
          : [];
      commitMessages(replaceMessages(messageInputs, messageContext()));
      setForceScrollVersion((version) => version + 1);
      return;
    }

    if (matchesType("settings", "settings.updated", "configuration.updated")) {
      applySettings(normalizeSettings(
        payload.settings ?? payload,
        settingsRef.current,
      ));
      return;
    }

    if (matchesType("message.removed", "chat.removed")) {
      commitMessages(removeMessage(
        messagesRef.current,
        String(firstDefined(payload.messageId, payload.id, "")),
      ));
      return;
    }

    if (matchesType("translation.started", "translation.start")) {
      mutateMessage(String(firstDefined(payload.messageId, payload.id, "")), {
        status: "streaming",
        error: "",
      });
      return;
    }

    if (matchesType("translation.delta", "translation.chunk", "translation.stream")) {
      const mutation = applyMessageDelta(
        messagesRef.current,
        payload,
        messageContext(),
      );
      commitMessages(mutation.messages);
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
      const existing = messagesRef.current.find((message) => message.id === id);
      const completedMessage = fullRecord
        ? upsert({ ...fullRecord, status: "complete" })
        : mutateMessage(id, {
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
              settingsRef.current.userLanguage,
            )),
            status: "complete",
            error: "",
          });
      announceTranslation(completedMessage);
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
        t("toast.translationFailed"),
      );
      const fullRecord = payloadMessage ?? (
        hasAny(payload, ["text", "original", "originalText", "content"])
          ? payload
          : null
      );
      if (fullRecord) {
        upsert({ ...fullRecord, status: "error", error: String(error) });
      } else {
        mutateMessage(id, { status: "error", error: String(error) });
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
      upsert(possibleMessage);
    }
  }, [
    announceTranslation,
    applySettings,
    commitMessages,
    messageContext,
    mutateMessage,
    upsert,
  ]);

  const connectEventStream = useCallback(() => {
    setConnection({
      state: initializedRef.current ? "reconnecting" : "connecting",
    });
    eventStreamRef.current?.connect(api.url(apiPaths.events));
  }, [api]);

  const refreshBootstrap = useCallback(async () => {
    const bootstrap = await api.request(apiPaths.bootstrap);
    applyBootstrap(bootstrap);
  }, [api, applyBootstrap]);

  const retryConnection = useCallback(async () => {
    try {
      await refreshBootstrap();
      api.stripAccessTokenFromUrl();
      needsHistorySyncRef.current = true;
      connectEventStream();
    } catch (error) {
      setConnection(connectionError(error, "connection.retryFailed"));
    }
  }, [api, connectEventStream, refreshBootstrap]);

  const sendMessage = useCallback(async (
    text: string,
    existingId: string | null = null,
  ) => {
    const cleanText = text.trim();
    if (!cleanText) {
      return;
    }

    const issue = getOutgoingTranslationSetupIssue(settingsRef.current);
    if (issue) {
      showToast(t("toast.setupRequired"), issue.copy, "error");
      if (canManageSettingsRef.current) {
        setSettingsOpen(true);
      }
      return;
    }

    let localMessage: ChatMessage | null;
    if (
      existingId
      && messagesRef.current.some((message) => message.id === existingId)
    ) {
      const mutation = resetMessageForRetry(
        messagesRef.current,
        existingId,
        messageContext(),
      );
      commitMessages(mutation.messages);
      localMessage = mutation.message;
    } else {
      localMessage = upsert({
        sender: playerNameRef.current,
        text: cleanText,
        translation: "",
        sourceLanguage: settingsRef.current.userLanguage,
        targetLanguage: settingsRef.current.targetLanguage,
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
      const response = await api.request(apiPaths.messages, {
        method: "POST",
        body: JSON.stringify({ text: cleanText }),
      });
      const responseRecord = recordValue(response);
      const responseMessage = recordValue(responseRecord?.message)
        ?? recordValue(responseRecord?.data)
        ?? (
          responseRecord
          && hasAny(responseRecord, ["text", "original", "translation"])
            ? responseRecord
            : null
        );
      if (responseMessage) {
        const withoutLocal = removeMessage(
          messagesRef.current,
          localMessage.id,
        );
        const mutation = upsertMessage(
          withoutLocal,
          responseMessage,
          messageContext(),
        );
        commitMessages(mutation.messages);
        setForceScrollVersion((version) => version + 1);
      } else if (
        messagesRef.current.some((message) => message.id === localMessage.id)
      ) {
        mutateMessage(localMessage.id, { status: "streaming", error: "" });
      }
    } catch (error) {
      mutateMessage(
        localMessage.id,
        {
          status: "error",
          error: friendlyError(error, t("toast.sendFailed")),
        },
        { allowStatusRegression: true },
      );
    }
  }, [
    api,
    commitMessages,
    messageContext,
    mutateMessage,
    showToast,
    upsert,
  ]);

  const copyPairingAddress = useCallback(async () => {
    if (!station.shareUrl) {
      return;
    }
    try {
      await copyText(station.shareUrl);
      showToast(
        t("toast.pairingCopiedTitle"),
        t("toast.pairingCopiedCopy"),
      );
    } catch {
      showToast(
        t("toast.clipboardFailedTitle"),
        t("toast.clipboardFailedCopy"),
        "error",
      );
    }
  }, [showToast, station.shareUrl]);

  useEffect(() => {
    const stream = new EventStream({
      onOpen: async (source) => {
        setConnection({ state: "connected" });
        if (!needsHistorySyncRef.current) {
          return;
        }
        try {
          const bootstrap = await api.request(apiPaths.bootstrap);
          if (!stream.isCurrent(source)) {
            return;
          }
          applyBootstrap(bootstrap, { mergeHistory: true });
          api.stripAccessTokenFromUrl();
          needsHistorySyncRef.current = false;
        } catch (error) {
          showToast(
            t("toast.historySyncTitle"),
            friendlyError(error, t("toast.historySyncCopy")),
            "error",
          );
        }
      },
      onEvent: handleEvent,
      onError: () => {
        needsHistorySyncRef.current = true;
        setConnection({
          state: navigator.onLine ? "reconnecting" : "offline",
          messageKey: navigator.onLine
            ? "connection.reconnectingCopy"
            : "connection.deviceOffline",
        });
      },
      onUnsupported: () => {
        setConnection({
          state: "offline",
          messageKey: "connection.unsupported",
        });
      },
    });
    eventStreamRef.current = stream;

    const handleOnline = () => connectEventStream();
    const handleOffline = () => {
      needsHistorySyncRef.current = true;
      setConnection({
        state: "offline",
        messageKey: "connection.deviceOffline",
      });
    };
    const handleBeforeUnload = () => stream.close();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeunload", handleBeforeUnload);

    setConnection({ state: "connecting" });
    void (async () => {
      try {
        const bootstrap = await api.request(apiPaths.bootstrap);
        applyBootstrap(bootstrap);
        api.stripAccessTokenFromUrl();
        initializedRef.current = true;
        needsHistorySyncRef.current = true;
        connectEventStream();
      } catch (error) {
        initializedRef.current = true;
        needsHistorySyncRef.current = true;
        setConnection(connectionError(error, "connection.loadFailed"));
      }
    })();

    return () => {
      stream.close();
      if (eventStreamRef.current === stream) {
        eventStreamRef.current = null;
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [
    api,
    applyBootstrap,
    connectEventStream,
    handleEvent,
    showToast,
  ]);

  useEffect(() => {
    setToasts([]);
    if (playerNameIsFallbackRef.current) {
      const localizedName = t("message.you");
      playerNameRef.current = localizedName;
      setPlayerName(localizedName);
    }
  }, [locale]);

  useEffect(() => () => {
    if (announcementTimerRef.current !== null) {
      window.clearTimeout(announcementTimerRef.current);
    }
  }, []);

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  return {
    api,
    settings,
    playerName,
    canManageSettings,
    availableLanguages,
    availableModels,
    station,
    connection,
    messages,
    toasts,
    announcement,
    settingsOpen,
    forceScrollVersion,
    setupIssue: getTranslationSetupIssue(settings),
    outgoingSetupIssue: getOutgoingTranslationSetupIssue(settings),
    openSettings,
    closeSettings,
    retryConnection,
    sendMessage,
    copyPairingAddress,
    removeToast,
    applySettings,
    refreshBootstrap,
    showToast,
  };
}

function getTranslationSetupIssue(
  settings: Readonly<Settings>,
): TranslationSetupIssue | null {
  if (!translatesIncoming(settings.translationMode)) {
    return null;
  }
  const incomingOnly = !translatesOutgoing(settings.translationMode);
  if (!settings.endpoint.trim()) {
    return {
      code: "endpoint",
      title: t("setup.endpointTitle"),
      copy: t(
        incomingOnly
          ? "setup.endpointIncomingCopy"
          : "setup.endpointCopy",
      ),
    };
  }
  if (!settings.model.trim()) {
    return {
      code: "model",
      title: t("setup.modelTitle"),
      copy: t(
        incomingOnly
          ? "setup.modelIncomingCopy"
          : "setup.modelCopy",
      ),
    };
  }
  return null;
}

function getOutgoingTranslationSetupIssue(
  settings: Readonly<Settings>,
): TranslationSetupIssue | null {
  return translatesOutgoing(settings.translationMode)
    ? getTranslationSetupIssue(settings)
    : null;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Plain HTTP LAN pages may need the selection fallback below.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.readOnly = true;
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

function connectionError(
  error: unknown,
  fallbackKey: CopyKey,
): ConnectionPresentation {
  const status = error instanceof ApiError
    ? error.status
    : numberProperty(error, "status");
  if (status === 401 || status === 403) {
    return { state: "offline", messageKey: "error.accessDenied" };
  }
  if (status === 429) {
    return { state: "offline", messageKey: "error.rateLimited" };
  }
  if (error instanceof ApiError && error.code === "NETWORK_ERROR") {
    return { state: "offline", messageKey: "api.networkError" };
  }
  if (error instanceof Error && error.message) {
    return { state: "offline", message: error.message };
  }
  return { state: "offline", messageKey: fallbackKey };
}

function friendlyError(error: unknown, fallback: string): string {
  const status = error instanceof ApiError
    ? error.status
    : numberProperty(error, "status");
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
