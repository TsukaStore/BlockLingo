package dev.blocklingo.config;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.Set;

/**
 * Strictly validated translation preferences that LAN clients may update.
 *
 * <p>Provider, server, and credential fields are deliberately outside this
 * type so the LAN endpoint cannot accidentally apply privileged settings.</p>
 */
public record TranslationPreferencesUpdate(
    TranslationMode translationMode,
    String userLanguage,
    String targetLanguage
) {
    private static final Set<String> ALLOWED_FIELDS = Set.of(
        "translationMode",
        "userLanguage",
        "targetLanguage"
    );
    public static TranslationPreferencesUpdate fromJson(JsonObject request) {
        if (request.entrySet().isEmpty()) {
            throw new IllegalArgumentException(
                "At least one translation preference is required"
            );
        }
        for (String key : request.keySet()) {
            if (!ALLOWED_FIELDS.contains(key)) {
                throw new IllegalArgumentException(
                    "Unsupported translation preference field: " + key
                );
            }
        }

        TranslationMode translationMode = request.has("translationMode")
            ? TranslationMode.fromWire(requiredString(request, "translationMode", 32))
            : null;
        String userLanguage = request.has("userLanguage")
            ? languageCode(request, "userLanguage")
            : null;
        String targetLanguage = request.has("targetLanguage")
            ? languageCode(request, "targetLanguage")
            : null;
        return new TranslationPreferencesUpdate(
            translationMode,
            userLanguage,
            targetLanguage
        );
    }

    private static String languageCode(JsonObject request, String key) {
        String value = requiredString(request, key, 64);
        if (value.codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException(
                key + " must not contain control characters"
            );
        }
        return value;
    }

    private static String requiredString(
        JsonObject request,
        String key,
        int maxLength
    ) {
        JsonElement element = request.get(key);
        if (element == null
            || !element.isJsonPrimitive()
            || !element.getAsJsonPrimitive().isString()) {
            throw new IllegalArgumentException(key + " must be a string");
        }
        String value = element.getAsString().trim();
        if (value.isEmpty()) {
            throw new IllegalArgumentException(key + " is required");
        }
        if (value.length() > maxLength) {
            throw new IllegalArgumentException(key + " is too long");
        }
        return value;
    }
}
