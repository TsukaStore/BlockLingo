package dev.blocklingo.config;

import java.security.SecureRandom;
import java.util.Base64;

/**
 * The complete, local-only BlockLingo configuration.
 *
 * <p>The API key and access token are deliberately kept in this type and are
 * never serialized into an HTTP response. See {@link #newAccessToken()} for
 * token generation.</p>
 */
public final class BlockLingoConfig {
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public String bindAddress = "0.0.0.0";
    public int port = 8765;
    public String endpoint = "https://api.openai.com/v1/chat/completions";
    public String model = "";
    public String apiKey = "";
    public String userLanguage = "zh-CN";
    public String targetLanguage = "en";
    public String accessToken = newAccessToken();
    public TranslationMode translationMode = TranslationMode.BIDIRECTIONAL;
    public int maxHistory = 300;

    public BlockLingoConfig() {
    }

    public BlockLingoConfig(BlockLingoConfig other) {
        this.bindAddress = other.bindAddress;
        this.port = other.port;
        this.endpoint = other.endpoint;
        this.model = other.model;
        this.apiKey = other.apiKey;
        this.userLanguage = other.userLanguage;
        this.targetLanguage = other.targetLanguage;
        this.accessToken = other.accessToken;
        this.translationMode = other.translationMode;
        this.maxHistory = other.maxHistory;
    }

    public static String newAccessToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public void normalize() {
        bindAddress = textOrDefault(bindAddress, "0.0.0.0");
        endpoint = endpoint == null ? "" : endpoint.trim();
        model = model == null ? "" : model.trim();
        apiKey = apiKey == null ? "" : apiKey.trim();
        userLanguage = textOrDefault(userLanguage, "zh-CN");
        targetLanguage = textOrDefault(targetLanguage, "en");
        accessToken = accessToken == null ? "" : accessToken.trim();
        translationMode = translationMode == null
            ? TranslationMode.BIDIRECTIONAL
            : translationMode;
        if (!accessToken.matches("[A-Za-z0-9._~-]{16,512}")) {
            accessToken = newAccessToken();
        }
        port = Math.max(1024, Math.min(65535, port));
        maxHistory = Math.max(25, Math.min(2_000, maxHistory));
    }

    private static String textOrDefault(String value, String fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        return value.trim();
    }
}
