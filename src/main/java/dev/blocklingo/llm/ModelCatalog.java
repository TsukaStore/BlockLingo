package dev.blocklingo.llm;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.IOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.SortedSet;
import java.util.TreeSet;

/** Pure helpers for OpenAI-compatible model discovery. */
public final class ModelCatalog {
    private static final String CHAT_COMPLETIONS_SUFFIX = "/chat/completions";
    private static final int MAX_MODEL_ID_LENGTH = 255;
    private static final int MAX_MODELS = 2_000;

    private ModelCatalog() {
    }

    /**
     * Derives the model-list URL from a full Chat Completions URL.
     * Query parameters are preserved for compatible gateways; fragments are
     * intentionally dropped because they are never part of an HTTP request.
     */
    public static URI deriveModelsEndpoint(String chatCompletionsEndpoint) {
        URI source = checkedHttpUri(chatCompletionsEndpoint);
        String rawPath = source.getRawPath();
        if (rawPath == null || rawPath.isBlank()) {
            throw new IllegalArgumentException(
                "Chat Completions endpoint path must end with /chat/completions"
            );
        }

        String path = rawPath;
        while (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        String lowerPath = path.toLowerCase(java.util.Locale.ROOT);
        String modelsPath;
        if (lowerPath.endsWith(CHAT_COMPLETIONS_SUFFIX)) {
            modelsPath = path.substring(0, path.length() - CHAT_COMPLETIONS_SUFFIX.length()) + "/models";
        } else {
            throw new IllegalArgumentException(
                "Chat Completions endpoint path must end with /chat/completions"
            );
        }

        StringBuilder result = new StringBuilder()
            .append(source.getScheme())
            .append("://")
            .append(source.getRawAuthority())
            .append(modelsPath);
        if (source.getRawQuery() != null) {
            result.append('?').append(source.getRawQuery());
        }
        return URI.create(result.toString());
    }

    /** Parses, trims, de-duplicates, and sorts {@code data[].id}. */
    public static List<String> parseModelIds(String responseBody) throws IOException {
        JsonElement parsed;
        try {
            parsed = JsonParser.parseString(responseBody);
        } catch (RuntimeException malformed) {
            throw new IOException("Models endpoint returned malformed JSON", malformed);
        }
        if (!parsed.isJsonObject()) {
            throw new IOException("Models endpoint response must be a JSON object");
        }

        JsonObject root = parsed.getAsJsonObject();
        JsonElement dataElement = root.get("data");
        if (dataElement == null || !dataElement.isJsonArray()) {
            throw new IOException("Models endpoint response is missing the data array");
        }

        SortedSet<String> ids = new TreeSet<>();
        JsonArray data = dataElement.getAsJsonArray();
        for (JsonElement entry : data) {
            if (!entry.isJsonObject()) {
                continue;
            }
            JsonElement idElement = entry.getAsJsonObject().get("id");
            if (idElement == null || !idElement.isJsonPrimitive()
                || !idElement.getAsJsonPrimitive().isString()) {
                continue;
            }
            String id = idElement.getAsString().trim();
            if (!id.isEmpty() && id.length() <= MAX_MODEL_ID_LENGTH) {
                ids.add(id);
                if (ids.size() >= MAX_MODELS) {
                    break;
                }
            }
        }
        return List.copyOf(new ArrayList<>(ids));
    }

    /**
     * An omitted/blank draft key keeps the saved key only while the endpoint
     * is unchanged. Changing providers without a new key, or explicitly
     * clearing the key, deliberately selects unauthenticated access.
     */
    public static String effectiveApiKey(
        String savedApiKey,
        String draftApiKey,
        boolean clearApiKey,
        boolean endpointChanged
    ) {
        if (clearApiKey) {
            return "";
        }
        if (draftApiKey == null || draftApiKey.isBlank()) {
            if (endpointChanged) {
                return "";
            }
            return savedApiKey == null ? "" : savedApiKey;
        }
        return draftApiKey.trim();
    }

    private static URI checkedHttpUri(String endpoint) {
        URI uri;
        try {
            uri = URI.create(endpoint == null ? "" : endpoint.trim());
        } catch (IllegalArgumentException invalid) {
            throw new IllegalArgumentException("Chat Completions endpoint is not a valid URL", invalid);
        }
        String scheme = uri.getScheme();
        if (uri.getHost() == null || scheme == null || uri.getUserInfo() != null
            || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))) {
            throw new IllegalArgumentException(
                "Chat Completions endpoint must use HTTP or HTTPS and must not contain credentials"
            );
        }
        return uri;
    }
}
