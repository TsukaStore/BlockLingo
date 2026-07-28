import { networkInterfaces } from "node:os";

const defaultPreviewHost = "127.0.0.1";
const defaultPreviewPort = 4173;
export const previewCspNonce = "blocklingo-preview";
const requestBodyLimit = 64 * 1024;
const translationPreferenceFields = new Set([
  "translationMode",
  "userLanguage",
  "targetLanguage",
]);
const availableLanguages = [
  { code: "auto", label: "Auto detect" },
  { code: "zh-CN", label: "简体中文" },
  { code: "zh-TW", label: "繁體中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
];
const availableModels = [
  "gpt-4.1-mini",
  "gpt-4.1",
  "qwen-plus",
  "deepseek-chat",
];
const eventClients = new Set();
const scheduledTimers = new Set();
let settings = {
  endpoint: "https://api.example.com/v1/chat/completions",
  model: "gpt-4.1-mini",
  apiKeyConfigured: true,
  userLanguage: "zh-CN",
  targetLanguage: "en",
  translationMode: "bidirectional",
  bindAddress: "0.0.0.0",
  port: 8765,
  accessTokenConfigured: true,
};
let messages = createSeedMessages();
let messageSequence = messages.length;

class PreviewHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createSeedMessages() {
  return [
    {
      id: "preview-incoming-1",
      sender: "Alex",
      text: "Are we heading to the ancient city tonight?",
      translation: "我们今晚要去远古城市吗",
      sourceLanguage: "en",
      targetLanguage: "zh-CN",
      direction: "incoming",
      timestamp: minutesAgo(8),
      status: "complete",
      error: "",
    },
    {
      id: "preview-outgoing-1",
      sender: "PreviewPlayer",
      text: "带上夜视药水，我在传送门旁边等你",
      translation: "Bring night vision potions, I'll wait by the portal",
      sourceLanguage: "zh-CN",
      targetLanguage: "en",
      direction: "outgoing",
      timestamp: minutesAgo(6),
      status: "complete",
      error: "",
    },
    {
      id: "preview-incoming-2",
      sender: "Steve",
      text: "了解 (ง •̀_•́)ง",
      translation: "Got it (ง •̀_•́)ง",
      sourceLanguage: "zh-CN",
      targetLanguage: "en",
      direction: "incoming",
      timestamp: minutesAgo(3),
      status: "complete",
      error: "",
    },
  ];
}

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function parsePreviewPort(value) {
  if (value === undefined || value === "") {
    return defaultPreviewPort;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
    throw new Error(
      "BLOCKLINGO_PREVIEW_PORT must be an integer between 1024 and 65535",
    );
  }
  return port;
}

export function parsePreviewHost(value) {
  if (value === undefined || value === "") {
    return defaultPreviewHost;
  }
  if (value === defaultPreviewHost || value === "0.0.0.0") {
    return value;
  }
  throw new Error(
    "BLOCKLINGO_PREVIEW_HOST must be 127.0.0.1 or 0.0.0.0",
  );
}

function lanAddresses() {
  const addresses = new Set();
  for (const interfaces of Object.values(networkInterfaces())) {
    for (const address of interfaces ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        addresses.add(address.address);
      }
    }
  }
  return [...addresses].sort();
}

function parseCookies(header) {
  const cookies = new Map();
  for (const item of String(header ?? "").split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) {
      continue;
    }
    cookies.set(
      item.slice(0, separator).trim(),
      decodeURIComponent(item.slice(separator + 1).trim()),
    );
  }
  return cookies;
}

function previewMode(request, url) {
  if (!isLoopbackClient(request)) {
    return "lan";
  }
  const queryMode = url.searchParams.get("mode");
  if (queryMode === "lan" || queryMode === "local") {
    return queryMode;
  }
  const cookieMode = parseCookies(request.headers.cookie).get(
    "blocklingoPreviewMode",
  );
  return cookieMode === "lan" ? "lan" : "local";
}

function isLoopbackClient(request) {
  const address = request.socket.remoteAddress ?? "";
  return address === "127.0.0.1"
    || address === "::1"
    || address.startsWith("::ffff:127.");
}

function applyCommonHeaders(response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    `script-src 'self' 'nonce-${previewCspNonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self' ws:",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "));
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
}

function sendJson(response, status, body) {
  applyCommonHeaders(response);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > requestBodyLimit) {
      throw new PreviewHttpError(413, "Request body is too large");
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) {
    return {};
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error();
    }
    return body;
  } catch {
    throw new PreviewHttpError(400, "Request body must be a JSON object");
  }
}

function publicSettings() {
  return { ...settings };
}

function bootstrapBody(mode, previewHost, previewPort) {
  const localMode = mode === "local";
  const shareUrl = localMode
    ? "http://192.168.1.42:8765/?token=preview-not-a-real-token"
    : undefined;
  return {
    ...publicSettings(),
    messages,
    availableLanguages,
    availableModels,
    serverTime: new Date().toISOString(),
    authenticated: true,
    canManageSettings: localMode,
    gameConnected: false,
    server: {
      name: localMode ? "PREVIEW / LOCAL" : "PREVIEW / LAN",
      address: `${previewHost}:${previewPort}`,
      ...(shareUrl ? { shareUrl } : {}),
    },
    ...(shareUrl ? { shareUrl, lanUrl: shareUrl } : {}),
    player: {
      name: "PreviewPlayer",
    },
  };
}

function schedule(callback, delay) {
  const timer = setTimeout(() => {
    scheduledTimers.delete(timer);
    callback();
  }, delay);
  scheduledTimers.add(timer);
}

function sseFrame(eventName, payload) {
  const json = JSON.stringify(payload);
  const envelope = JSON.stringify({
    type: eventName,
    payload,
  });
  return `event: ${eventName}\ndata: ${json}\n\ndata: ${envelope}\n\n`;
}

function broadcast(eventName, payload) {
  const frame = sseFrame(eventName, payload);
  for (const client of eventClients) {
    client.write(frame);
  }
}

function addEventClient(request, response) {
  applyCommonHeaders(response);
  response.writeHead(200, {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  response.write(": BlockLingo preview event stream\n\n");
  eventClients.add(response);
  response.write(sseFrame("hello", {
    preview: true,
    serverTime: new Date().toISOString(),
  }));

  const close = () => {
    eventClients.delete(response);
  };
  request.on("close", close);
  response.on("close", close);
}

function updateSettings(input) {
  const next = { ...settings };
  for (const key of [
    "endpoint",
    "model",
    "userLanguage",
    "targetLanguage",
    "bindAddress",
  ]) {
    if (typeof input[key] === "string") {
      next[key] = input[key];
    }
  }
  const hasTranslationMode = Object.hasOwn(input, "translationMode");
  const hasLegacyTranslationEnabled = Object.hasOwn(
    input,
    "translationEnabled",
  );
  if (hasTranslationMode && hasLegacyTranslationEnabled) {
    throw new PreviewHttpError(
      400,
      "Use translationMode instead of sending both translation fields",
    );
  }
  if (hasTranslationMode) {
    if (
      input.translationMode !== "off"
      && input.translationMode !== "incoming"
      && input.translationMode !== "bidirectional"
    ) {
      throw new PreviewHttpError(
        400,
        "translationMode must be off, incoming, or bidirectional",
      );
    }
    next.translationMode = input.translationMode;
  } else if (typeof input.translationEnabled === "boolean") {
    next.translationMode = input.translationEnabled
      ? "bidirectional"
      : "off";
  }
  if (
    Number.isInteger(input.port)
    && input.port >= 1024
    && input.port <= 65_535
  ) {
    next.port = input.port;
  }
  if (input.clearApiKey === true) {
    next.apiKeyConfigured = false;
  } else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    next.apiKeyConfigured = true;
  }
  if (
    input.clearAccessToken === true
    || (typeof input.accessToken === "string" && input.accessToken.trim())
  ) {
    next.accessTokenConfigured = true;
  }
  settings = next;
  return publicSettings();
}

function updateTranslationPreferences(input) {
  const fields = Object.keys(input);
  if (fields.length === 0) {
    throw new PreviewHttpError(
      400,
      "At least one translation preference is required",
    );
  }
  for (const field of fields) {
    if (!translationPreferenceFields.has(field)) {
      throw new PreviewHttpError(
        400,
        `Unsupported translation preference field: ${field}`,
      );
    }
  }

  const next = { ...settings };
  if (Object.hasOwn(input, "translationMode")) {
    if (
      input.translationMode !== "off"
      && input.translationMode !== "incoming"
      && input.translationMode !== "bidirectional"
    ) {
      throw new PreviewHttpError(
        400,
        "translationMode must be off, incoming, or bidirectional",
      );
    }
    next.translationMode = input.translationMode;
  }
  for (const field of ["userLanguage", "targetLanguage"]) {
    if (!Object.hasOwn(input, field)) {
      continue;
    }
    if (
      typeof input[field] !== "string"
      || !input[field].trim()
      || input[field].trim().length > 64
      || /[\u0000-\u001f\u007f-\u009f]/u.test(input[field])
    ) {
      throw new PreviewHttpError(400, `${field} is invalid`);
    }
    next[field] = input[field].trim();
  }
  settings = next;
  return publicSettings();
}

function translatedPreview(text, targetLanguage) {
  if (targetLanguage === "en") {
    const exactTranslations = new Map([
      ["准备好出发了吗", "Ready to head out"],
      ["我马上就来", "I'm on my way"],
      ["有人需要钻石镐吗", "Anyone need a diamond pickaxe"],
    ]);
    return exactTranslations.get(text) ?? `Preview translation: ${text}`;
  }
  if (targetLanguage === "zh-CN") {
    return `预览译文：${text}`;
  }
  return `[${targetLanguage} preview] ${text}`;
}

function queueMessage(text) {
  const message = createPreviewMessage(
    "PreviewPlayer",
    text,
    settings.userLanguage,
    settings.targetLanguage,
    "outgoing",
  );

  if (settings.translationMode !== "bidirectional") {
    completePreviewPassthrough(message);
    return message;
  }

  schedulePreviewTranslation(message);
  return message;
}

function queueIncomingMessage(text, sender) {
  const message = createPreviewMessage(
    sender,
    text,
    "auto",
    settings.userLanguage,
    "incoming",
  );
  broadcast("chat/message.created", { ...message });

  if (settings.translationMode === "off") {
    completePreviewPassthrough(message);
    return message;
  }

  schedulePreviewTranslation(message);
  return message;
}

function createPreviewMessage(
  sender,
  text,
  sourceLanguage,
  targetLanguage,
  direction,
) {
  messageSequence += 1;
  const message = {
    id: `preview-message-${messageSequence}`,
    sender,
    text,
    translation: "",
    sourceLanguage,
    targetLanguage,
    direction,
    timestamp: new Date().toISOString(),
    status: "pending",
    error: "",
  };
  messages = [...messages, message];
  return message;
}

function completePreviewPassthrough(message) {
  message.translation = message.text;
  message.status = "complete";
  broadcast("translation.completed", {
    message: { ...message },
  });
}

function schedulePreviewTranslation(message) {
  schedule(() => {
    message.status = "streaming";
    broadcast("translation.started", {
      messageId: message.id,
    });
  }, 180);

  const translation = translatedPreview(
    message.text,
    message.targetLanguage,
  );
  const splitAt = Math.max(1, Math.ceil(translation.length / 2));
  const chunks = [
    translation.slice(0, splitAt),
    translation.slice(splitAt),
  ].filter(Boolean);
  chunks.forEach((chunk, index) => {
    schedule(() => {
      message.translation += chunk;
      broadcast("translation.delta", {
        messageId: message.id,
        delta: chunk,
        targetLanguage: message.targetLanguage,
      });
    }, 420 + index * 320);
  });

  schedule(() => {
    message.translation = translation;
    message.status = "complete";
    broadcast("translation.completed", {
      message: { ...message },
    });
  }, 520 + chunks.length * 320);
}

async function handleApi(
  request,
  response,
  url,
  previewHost,
  previewPort,
) {
  const mode = previewMode(request, url);
  if (url.pathname === "/api/bootstrap" && request.method === "GET") {
    sendJson(
      response,
      200,
      bootstrapBody(mode, previewHost, previewPort),
    );
    return true;
  }
  if (url.pathname === "/api/events" && request.method === "GET") {
    addEventClient(request, response);
    return true;
  }
  if (url.pathname === "/api/messages" && request.method === "POST") {
    const body = await readJson(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      throw new PreviewHttpError(400, "text is required");
    }
    sendJson(response, 202, queueMessage(text));
    return true;
  }
  if (url.pathname === "/__preview/incoming" && request.method === "POST") {
    const body = await readJson(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const sender = typeof body.sender === "string" && body.sender.trim()
      ? body.sender.trim().slice(0, 64)
      : "PreviewFriend";
    if (!text) {
      throw new PreviewHttpError(400, "text is required");
    }
    sendJson(response, 202, queueIncomingMessage(text, sender));
    return true;
  }
  if (url.pathname === "/api/settings" && request.method === "GET") {
    sendJson(response, 200, publicSettings());
    return true;
  }
  if (url.pathname === "/api/preferences" && request.method === "PUT") {
    const updated = updateTranslationPreferences(await readJson(request));
    broadcast("settings.updated", updated);
    sendJson(response, 200, updated);
    return true;
  }
  if (url.pathname === "/api/settings" && request.method === "PUT") {
    if (mode !== "local") {
      throw new PreviewHttpError(
        403,
        "Settings can only be changed from the host device",
      );
    }
    const updated = updateSettings(await readJson(request));
    broadcast("settings.updated", updated);
    sendJson(response, 200, {
      ...updated,
      restartScheduled: false,
    });
    return true;
  }
  if (url.pathname === "/api/models" && request.method === "POST") {
    if (mode !== "local") {
      throw new PreviewHttpError(
        403,
        "Model discovery is only available on the host device",
      );
    }
    await readJson(request);
    sendJson(response, 200, {
      ok: true,
      models: availableModels,
      count: availableModels.length,
      latencyMs: 86,
    });
    return true;
  }
  if (url.pathname === "/api/test" && request.method === "POST") {
    if (mode !== "local") {
      throw new PreviewHttpError(
        403,
        "Connection testing is only available on the host device",
      );
    }
    const body = await readJson(request);
    sendJson(response, 200, {
      ok: true,
      message: "Preview connection succeeded",
      reply: "BlockLingo preview ready",
      model: typeof body.model === "string" && body.model
        ? body.model
        : settings.model,
      latencyMs: 124,
    });
    return true;
  }
  return false;
}

async function handleRequest(
  request,
  response,
  next,
  previewHost,
  previewPort,
) {
  const url = new URL(
    request.url ?? "/",
    `http://${previewHost}:${previewPort}`,
  );
  if (url.pathname === "/favicon.ico") {
    applyCommonHeaders(response);
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === "/__preview/health" && request.method === "GET") {
    sendJson(response, 200, {
      ok: true,
      mode: previewMode(request, url),
      translationMode: settings.translationMode,
    });
    return;
  }
  if (
    await handleApi(
      request,
      response,
      url,
      previewHost,
      previewPort,
    )
  ) {
    return;
  }
  if (
    url.pathname.startsWith("/api/")
    || url.pathname.startsWith("/__preview/")
  ) {
    sendError(response, 404, "Not found");
    return;
  }
  if (
    request.method === "GET"
    && (url.pathname === "/" || url.pathname === "/index.html")
    && url.searchParams.has("mode")
  ) {
    response.setHeader(
      "Set-Cookie",
      `blocklingoPreviewMode=${previewMode(request, url)}; Path=/; HttpOnly; SameSite=Strict`,
    );
  }
  applyCommonHeaders(response);
  next();
}

export function blockLingoPreviewPlugin({
  previewHost = defaultPreviewHost,
  previewPort = defaultPreviewPort,
} = {}) {
  return {
    name: "blocklingo-preview-api",
    apply: "serve",
    configureServer(server) {
      let closed = false;
      const keepaliveTimer = setInterval(() => {
        for (const client of eventClients) {
          client.write(": keepalive\n\n");
        }
      }, 15_000);

      const close = () => {
        if (closed) {
          return;
        }
        closed = true;
        clearInterval(keepaliveTimer);
        for (const timer of scheduledTimers) {
          clearTimeout(timer);
        }
        scheduledTimers.clear();
        for (const client of eventClients) {
          client.end();
        }
        eventClients.clear();
      };

      server.httpServer?.once("close", close);
      server.httpServer?.once("listening", () => {
        console.log("");
        console.log(
          `BlockLingo WebUI preview: http://127.0.0.1:${previewPort}/?mode=local`,
        );
        if (previewHost === "0.0.0.0") {
          const addresses = lanAddresses();
          if (addresses.length === 0) {
            console.log(
              `LAN preferences preview:   http://<this-device-ip>:${previewPort}/`,
            );
          } else {
            for (const address of addresses) {
              console.log(
                `LAN preferences preview:   http://${address}:${previewPort}/`,
              );
            }
          }
        } else {
          console.log(
            `LAN preferences preview:   http://${previewHost}:${previewPort}/?mode=lan`,
          );
        }
      });

      server.middlewares.use((request, response, next) => {
        void handleRequest(
          request,
          response,
          next,
          previewHost,
          previewPort,
        ).catch((error) => {
          if (response.headersSent) {
            response.destroy(error);
            return;
          }
          const status = error instanceof PreviewHttpError
            ? error.status
            : 500;
          const message = error instanceof PreviewHttpError
            ? error.message
            : "Preview server request failed";
          if (!(error instanceof PreviewHttpError)) {
            server.config.logger.error(error);
          }
          sendError(response, status, message);
        });
      });
    },
  };
}
