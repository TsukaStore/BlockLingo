import {
  defaultSettings,
  languageLabels,
  messageStatusRank,
} from "./constants";
import type {
  ChatMessage,
  LanguageOption,
  MessageDirection,
  MessageFeedContext,
  MessageStatus,
  NormalizedMessage,
  Settings,
  TranslationMode,
  TranslationDelta,
  UnknownRecord,
} from "./types";
import { translationModeValues } from "./translationModes";

const EMPTY_RECORD: Readonly<UnknownRecord> = Object.freeze({});

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function firstDefined(...values: readonly unknown[]): unknown {
  return values.find((value) => value !== undefined && value !== null);
}

export function hasAny(
  source: Readonly<UnknownRecord>,
  keys: readonly string[],
): boolean {
  return keys.some((key) => source[key] !== undefined && source[key] !== null);
}

export function pick(
  source: Readonly<UnknownRecord>,
  keys: readonly string[],
): unknown {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) {
      return source[key];
    }
  }
  return undefined;
}

export function normalizeSettings(
  raw: unknown = {},
  defaults: Readonly<Settings> = defaultSettings,
): Settings {
  const root = recordOrEmpty(raw);
  const source = recordValue(root.settings)
    ?? recordValue(root.configuration)
    ?? root;
  const api = recordValue(source.api) ?? recordValue(source.llm) ?? EMPTY_RECORD;
  const languages = recordValue(source.languages)
    ?? recordValue(source.translation)
    ?? EMPTY_RECORD;
  const server = recordValue(source.server)
    ?? recordValue(source.web)
    ?? recordValue(source.webUi)
    ?? EMPTY_RECORD;

  const port = Number(firstDefined(source.port, server.port, defaults.port));
  return {
    endpoint: stringValue(firstDefined(
      source.endpoint,
      source.apiEndpoint,
      api.endpoint,
      api.baseUrl,
      "",
    )),
    model: stringValue(firstDefined(source.model, api.model, "")),
    apiKeyConfigured: booleanValue(
      source.apiKeyConfigured,
      source.hasApiKey,
      api.keyConfigured,
      api.hasKey,
    ),
    userLanguage: stringValue(firstDefined(
      source.userLanguage,
      source.language,
      languages.user,
      languages.reader,
      languages.incoming,
      defaults.userLanguage,
    )),
    targetLanguage: stringValue(firstDefined(
      source.targetLanguage,
      source.outgoingLanguage,
      languages.target,
      languages.outgoing,
      defaults.targetLanguage,
    )),
    translationMode: normalizeTranslationMode(
      firstDefined(
        source.translationMode,
        source.translation_mode,
        languages.mode,
      ),
      firstDefined(
        source.translationEnabled,
        source.enabled,
        languages.enabled,
      ),
      defaults.translationMode,
    ),
    bindAddress: stringValue(firstDefined(
      source.bindAddress,
      source.bind,
      server.bindAddress,
      server.bind,
      defaults.bindAddress,
    )),
    port: Number.isInteger(port) && port > 0 ? port : defaults.port,
    accessTokenConfigured: booleanValue(
      source.accessTokenConfigured,
      source.tokenConfigured,
      source.hasAccessToken,
      server.tokenConfigured,
      server.hasToken,
    ),
  };
}

export function normalizeTranslationMode(
  raw: unknown,
  legacyEnabled: unknown,
  fallback: TranslationMode = "bidirectional",
): TranslationMode {
  if (raw !== undefined && raw !== null) {
    const value = String(raw).trim();
    return translationModeValues.includes(value as TranslationMode)
      ? value as TranslationMode
      : "off";
  }
  if (legacyEnabled !== undefined && legacyEnabled !== null) {
    return booleanValue(legacyEnabled, true) ? "bidirectional" : "off";
  }
  return fallback;
}

export function normalizeAvailableLanguages(raw: unknown): LanguageOption[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((item): LanguageOption => {
      if (typeof item === "string") {
        return {
          code: item,
          label: languageLabels[item] ?? item,
        };
      }
      const source = recordOrEmpty(item);
      const code = stringValue(firstDefined(
        source.code,
        source.id,
        source.value,
        "",
      ));
      return {
        code,
        label: stringValue(firstDefined(
          source.label,
          source.name,
          source.nativeName,
          source.code,
          "",
        )),
      };
    })
    .filter((item) => item.code);
}

export function normalizeModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seen = new Set<string>();
  const models: string[] = [];
  for (const item of raw) {
    const source = recordValue(item);
    const id = (
      typeof item === "string"
        ? item
        : stringValue(firstDefined(source?.id, source?.value, source?.name, ""))
    ).trim();
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    models.push(id);
  }
  return models;
}

export function normalizeDirection(
  raw: Readonly<UnknownRecord>,
  senderName: string,
  playerName: string,
): MessageDirection {
  const explicit = firstDefined(raw.direction, raw.flow, raw.kind);
  if (explicit !== undefined) {
    const value = String(explicit).toLowerCase();
    if (["outgoing", "outbound", "sent", "tx", "self"].includes(value)) {
      return "outgoing";
    }
    if (["system", "server", "notice"].includes(value)) {
      return "system";
    }
    return "incoming";
  }

  const sender = recordValue(raw.sender);
  const author = recordValue(raw.author);
  if (
    raw.outgoing === true
    || raw.self === true
    || sender?.isSelf === true
    || author?.isSelf === true
  ) {
    return "outgoing";
  }
  return senderName && senderName === playerName ? "outgoing" : "incoming";
}

export function normalizeMessage(
  input: unknown = {},
  playerName = "你",
): NormalizedMessage {
  const inputRecord = recordOrEmpty(input);
  const raw = recordValue(inputRecord.message)
    ?? recordValue(inputRecord.chatMessage)
    ?? inputRecord;
  const senderObject = recordValue(raw.sender);
  const authorObject = recordValue(raw.author);
  const senderName = stringValue(firstDefined(
    senderObject?.displayName,
    senderObject?.name,
    authorObject?.displayName,
    authorObject?.name,
    typeof raw.sender === "string" ? raw.sender : undefined,
    raw.senderName,
    raw.playerName,
    raw.username,
    "玩家",
  ));

  const message: NormalizedMessage = {
    id: stringValue(firstDefined(
      raw.id,
      raw.messageId,
      raw.uuid,
      inputRecord.messageId,
      "",
    )),
  };

  if (hasAny(raw, ["text", "original", "originalText", "content", "messageText"])) {
    message.text = stringValue(firstDefined(
      raw.text,
      raw.original,
      raw.originalText,
      raw.content,
      raw.messageText,
      "",
    ));
  }
  if (hasAny(raw, ["translation", "translatedText", "translated", "targetText"])) {
    message.translation = stringValue(firstDefined(
      raw.translation,
      raw.translatedText,
      raw.translated,
      raw.targetText,
      "",
    ));
  }
  if (hasAny(raw, ["sender", "author", "senderName", "playerName", "username"])) {
    message.sender = senderName;
  }
  if (hasAny(raw, ["direction", "flow", "kind", "outgoing", "self", "sender", "author"])) {
    message.direction = normalizeDirection(raw, senderName, playerName);
  }
  if (hasAny(raw, ["sourceLanguage", "source_language", "detectedLanguage", "detected_language"])) {
    message.sourceLanguage = stringValue(firstDefined(
      raw.sourceLanguage,
      raw.source_language,
      raw.detectedLanguage,
      raw.detected_language,
      "auto",
    ));
  }
  if (hasAny(raw, ["targetLanguage", "target_language", "translationLanguage"])) {
    message.targetLanguage = stringValue(firstDefined(
      raw.targetLanguage,
      raw.target_language,
      raw.translationLanguage,
      "",
    ));
  }
  if (hasAny(raw, ["timestamp", "time", "createdAt", "created_at"])) {
    message.timestamp = timestampValue(firstDefined(
      raw.timestamp,
      raw.time,
      raw.createdAt,
      raw.created_at,
    ));
  }
  if (hasAny(raw, ["status", "translationStatus", "state"])) {
    const status = stringValue(firstDefined(
      raw.status,
      raw.translationStatus,
      raw.state,
      "pending",
    )).toLowerCase();
    message.status = (
      status === "done" || status === "completed" ? "complete" : status
    ) as MessageStatus;
  }
  if (hasAny(raw, ["error", "errorMessage", "translationError"])) {
    const error = firstDefined(raw.error, raw.errorMessage, raw.translationError);
    const errorObject = recordValue(error);
    message.error = errorObject
      ? stringValue(firstDefined(errorObject.message, errorObject.detail, ""))
      : stringValue(error ?? "");
  }
  if (hasAny(raw, ["local", "optimistic"])) {
    message.local = booleanValue(raw.local, raw.optimistic);
  }

  return message;
}

export function normalizeTranslationDelta(input: unknown): TranslationDelta | null {
  const payload = recordOrEmpty(input);
  const message = recordValue(payload.message);
  const id = stringValue(firstDefined(payload.messageId, payload.id, message?.id, ""));
  if (!id) {
    return null;
  }

  const fullTranslation = firstDefined(
    payload.translation,
    payload.text,
    payload.translatedText,
  );
  const delta = firstDefined(payload.delta, payload.chunk, payload.token);
  const targetLanguage = firstDefined(
    payload.targetLanguage,
    payload.target_language,
  );
  return {
    id,
    ...(fullTranslation !== undefined
      ? { translation: stringValue(fullTranslation) }
      : {}),
    ...(delta !== undefined ? { delta: stringValue(delta) } : {}),
    ...(targetLanguage !== undefined
      ? { targetLanguage: stringValue(targetLanguage) }
      : {}),
  };
}

export function languageLabel(
  code: string | null | undefined,
  availableLanguages: readonly LanguageOption[] = [],
): string {
  if (!code) {
    return "自动识别";
  }
  if (languageLabels[code]) {
    return languageLabels[code];
  }
  const baseCode = String(code).split(/[-_]/)[0];
  if (baseCode && languageLabels[baseCode]) {
    return languageLabels[baseCode];
  }
  return availableLanguages.find((language) => language.code === code)?.label
    ?? String(code);
}

export function withMessageDefaults(
  message: NormalizedMessage,
  context: MessageFeedContext,
  createId: () => string,
  now: () => Date = () => new Date(),
): ChatMessage {
  const direction = message.direction ?? "incoming";
  return {
    id: message.id || createId(),
    sender: message.sender || (
      direction === "outgoing" ? context.playerName : "玩家"
    ),
    text: message.text || "",
    translation: message.translation || "",
    sourceLanguage: message.sourceLanguage || (
      direction === "outgoing" ? context.settings.userLanguage : "auto"
    ),
    targetLanguage: message.targetLanguage || (
      direction === "outgoing"
        ? context.settings.targetLanguage
        : context.settings.userLanguage
    ),
    direction,
    timestamp: message.timestamp || now().toISOString(),
    status: message.status || (message.translation ? "complete" : "pending"),
    error: message.error || "",
    local: Boolean(message.local),
  };
}

export function mergeMessage(
  existing: ChatMessage,
  incoming: Partial<ChatMessage>,
  options: { allowStatusRegression?: boolean } = {},
): ChatMessage {
  const next: ChatMessage = {
    ...existing,
    ...incoming,
    id: incoming.id ?? existing.id,
  };
  const existingRank = messageStatusRank[existing.status] ?? 0;
  const incomingRank = incoming.status === undefined
    ? existingRank
    : messageStatusRank[incoming.status] ?? existingRank;

  if (
    !options.allowStatusRegression
    && incoming.status !== undefined
    && incomingRank < existingRank
  ) {
    next.status = existing.status;
  }
  if (
    !options.allowStatusRegression
    && incoming.translation !== undefined
    && existing.translation
    && incoming.translation.length < existing.translation.length
    && incomingRank < 2
  ) {
    next.translation = existing.translation;
  }
  return next;
}

export function safeShareUrl(value: unknown): string {
  if (!value) {
    return "";
  }
  try {
    const url = new URL(String(value));
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}

export function shareAddressLabel(value: unknown, fallback: string): string {
  if (!value) {
    return fallback;
  }
  try {
    const url = new URL(String(value));
    return `${url.protocol}//${url.host}/`;
  } catch {
    return fallback;
  }
}

function recordValue(value: unknown): Readonly<UnknownRecord> | null {
  return isRecord(value) ? value : null;
}

function recordOrEmpty(value: unknown): Readonly<UnknownRecord> {
  return recordValue(value) ?? EMPTY_RECORD;
}

function booleanValue(...values: readonly unknown[]): boolean {
  const value = firstDefined(...values);
  if (typeof value === "string") {
    return value.toLowerCase() === "true";
  }
  return Boolean(value);
}

function stringValue(value: unknown): string {
  return String(value ?? "");
}

function timestampValue(value: unknown): string | number | Date {
  if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
    return value;
  }
  return String(value ?? "");
}
