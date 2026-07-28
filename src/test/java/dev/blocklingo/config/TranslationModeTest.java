package dev.blocklingo.config;

import com.google.gson.Gson;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class TranslationModeTest {
    private static final Gson GSON = new Gson();

    @Test
    void definesDirectionBehaviorForEveryMode() {
        assertFalse(TranslationMode.OFF.translatesIncoming());
        assertFalse(TranslationMode.OFF.translatesOutgoing());
        assertTrue(TranslationMode.INCOMING.translatesIncoming());
        assertFalse(TranslationMode.INCOMING.translatesOutgoing());
        assertTrue(TranslationMode.BIDIRECTIONAL.translatesIncoming());
        assertTrue(TranslationMode.BIDIRECTIONAL.translatesOutgoing());
    }

    @Test
    void migratesLegacyBooleanValues() {
        assertEquals(
            TranslationMode.OFF,
            TranslationMode.fromPersisted(null, false)
        );
        assertEquals(
            TranslationMode.BIDIRECTIONAL,
            TranslationMode.fromPersisted(null, true)
        );
        assertEquals(
            TranslationMode.BIDIRECTIONAL,
            TranslationMode.fromPersisted(null, null)
        );
    }

    @Test
    void explicitModeTakesPrecedenceOverLegacyValue() {
        assertEquals(
            TranslationMode.INCOMING,
            TranslationMode.fromPersisted("incoming", false)
        );
    }

    @Test
    void invalidPersistedModeFailsClosedWithoutUsingLegacyValue() {
        assertEquals(
            TranslationMode.OFF,
            TranslationMode.fromPersisted("unexpected", true)
        );
    }

    @Test
    void rejectsUnknownWireMode() {
        assertThrows(
            IllegalArgumentException.class,
            () -> TranslationMode.fromWire("unexpected")
        );
    }

    @Test
    void roundTripsEveryWireValueAndSerializedName() {
        for (TranslationMode mode : TranslationMode.values()) {
            assertEquals(mode, TranslationMode.fromWire(mode.wireValue()));
            assertEquals(
                '"' + mode.wireValue() + '"',
                GSON.toJson(mode)
            );
        }
    }
}
