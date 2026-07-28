package dev.blocklingo.config;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

final class TranslationPreferencesUpdateTest {
    @Test
    void parsesOnlyTheThreeLanEditablePreferences() {
        TranslationPreferencesUpdate update = parse("""
            {
              "translationMode": "incoming",
              "userLanguage": "zh-CN",
              "targetLanguage": "en"
            }
            """);

        assertEquals(TranslationMode.INCOMING, update.translationMode());
        assertEquals("zh-CN", update.userLanguage());
        assertEquals("en", update.targetLanguage());
    }

    @Test
    void supportsAtomicPartialPreferenceUpdates() {
        TranslationPreferencesUpdate update = parse("""
            {
              "translationMode": "off"
            }
            """);

        assertEquals(TranslationMode.OFF, update.translationMode());
        assertNull(update.userLanguage());
        assertNull(update.targetLanguage());
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "endpoint",
        "model",
        "apiKey",
        "clearApiKey",
        "bindAddress",
        "port",
        "accessToken",
        "clearAccessToken",
        "maxHistory",
        "translationEnabled",
        "unknown"
    })
    void rejectsPrivilegedOrUnknownFieldsBeforeApplyingAnything(String field) {
        JsonObject request = JsonParser.parseString("""
            {
              "translationMode": "incoming"
            }
            """).getAsJsonObject();
        request.addProperty(field, "not-allowed");

        assertThrows(
            IllegalArgumentException.class,
            () -> TranslationPreferencesUpdate.fromJson(request)
        );
    }

    @Test
    void rejectsEmptyInvalidAndMalformedPreferences() {
        assertThrows(IllegalArgumentException.class, () -> parse("{}"));
        assertThrows(
            IllegalArgumentException.class,
            () -> parse("{\"translationMode\":\"unexpected\"}")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> parse("{\"userLanguage\":true}")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> parse("{\"userLanguage\":\"  \"}")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> parse("{\"targetLanguage\":\"en\\nignore\"}")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> parse("{\"targetLanguage\":\""
                + "a".repeat(65)
                + "\"}")
        );
    }

    private static TranslationPreferencesUpdate parse(String json) {
        return TranslationPreferencesUpdate.fromJson(
            JsonParser.parseString(json).getAsJsonObject()
        );
    }
}
