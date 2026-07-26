import assert from "node:assert/strict";
import test from "node:test";

import { ApiClient } from "../../client/web/api";
import {
  mergeMessage,
  normalizeAvailableLanguages,
  normalizeMessage,
  normalizeModelList,
  normalizeSettings,
  normalizeTranslationDelta,
  safeShareUrl,
} from "../../client/web/normalizers";
import type { ChatMessage } from "../../client/web/types";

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
    translationEnabled: false,
    bindAddress: "127.0.0.1",
    port: 9000,
    accessTokenConfigured: true,
  });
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
