import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { ApiClient } from "../../client/web/api";
import { MessageFeed } from "../../client/web/components/MessageFeed";
import {
  SettingsDialog,
  settingsSaveRequest,
} from "../../client/web/components/SettingsDialog";
import { TranslationModeFieldset } from "../../client/web/components/settings/TranslationModeFieldset";
import { StationHeader } from "../../client/web/components/StationHeader";
import {
  getLocale,
  hasTranslationKey,
  resolveLocale,
  setLocale,
  translate,
} from "../../client/web/localization";
import {
  mergeMessage,
  normalizeAvailableLanguages,
  normalizeMessage,
  normalizeModelList,
  normalizeSettings,
  normalizeTranslationMode,
  normalizeTranslationDelta,
  safeShareUrl,
} from "../../client/web/normalizers";
import type { ChatMessage } from "../../client/web/types";
import {
  translatesIncoming,
  translatesOutgoing,
} from "../../client/web/translationModes";

test("resolves and persists the WebUI locale independently", () => {
  assert.equal(resolveLocale("zh-CN", "en-US"), "zh-CN");
  assert.equal(resolveLocale(null, "zh-TW"), "zh-CN");
  assert.equal(resolveLocale("unsupported", "ja-JP"), "en");

  const initialLocale = getLocale();
  let savedLocale = "";
  const storage = {
    setItem: (key: string, value: string) => {
      assert.equal(key, "blocklingo.uiLocale");
      savedLocale = value;
    },
  };

  setLocale("zh-CN", storage);
  assert.equal(savedLocale, "zh-CN");
  assert.equal(translate("action.send"), "发送");

  setLocale("en", storage);
  assert.equal(savedLocale, "en");
  assert.equal(translate("action.send"), "Send");
  setLocale(initialLocale, null);
});

test("the static shell exposes only the React mount point", () => {
  const html = readFileSync(
    "src/client/resources/blocklingo-web/index.html",
    "utf8",
  );
  assert.match(html, /<div id="root"><\/div>/);
  assert.doesNotMatch(html, /<template|data-i18n/);
  assert.ok(hasTranslationKey("settings.title"));
});

test("React components render localized dynamic message state", () => {
  const initialLocale = getLocale();
  setLocale("en", null);
  const header = renderToStaticMarkup(createElement(StationHeader, {
    locale: "en",
    connection: { state: "connected" },
    station: {
      name: "MC / TEST",
      address: "http://127.0.0.1:8765/",
      shareUrl: "http://192.0.2.1:8765/?token=fixture",
    },
    canManageSettings: false,
    onToggleLocale: () => undefined,
    onCopyPairingAddress: () => undefined,
    onOpenSettings: () => undefined,
  }));
  assert.match(header, /Game connected/);
  assert.match(header, /Tuning Settings/);
  assert.doesNotMatch(header, /read-only/);

  setLocale("zh-CN", null);
  const feed = renderToStaticMarkup(createElement(MessageFeed, {
    locale: "zh-CN",
    messages: [{
      id: "message-react",
      sender: "Alex",
      text: "Hello",
      translation: "你好",
      sourceLanguage: "en",
      targetLanguage: "zh-CN",
      direction: "incoming",
      timestamp: "2026-07-27T00:00:00Z",
      status: "complete",
      error: "",
      local: false,
    }],
    availableLanguages: [],
    translationMode: "bidirectional",
    setupIssue: null,
    canManageSettings: true,
    composerInputRef: { current: null },
    forceScrollVersion: 0,
    onOpenSettings: () => undefined,
    onRetry: () => undefined,
  }));
  assert.match(feed, /原文/);
  assert.match(feed, /译文/);
  assert.match(feed, /RX \/ 收到/);
  setLocale(initialLocale, null);
});

test("normalizes legacy bootstrap settings without weakening defaults", () => {
  const settings = normalizeSettings({
    configuration: {
      api: {
        baseUrl: "https://api.example.com/v1/chat/completions",
        model: "fixture-model",
        hasKey: "true",
      },
      translation: {
        reader: "ja",
        outgoing: "en",
        enabled: false,
      },
      web: {
        bind: "127.0.0.1",
        port: "9000",
        hasToken: true,
      },
    },
  });

  assert.deepEqual(settings, {
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "fixture-model",
    apiKeyConfigured: true,
    userLanguage: "ja",
    targetLanguage: "en",
    translationMode: "off",
    bindAddress: "127.0.0.1",
    port: 9000,
    accessTokenConfigured: true,
  });
});

test("normalizes and evaluates all translation modes", () => {
  assert.deepEqual(
    ["off", "incoming", "bidirectional"].map((translationMode) => ({
      translationMode,
      incoming: translatesIncoming(
        translationMode as "off" | "incoming" | "bidirectional",
      ),
      outgoing: translatesOutgoing(
        translationMode as "off" | "incoming" | "bidirectional",
      ),
    })),
    [
      { translationMode: "off", incoming: false, outgoing: false },
      { translationMode: "incoming", incoming: true, outgoing: false },
      { translationMode: "bidirectional", incoming: true, outgoing: true },
    ],
  );
  assert.equal(normalizeTranslationMode("incoming", undefined), "incoming");
  assert.equal(normalizeTranslationMode(undefined, true), "bidirectional");
  assert.equal(normalizeTranslationMode(undefined, false), "off");
  assert.equal(normalizeTranslationMode("unexpected", true), "off");
  assert.equal(normalizeTranslationMode(undefined, undefined), "bidirectional");
});

test("renders a controlled three-option translation mode fieldset", () => {
  const initialLocale = getLocale();
  setLocale("en", null);
  const markup = renderToStaticMarkup(createElement(
    TranslationModeFieldset,
    {
      value: "incoming",
      onChange: () => undefined,
    },
  ));

  assert.equal(Array.from(markup.matchAll(/type="radio"/g)).length, 3);
  assert.match(markup, /LAN remote chat only/);
  assert.match(markup, /Translate received messages/);
  assert.match(markup, /Translate received and sent/);
  assert.match(
    markup,
    /<input[^>]*checked=""[^>]*value="incoming"/,
  );

  assert.doesNotMatch(markup, /<fieldset[^>]*disabled/);
  setLocale(initialLocale, null);
});

test("keeps LAN preferences editable while omitting privileged controls", () => {
  const initialLocale = getLocale();
  setLocale("en", null);
  const settings = {
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "fixture-model",
    apiKeyConfigured: true,
    userLanguage: "zh-CN",
    targetLanguage: "en",
    translationMode: "bidirectional" as const,
    bindAddress: "0.0.0.0",
    port: 8765,
    accessTokenConfigured: true,
  };
  const sharedProps = {
    open: true,
    api: {
      request: async () => ({}),
      stripAccessTokenFromUrl: () => undefined,
    },
    settings,
    availableModels: ["fixture-model"],
    availableLanguages: [
      { code: "zh-CN", label: "简体中文" },
      { code: "en", label: "English" },
    ],
    onClose: () => undefined,
    onSettingsApplied: () => undefined,
    onRefreshBootstrap: async () => undefined,
    onShowToast: () => undefined,
  };

  const lanMarkup = renderToStaticMarkup(createElement(SettingsDialog, {
    ...sharedProps,
    canManageSettings: false,
  }));
  assert.match(lanMarkup, /Translation Mode/);
  assert.match(lanMarkup, /Language Route/);
  assert.match(lanMarkup, /apply to upcoming messages/);
  assert.match(lanMarkup, /id="save-settings"/);
  assert.match(lanMarkup, /<fieldset class="translation-mode">/);
  assert.match(lanMarkup, /id="user-language"/);
  assert.match(lanMarkup, /id="target-language"/);
  assert.doesNotMatch(
    lanMarkup,
    /<fieldset class="translation-mode"[^>]*disabled/,
  );
  assert.doesNotMatch(
    lanMarkup,
    /id="(?:user-language|target-language)"[^>]*disabled/,
  );
  assert.doesNotMatch(lanMarkup, /read-only|only view settings/);
  assert.doesNotMatch(lanMarkup, /Secrets remain/);
  assert.doesNotMatch(lanMarkup, /Translation Model/);
  assert.doesNotMatch(lanMarkup, /API Endpoint/);
  assert.doesNotMatch(lanMarkup, /API Key/);
  assert.doesNotMatch(lanMarkup, /LAN Access/);
  assert.doesNotMatch(lanMarkup, /Access Token/);
  assert.doesNotMatch(
    lanMarkup,
    /id="api-endpoint"|id="api-model"|id="api-key"|id="fetch-models"|id="model-discovery"|id="model-catalog"|id="clear-api-key"|id="bind-address"|id="server-port"|id="access-token"|id="test-api"/,
  );

  const localMarkup = renderToStaticMarkup(createElement(SettingsDialog, {
    ...sharedProps,
    canManageSettings: true,
  }));
  assert.match(localMarkup, /Translation Model/);
  assert.match(localMarkup, /API Endpoint/);
  assert.match(localMarkup, /LAN Access/);
  assert.match(localMarkup, /Access Token/);
  setLocale(initialLocale, null);
});

test("routes LAN saves through the narrow preferences contract", () => {
  const settings = {
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "fixture-model",
    apiKeyConfigured: true,
    userLanguage: "zh-CN",
    targetLanguage: "en",
    translationMode: "bidirectional" as const,
    bindAddress: "0.0.0.0",
    port: 8765,
    accessTokenConfigured: true,
  };
  const form = {
    endpoint: settings.endpoint,
    model: settings.model,
    apiKey: "must-not-leave-the-host-form",
    clearApiKey: false,
    translationMode: "incoming" as const,
    userLanguage: "ja",
    targetLanguage: "ko",
    bindAddress: "127.0.0.1",
    port: "9000",
    accessToken: "must-not-leave-the-host-form",
  };

  const lanRequest = settingsSaveRequest(false, form, settings);
  assert.equal(lanRequest.path, "/api/preferences");
  assert.deepEqual(lanRequest.payload, {
    userLanguage: "ja",
    targetLanguage: "ko",
    translationMode: "incoming",
  });

  const localRequest = settingsSaveRequest(true, form, settings);
  assert.equal(localRequest.path, "/api/settings");
  assert.ok("endpoint" in localRequest.payload);
  assert.ok("bindAddress" in localRequest.payload);
  assert.ok("apiKey" in localRequest.payload);
  assert.ok("accessToken" in localRequest.payload);
});

test("uses direction-aware failure labels in incoming-only mode", () => {
  const initialLocale = getLocale();
  setLocale("en", null);
  const messages: ChatMessage[] = [
    {
      id: "incoming-error",
      sender: "Alex",
      text: "Hello",
      translation: "",
      sourceLanguage: "en",
      targetLanguage: "zh-CN",
      direction: "incoming",
      timestamp: "2026-07-27T00:00:00Z",
      status: "error",
      error: "Incoming failed",
      local: false,
    },
    {
      id: "outgoing-error",
      sender: "You",
      text: "Hello",
      translation: "",
      sourceLanguage: "zh-CN",
      targetLanguage: "en",
      direction: "outgoing",
      timestamp: "2026-07-27T00:00:01Z",
      status: "error",
      error: "Outgoing failed",
      local: true,
    },
  ];
  const markup = renderToStaticMarkup(createElement(MessageFeed, {
    locale: "en",
    messages,
    availableLanguages: [],
    translationMode: "incoming",
    setupIssue: null,
    canManageSettings: true,
    composerInputRef: { current: null },
    forceScrollVersion: 0,
    onOpenSettings: () => undefined,
    onRetry: () => undefined,
  }));

  assert.match(markup, /Translation interrupted/);
  assert.match(markup, /Send failed/);
  setLocale(initialLocale, null);
});

test("normalizes message aliases and completed status", () => {
  assert.deepEqual(
    normalizeMessage({
      messageId: "message-1",
      originalText: "hello",
      translatedText: "你好",
      author: {
        displayName: "FixturePlayer",
        isSelf: true,
      },
      source_language: "en",
      target_language: "zh-CN",
      created_at: "2026-07-26T00:00:00Z",
      translationStatus: "done",
    }, "FixturePlayer"),
    {
      id: "message-1",
      text: "hello",
      translation: "你好",
      sender: "FixturePlayer",
      direction: "outgoing",
      sourceLanguage: "en",
      targetLanguage: "zh-CN",
      timestamp: "2026-07-26T00:00:00Z",
      status: "complete",
    },
  );
});

test("keeps streaming state and translation monotonic", () => {
  const existing: ChatMessage = {
    id: "message-2",
    sender: "FixturePlayer",
    text: "hello",
    translation: "translated text",
    sourceLanguage: "en",
    targetLanguage: "zh-CN",
    direction: "incoming",
    timestamp: "2026-07-26T00:00:00Z",
    status: "streaming",
    error: "",
    local: false,
  };

  assert.deepEqual(
    mergeMessage(existing, {
      translation: "short",
      status: "pending",
    }),
    existing,
  );
  assert.equal(
    mergeMessage(existing, {
      translation: "translated text complete",
      status: "complete",
    }).status,
    "complete",
  );
});

test("normalizes full and incremental translation events", () => {
  assert.deepEqual(
    normalizeTranslationDelta({
      messageId: "message-3",
      translation: "完整译文",
      target_language: "zh-CN",
    }),
    {
      id: "message-3",
      translation: "完整译文",
      targetLanguage: "zh-CN",
    },
  );
  assert.deepEqual(
    normalizeTranslationDelta({
      id: "message-3",
      chunk: "增量",
    }),
    {
      id: "message-3",
      delta: "增量",
    },
  );
});

test("deduplicates models and accepts language aliases", () => {
  assert.deepEqual(
    normalizeModelList([
      " model-b ",
      { id: "model-a" },
      { name: "model-a" },
      "",
    ]),
    ["model-b", "model-a"],
  );
  assert.deepEqual(
    normalizeAvailableLanguages([
      "ja",
      { value: "fixture", nativeName: "Fixture Language" },
    ]),
    [
      { code: "ja", label: "日本語" },
      { code: "fixture", label: "Fixture Language" },
    ],
  );
});

test("ApiClient forwards pairing token only to same-origin API URLs", async () => {
  let requestedUrl = "";
  let requestedInit: RequestInit | undefined;
  const fetchFixture: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    requestedInit = init;
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  };
  let replacedUrl = "";
  const client = new ApiClient({
    fetch: fetchFixture,
    location: {
      origin: "http://127.0.0.1:8765",
      href: "http://127.0.0.1:8765/?token=TOKEN&view=chat#latest",
      search: "?token=TOKEN&view=chat",
    },
    history: {
      state: { fixture: true },
      replaceState: (_data, _unused, url) => {
        replacedUrl = String(url);
      },
    },
  });

  await client.request("/api/messages", {
    method: "POST",
    body: JSON.stringify({ text: "hello" }),
  });
  const requestUrl = new URL(requestedUrl);
  assert.equal(requestUrl.origin, "http://127.0.0.1:8765");
  assert.equal(requestUrl.pathname, "/api/messages");
  assert.equal(requestUrl.searchParams.get("token"), "TOKEN");
  assert.equal(requestedInit?.credentials, "same-origin");
  assert.equal(requestedInit?.cache, "no-store");
  assert.equal(
    new Headers(requestedInit?.headers).get("Content-Type"),
    "application/json",
  );

  client.stripAccessTokenFromUrl();
  assert.equal(replacedUrl, "/?view=chat#latest");
});

test("rejects non-HTTP pairing URLs", () => {
  assert.equal(safeShareUrl("javascript:alert(1)"), "");
  assert.equal(
    safeShareUrl("http://192.0.2.1:8765/?token=TOKEN"),
    "http://192.0.2.1:8765/?token=TOKEN",
  );
});
