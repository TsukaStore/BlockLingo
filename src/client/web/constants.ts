import type { Settings } from "./types";

export const maxMessages = 500;
export const maxVisibleModels = 100;
export const optimisticMatchWindowMs = 30_000;
export const feedBottomThresholdPx = 120;
export const maxComposerHeightPx = 144;

export const apiPaths = Object.freeze({
  bootstrap: "/api/bootstrap",
  events: "/api/events",
  messages: "/api/messages",
  models: "/api/models",
  preferences: "/api/preferences",
  settings: "/api/settings",
  test: "/api/test",
});

export const accessTokenQueryKeys = Object.freeze([
  "token",
  "access_token",
] as const);

export const languageLabels: Readonly<Record<string, string>> = Object.freeze({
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

export const defaultSettings: Readonly<Settings> = Object.freeze({
  endpoint: "",
  model: "",
  apiKeyConfigured: false,
  userLanguage: "zh-CN",
  targetLanguage: "en",
  translationMode: "bidirectional",
  bindAddress: "0.0.0.0",
  port: 8765,
  accessTokenConfigured: false,
});

export const messageStatusRank: Readonly<Record<string, number>> = Object.freeze({
  queued: 0,
  pending: 0,
  streaming: 1,
  complete: 2,
  error: 2,
});
