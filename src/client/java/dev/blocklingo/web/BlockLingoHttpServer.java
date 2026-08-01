package dev.blocklingo.web;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.blocklingo.chat.ChatRecord;
import dev.blocklingo.chat.ChatService;
import dev.blocklingo.config.BlockLingoConfig;
import dev.blocklingo.config.ConfigStore;
import dev.blocklingo.config.TranslationMode;
import dev.blocklingo.config.TranslationPreferencesUpdate;
import dev.blocklingo.llm.ChatCompletionsClient;
import dev.blocklingo.llm.ModelCatalog;
import net.minecraft.client.Minecraft;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Enumeration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** Embedded, token-authenticated LAN WebUI and JSON/SSE API. */
public final class BlockLingoHttpServer implements AutoCloseable {
    private static final Logger LOGGER = LoggerFactory.getLogger("BlockLingo/Web");
    private static final int MAX_REQUEST_BYTES = 1_048_576;
    private static final String TOKEN_COOKIE = "blocklingo_token";

    private final Gson gson = new GsonBuilder().disableHtmlEscaping().create();
    private final ConfigStore configStore;
    private final ChatService chatService;
    private final ChatCompletionsClient completions;
    private final SseHub events;
    private final ExecutorService requests = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "BlockLingo HTTP");
        thread.setDaemon(true);
        return thread;
    });
    private final ScheduledExecutorService restarts = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "BlockLingo HTTP restart");
        thread.setDaemon(true);
        return thread;
    });

    private volatile HttpServer server;

    public BlockLingoHttpServer(
        ConfigStore configStore,
        ChatService chatService,
        ChatCompletionsClient completions,
        SseHub events
    ) {
        this.configStore = configStore;
        this.chatService = chatService;
        this.completions = completions;
        this.events = events;
    }

    public synchronized void start() throws IOException {
        if (server != null) {
            return;
        }
        server = create(configStore.snapshot());
        server.start();
        BlockLingoConfig config = configStore.snapshot();
        LOGGER.info("BlockLingo WebUI listening on {}:{}", config.bindAddress, config.port);
    }

    private HttpServer create(BlockLingoConfig config) throws IOException {
        InetAddress address = InetAddress.getByName(config.bindAddress);
        HttpServer created = HttpServer.create(new InetSocketAddress(address, config.port), 32);
        created.setExecutor(requests);
        created.createContext("/api/bootstrap", exchange -> api(exchange, false, this::bootstrap));
        created.createContext("/api/events", exchange -> api(exchange, false, this::events));
        created.createContext("/api/messages", exchange -> api(exchange, false, this::messages));
        created.createContext("/api/preferences", exchange -> api(exchange, false, this::preferences));
        created.createContext("/api/settings", exchange -> api(exchange, false, this::settings));
        created.createContext("/api/test", exchange -> api(exchange, true, this::test));
        created.createContext("/api/models", exchange -> api(exchange, true, this::models));
        created.createContext("/", this::staticAsset);
        return created;
    }

    private void bootstrap(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "GET");
        JsonObject response = publicSettings(configStore.snapshot());
        response.add("messages", gson.toJsonTree(chatService.repository().snapshot()));
        response.addProperty("serverTime", Instant.now().toString());
        response.addProperty("authenticated", true);
        response.addProperty("canManageSettings", isLoopback(exchange));
        response.addProperty("gameConnected", Minecraft.getInstance().getConnection() != null);
        if (isLoopback(exchange)) {
            BlockLingoConfig config = configStore.snapshot();
            String shareUrl = "http://" + findShareHost() + ":" + config.port
                + "/?token=" + config.accessToken;
            response.addProperty("shareUrl", shareUrl);
            response.addProperty("lanUrl", shareUrl);
        }
        sendJson(exchange, 200, response);
    }

    private void events(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "GET");
        events.connect(exchange);
    }

    private void messages(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "POST");
        JsonObject request = readJson(exchange);
        String text = requiredString(request, "text", 4_000);
        String targetLanguage = optionalString(request, "targetLanguage", 64);
        ChatRecord record = chatService.queueOutgoing(text, targetLanguage);
        sendJson(exchange, 202, gson.toJsonTree(record));
    }

    private void settings(HttpExchange exchange) throws Exception {
        if (exchange.getRequestMethod().equals("GET")) {
            sendJson(exchange, 200, publicSettings(configStore.snapshot()));
            return;
        }
        requireMethod(exchange, "PUT");
        requireLoopback(exchange);

        JsonObject request = readJson(exchange);
        BlockLingoConfig before = configStore.snapshot();
        BlockLingoConfig updated = configStore.update(config -> applySettings(config, request));
        boolean restartRequired = before.port != updated.port
            || !before.bindAddress.equals(updated.bindAddress);
        boolean tokenRotated = !before.accessToken.equals(updated.accessToken);

        JsonObject response = publicSettings(updated);
        response.addProperty("restartScheduled", restartRequired);
        exchange.getResponseHeaders().add(
            "Set-Cookie",
            TOKEN_COOKIE + "=" + updated.accessToken + "; HttpOnly; SameSite=Strict; Path=/"
        );
        events.broadcast("settings.updated", response);
        sendJson(exchange, 200, response);

        if (tokenRotated) {
            events.disconnectAll();
        }

        if (restartRequired) {
            restarts.schedule(this::restartSafely, 500, TimeUnit.MILLISECONDS);
        }
    }

    private void preferences(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "PUT");
        TranslationPreferencesUpdate update;
        try {
            update = TranslationPreferencesUpdate.fromJson(readJson(exchange));
        } catch (IllegalArgumentException invalid) {
            throw new BadRequest(invalid.getMessage());
        }

        BlockLingoConfig updated = configStore.update(config -> {
            if (update.translationMode() != null) {
                config.translationMode = update.translationMode();
            }
            if (update.userLanguage() != null) {
                config.userLanguage = update.userLanguage();
            }
            if (update.targetLanguage() != null) {
                config.targetLanguage = update.targetLanguage();
            }
            return config;
        });
        JsonObject response = publicSettings(updated);
        events.broadcast("settings.updated", response);
        sendJson(exchange, 200, response);
    }

    private void test(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "POST");
        JsonObject request = readJson(exchange);
        BlockLingoConfig draft = applySettings(configStore.snapshot(), request);
        long startedAt = System.nanoTime();
        String reply;
        try {
            reply = completions.test(draft);
        } catch (IllegalArgumentException invalid) {
            throw new BadRequest(invalid.getMessage());
        } catch (IOException upstream) {
            throw new UpstreamFailure(safeUpstreamError(upstream));
        }
        JsonObject response = new JsonObject();
        response.addProperty("ok", true);
        response.addProperty("message", "Chat Completions connection succeeded");
        response.addProperty("reply", reply);
        response.addProperty("model", draft.model);
        response.addProperty("latencyMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt));
        sendJson(exchange, 200, response);
    }

    private void models(HttpExchange exchange) throws Exception {
        requireMethod(exchange, "POST");
        JsonObject request = readJson(exchange);
        BlockLingoConfig draft = configStore.snapshot();
        String savedEndpoint = draft.endpoint;

        String endpoint = optionalString(request, "endpoint", 2_048);
        if (endpoint != null) {
            if (endpoint.isBlank()) {
                throw new BadRequest("endpoint is required");
            }
            draft.endpoint = endpoint;
        }
        String draftApiKey = optionalString(request, "apiKey", 16_384);
        draft.apiKey = ModelCatalog.effectiveApiKey(
            draft.apiKey,
            draftApiKey,
            boolOrFalse(request, "clearApiKey"),
            endpoint != null && !endpoint.equals(savedEndpoint)
        );

        long startedAt = System.nanoTime();
        java.util.List<String> modelIds;
        try {
            modelIds = completions.listModels(draft);
        } catch (IllegalArgumentException invalid) {
            throw new BadRequest(invalid.getMessage());
        } catch (IOException upstream) {
            throw new UpstreamFailure(safeUpstreamError(upstream));
        }

        JsonObject response = new JsonObject();
        response.addProperty("ok", true);
        response.add("models", gson.toJsonTree(modelIds));
        response.addProperty("count", modelIds.size());
        response.addProperty("latencyMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt));
        sendJson(exchange, 200, response);
    }

    private BlockLingoConfig applySettings(BlockLingoConfig config, JsonObject request) {
        String previousEndpoint = config.endpoint;
        String bindAddress = optionalString(request, "bindAddress", 255);
        String endpoint = optionalString(request, "endpoint", 2_048);
        String model = optionalString(request, "model", 255);
        String apiKey = optionalString(request, "apiKey", 16_384);
        String accessToken = optionalString(request, "accessToken", 512);
        String userLanguage = optionalString(request, "userLanguage", 64);
        String targetLanguage = optionalString(request, "targetLanguage", 64);
        boolean endpointChanged = endpoint != null && !endpoint.equals(previousEndpoint);
        boolean clearApiKey = boolOrFalse(request, "clearApiKey");

        if (bindAddress != null) {
            try {
                InetAddress.getByName(bindAddress);
            } catch (Exception invalid) {
                throw new BadRequest("bindAddress is invalid");
            }
            config.bindAddress = bindAddress;
        }
        if (endpoint != null) {
            validateEndpoint(endpoint);
            config.endpoint = endpoint;
        }
        if (model != null) {
            config.model = model;
        }
        config.apiKey = ModelCatalog.effectiveApiKey(
            config.apiKey,
            apiKey,
            clearApiKey,
            endpointChanged
        );
        if (accessToken != null) {
            if (!accessToken.matches("[A-Za-z0-9._~-]{16,512}")) {
                throw new BadRequest(
                    "accessToken must be 16-512 cookie-safe characters (letters, digits, dot, underscore, tilde, hyphen)"
                );
            }
            config.accessToken = accessToken;
        }
        if (userLanguage != null) {
            config.userLanguage = userLanguage;
        }
        if (targetLanguage != null) {
            config.targetLanguage = targetLanguage;
        }
        if (request.has("port")) {
            int port = integer(request, "port");
            if (port < 1_024 || port > 65_535) {
                throw new BadRequest("port must be between 1024 and 65535");
            }
            config.port = port;
        }
        if (request.has("translationMode") && request.has("translationEnabled")) {
            throw new BadRequest(
                "Use translationMode instead of sending both translation fields"
            );
        }
        if (request.has("translationMode")) {
            try {
                config.translationMode = TranslationMode.fromWire(
                    requiredString(request, "translationMode", 32)
                );
            } catch (IllegalArgumentException invalid) {
                throw new BadRequest(invalid.getMessage());
            }
        } else if (request.has("translationEnabled")) {
            config.translationMode = bool(request, "translationEnabled")
                ? TranslationMode.BIDIRECTIONAL
                : TranslationMode.OFF;
        }
        if (boolOrFalse(request, "clearAccessToken")) {
            // Authentication is never disabled. "Clear" rotates to a fresh,
            // cryptographically random token instead.
            config.accessToken = BlockLingoConfig.newAccessToken();
        }
        config.normalize();
        return config;
    }

    private void api(HttpExchange exchange, boolean loopbackOnly, ThrowingHandler handler) {
        applySecurityHeaders(exchange.getResponseHeaders());
        try {
            if (!isLanOrLoopback(exchange)) {
                sendError(exchange, 403, "Only local network clients are allowed");
                return;
            }
            if (exchange.getRequestMethod().equals("OPTIONS")) {
                exchange.getResponseHeaders().set("Allow", "GET, POST, PUT, OPTIONS");
                exchange.sendResponseHeaders(204, -1);
                return;
            }
            if (!authenticated(exchange)) {
                exchange.getResponseHeaders().set("WWW-Authenticate", "Bearer realm=\"BlockLingo\"");
                sendError(exchange, 401, "Authentication required");
                return;
            }
            if (loopbackOnly) {
                requireLoopback(exchange);
            }
            if (exchange.getRequestMethod().equals("POST") || exchange.getRequestMethod().equals("PUT")) {
                requireSameOriginJson(exchange);
            }
            handler.handle(exchange);
        } catch (Forbidden forbidden) {
            sendError(exchange, 403, forbidden.getMessage());
        } catch (UpstreamFailure upstream) {
            sendError(exchange, 502, upstream.getMessage());
        } catch (BadRequest badRequest) {
            sendError(exchange, 400, badRequest.getMessage());
        } catch (MethodNotAllowed method) {
            exchange.getResponseHeaders().set("Allow", method.allowed);
            sendError(exchange, 405, "Method not allowed");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            sendError(exchange, 503, "Request was interrupted");
        } catch (Exception failure) {
            LOGGER.warn("BlockLingo WebUI request failed: {}", failure.getClass().getSimpleName());
            sendError(exchange, 500, safeServerError(failure));
        } finally {
            exchange.close();
        }
    }

    private void staticAsset(HttpExchange exchange) {
        applySecurityHeaders(exchange.getResponseHeaders());
        try {
            if (!isLanOrLoopback(exchange)) {
                sendError(exchange, 403, "Only local network clients are allowed");
                return;
            }
            requireMethod(exchange, "GET");
            maybeSetAuthCookie(exchange);

            String path = exchange.getRequestURI().getPath();
            String file = switch (path) {
                case "/", "/index.html", "/blocklingo-web/index.html" -> "index.html";
                case "/styles.css", "/blocklingo-web/styles.css" -> "styles.css";
                case "/app.js", "/blocklingo-web/app.js" -> "app.js";
                case "/assets/style.css" -> "assets/style.css";
                case "/assets/app.js" -> "assets/app.js";
                default -> null;
            };
            if (file == null) {
                sendError(exchange, 404, "Not found");
                return;
            }
            try (InputStream resource = getClass().getClassLoader()
                .getResourceAsStream("blocklingo-web/" + file)) {
                if (resource == null) {
                    sendError(exchange, 404, "WebUI asset not found");
                    return;
                }
                byte[] body = resource.readAllBytes();
                exchange.getResponseHeaders().set("Content-Type", contentType(file));
                exchange.getResponseHeaders().set("Cache-Control", "no-store");
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
            }
        } catch (MethodNotAllowed method) {
            exchange.getResponseHeaders().set("Allow", method.allowed);
            sendError(exchange, 405, "Method not allowed");
        } catch (Exception failure) {
            sendError(exchange, 500, "Could not serve WebUI asset");
        } finally {
            exchange.close();
        }
    }

    private synchronized void restartSafely() {
        HttpServer previous = server;
        if (previous != null) {
            previous.stop(0);
            server = null;
        }
        try {
            start();
        } catch (IOException failure) {
            LOGGER.error("BlockLingo WebUI could not restart after its bind settings changed");
        }
    }

    private boolean authenticated(HttpExchange exchange) {
        String expected = configStore.snapshot().accessToken;
        String supplied = bearer(exchange.getRequestHeaders().getFirst("Authorization"));
        if (supplied == null) {
            supplied = exchange.getRequestHeaders().getFirst("X-BlockLingo-Token");
        }
        if (supplied == null) {
            supplied = cookie(exchange.getRequestHeaders().getFirst("Cookie"), TOKEN_COOKIE);
        }
        if (supplied == null) {
            supplied = queryParameters(exchange.getRequestURI()).get("token");
        }
        return constantTimeEquals(expected, supplied);
    }

    private void maybeSetAuthCookie(HttpExchange exchange) {
        String token = queryParameters(exchange.getRequestURI()).get("token");
        if (isLoopback(exchange) || constantTimeEquals(configStore.snapshot().accessToken, token)) {
            token = configStore.snapshot().accessToken;
            exchange.getResponseHeaders().add(
                "Set-Cookie",
                TOKEN_COOKIE + "=" + token + "; HttpOnly; SameSite=Strict; Path=/"
            );
        }
    }

    private static boolean isLanOrLoopback(HttpExchange exchange) {
        InetAddress address = exchange.getRemoteAddress().getAddress();
        if (address == null) {
            return false;
        }
        if (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress()) {
            return true;
        }
        if (address instanceof Inet6Address) {
            byte first = address.getAddress()[0];
            // IPv6 unique-local fc00::/7.
            return (first & 0xFE) == 0xFC;
        }
        return false;
    }

    private static void requireLoopback(HttpExchange exchange) {
        InetAddress address = exchange.getRemoteAddress().getAddress();
        if (address == null || !address.isLoopbackAddress()) {
            throw new Forbidden("Settings and connection tests are only available on the mod PC via localhost");
        }
    }

    private static boolean isLoopback(HttpExchange exchange) {
        InetAddress address = exchange.getRemoteAddress().getAddress();
        return address != null && address.isLoopbackAddress();
    }

    private static void requireSameOriginJson(HttpExchange exchange) {
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType == null
            || !contentType.toLowerCase(java.util.Locale.ROOT).startsWith("application/json")) {
            throw new BadRequest("Content-Type must be application/json");
        }

        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if (origin == null || origin.isBlank()) {
            // Native clients and curl do not participate in browser CSRF.
            return;
        }
        String host = exchange.getRequestHeaders().getFirst("Host");
        if (host == null || host.isBlank() || !origin.equalsIgnoreCase("http://" + host)) {
            throw new Forbidden("Cross-origin requests are not allowed");
        }
    }

    private static String findShareHost() {
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface network = interfaces.nextElement();
                if (!network.isUp() || network.isLoopback()) {
                    continue;
                }
                Enumeration<InetAddress> addresses = network.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress address = addresses.nextElement();
                    if (!(address instanceof Inet6Address) && address.isSiteLocalAddress()) {
                        return address.getHostAddress();
                    }
                }
            }
        } catch (Exception ignored) {
            // The loopback URL remains usable on the mod PC.
        }
        return "localhost";
    }

    private JsonObject publicSettings(BlockLingoConfig config) {
        JsonObject json = new JsonObject();
        json.addProperty("endpoint", config.endpoint);
        json.addProperty("model", config.model);
        json.addProperty("apiKeyConfigured", !config.apiKey.isBlank());
        json.addProperty("userLanguage", config.userLanguage);
        json.addProperty("targetLanguage", config.targetLanguage);
        json.addProperty("bindAddress", config.bindAddress);
        json.addProperty("port", config.port);
        json.addProperty("accessTokenConfigured", !config.accessToken.isBlank());
        json.addProperty("translationMode", config.translationMode.wireValue());
        return json;
    }

    private JsonObject readJson(HttpExchange exchange) throws IOException {
        byte[] body = readLimited(exchange.getRequestBody(), MAX_REQUEST_BYTES);
        if (body.length == 0) {
            return new JsonObject();
        }
        try {
            JsonElement parsed = JsonParser.parseString(new String(body, StandardCharsets.UTF_8));
            if (!parsed.isJsonObject()) {
                throw new BadRequest("JSON body must be an object");
            }
            return parsed.getAsJsonObject();
        } catch (RuntimeException malformed) {
            if (malformed instanceof BadRequest badRequest) {
                throw badRequest;
            }
            throw new BadRequest("Request body is not valid JSON");
        }
    }

    private void sendJson(HttpExchange exchange, int status, JsonElement json) throws IOException {
        byte[] body = gson.toJson(json).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
    }

    private void sendError(HttpExchange exchange, int status, String message) {
        try {
            JsonObject error = new JsonObject();
            error.addProperty("ok", false);
            error.addProperty("error", message);
            sendJson(exchange, status, error);
        } catch (IOException ignored) {
            exchange.close();
        }
    }

    private static void applySecurityHeaders(Headers headers) {
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("X-Frame-Options", "DENY");
        headers.set("Referrer-Policy", "no-referrer");
        // The sha256 below whitelists the theme-boot inline script in index.html so the
        // color-scheme applies before the bundle loads. Content comes from
        // src/client/resources/blocklingo-web/index.html and must match byte-for-byte.
        headers.set(
            "Content-Security-Policy",
            "default-src 'self'; connect-src 'self'; img-src 'self' data:; "
                + "style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-hashes' "
                + "'sha256-1DfqNASjwa9VIIlHggxpaSz4MxdNqXT7xh4c3QV6Trg='; "
                + "base-uri 'none'; frame-ancestors 'none'"
        );
    }

    private static byte[] readLimited(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8_192];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > limit) {
                throw new BadRequest("Request body is too large");
            }
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    private static String requiredString(JsonObject object, String key, int maxLength) {
        String value = optionalString(object, key, maxLength);
        if (value == null || value.isBlank()) {
            throw new BadRequest(key + " is required");
        }
        return value;
    }

    private static String optionalString(JsonObject object, String key, int maxLength) {
        if (!object.has(key) || object.get(key).isJsonNull()) {
            return null;
        }
        JsonElement element = object.get(key);
        if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isString()) {
            throw new BadRequest(key + " must be a string");
        }
        String value = element.getAsString().trim();
        if (value.length() > maxLength) {
            throw new BadRequest(key + " is too long");
        }
        return value;
    }

    private static int integer(JsonObject object, String key) {
        try {
            return object.get(key).getAsInt();
        } catch (RuntimeException invalid) {
            throw new BadRequest(key + " must be an integer");
        }
    }

    private static boolean bool(JsonObject object, String key) {
        JsonElement element = object.get(key);
        if (element == null || !element.isJsonPrimitive()
            || !element.getAsJsonPrimitive().isBoolean()) {
            throw new BadRequest(key + " must be a boolean");
        }
        return element.getAsBoolean();
    }

    private static boolean boolOrFalse(JsonObject object, String key) {
        return object.has(key) && bool(object, key);
    }

    private static void validateEndpoint(String endpoint) {
        URI uri;
        try {
            uri = URI.create(endpoint);
        } catch (RuntimeException invalid) {
            throw new BadRequest("endpoint is not a valid URL");
        }
        String scheme = uri.getScheme();
        if (uri.getHost() == null || scheme == null || uri.getUserInfo() != null
            || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))) {
            throw new BadRequest("endpoint must use HTTP or HTTPS");
        }
    }

    private static void requireMethod(HttpExchange exchange, String allowed) {
        if (!exchange.getRequestMethod().equals(allowed)) {
            throw new MethodNotAllowed(allowed);
        }
    }

    private static String bearer(String authorization) {
        if (authorization == null || !authorization.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return null;
        }
        return authorization.substring(7).trim();
    }

    private static String cookie(String header, String name) {
        if (header == null) {
            return null;
        }
        for (String part : header.split(";")) {
            String[] pair = part.trim().split("=", 2);
            if (pair.length == 2 && pair[0].equals(name)) {
                return pair[1];
            }
        }
        return null;
    }

    private static Map<String, String> queryParameters(URI uri) {
        Map<String, String> parameters = new HashMap<>();
        String query = uri.getRawQuery();
        if (query == null || query.isBlank()) {
            return parameters;
        }
        for (String part : query.split("&")) {
            String[] pair = part.split("=", 2);
            String key = URLDecoder.decode(pair[0], StandardCharsets.UTF_8);
            String value = pair.length == 2
                ? URLDecoder.decode(pair[1], StandardCharsets.UTF_8)
                : "";
            parameters.putIfAbsent(key, value);
        }
        return parameters;
    }

    private static boolean constantTimeEquals(String expected, String supplied) {
        if (expected == null || supplied == null) {
            return false;
        }
        return MessageDigest.isEqual(
            expected.getBytes(StandardCharsets.UTF_8),
            supplied.getBytes(StandardCharsets.UTF_8)
        );
    }

    private static String contentType(String file) {
        if (file.endsWith(".css")) {
            return "text/css; charset=utf-8";
        }
        if (file.endsWith(".js")) {
            return "text/javascript; charset=utf-8";
        }
        return "text/html; charset=utf-8";
    }

    private static String safeServerError(Exception failure) {
        if (failure instanceof Forbidden forbidden) {
            return forbidden.getMessage();
        }
        if (failure instanceof IOException) {
            return "I/O operation failed";
        }
        String message = failure.getMessage();
        return message == null || message.isBlank() ? "Request failed" : message;
    }

    private static String safeUpstreamError(IOException failure) {
        String message = failure.getMessage();
        if (message != null && (message.startsWith("Chat Completions") || message.startsWith("Models endpoint"))) {
            return message.length() > 240 ? message.substring(0, 240) : message;
        }
        return "Could not reach the configured LLM endpoint";
    }

    @Override
    public synchronized void close() {
        if (server != null) {
            server.stop(1);
            server = null;
        }
        restarts.shutdownNow();
        requests.shutdownNow();
    }

    @FunctionalInterface
    private interface ThrowingHandler {
        void handle(HttpExchange exchange) throws Exception;
    }

    private static class BadRequest extends RuntimeException {
        private BadRequest(String message) {
            super(message);
        }
    }

    private static final class Forbidden extends BadRequest {
        private Forbidden(String message) {
            super(message);
        }
    }

    private static final class MethodNotAllowed extends RuntimeException {
        private final String allowed;

        private MethodNotAllowed(String allowed) {
            this.allowed = allowed;
        }
    }

    private static final class UpstreamFailure extends RuntimeException {
        private UpstreamFailure(String message) {
            super(message);
        }
    }
}
