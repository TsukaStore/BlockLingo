import type { Settings } from "./types";

export const MAX_MESSAGES = 500;
export const MAX_VISIBLE_MODELS = 100;
export const OPTIMISTIC_MATCH_WINDOW_MS = 30_000;
export const FEED_BOTTOM_THRESHOLD_PX = 120;
export const MAX_COMPOSER_HEIGHT_PX = 144;

export const API_PATHS = Object.freeze({
  bootstrap: "/api/bootstrap",
  events: "/api/events",
  messages: "/api/messages",
  models: "/api/models",
  settings: "/api/settings",
  test: "/api/test",
});

export const ACCESS_TOKEN_QUERY_KEYS = Object.freeze([
  "token",
  "access_token",
] as const);

export const LANGUAGE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  auto: "自动识别",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  zh: "中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  fr: "Français",
  de: "Deutsch",
  es: "Español",
  ru: "Русский",
  pt: "Português",
  it: "Italiano",
  ar: "العربية",
  th: "ไทย",
  vi: "Tiếng Việt",
});

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  endpoint: "",
  model: "",
  apiKeyConfigured: false,
  userLanguage: "zh-CN",
  targetLanguage: "en",
  translationEnabled: true,
  bindAddress: "0.0.0.0",
  port: 8765,
  accessTokenConfigured: false,
});

export const MESSAGE_STATUS_RANK: Readonly<Record<string, number>> = Object.freeze({
  queued: 0,
  pending: 0,
  streaming: 1,
  complete: 2,
  error: 2,
});
