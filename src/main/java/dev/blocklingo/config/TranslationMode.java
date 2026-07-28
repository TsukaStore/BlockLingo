package dev.blocklingo.config;

import com.google.gson.annotations.SerializedName;

/** Selects which Minecraft chat directions use model translation. */
public enum TranslationMode {
    @SerializedName("off")
    OFF("off", false, false),

    @SerializedName("incoming")
    INCOMING("incoming", true, false),

    @SerializedName("bidirectional")
    BIDIRECTIONAL("bidirectional", true, true);

    private final String wireValue;
    private final boolean translatesIncoming;
    private final boolean translatesOutgoing;

    TranslationMode(String wireValue, boolean translatesIncoming, boolean translatesOutgoing) {
        this.wireValue = wireValue;
        this.translatesIncoming = translatesIncoming;
        this.translatesOutgoing = translatesOutgoing;
    }

    public String wireValue() {
        return wireValue;
    }

    public boolean translatesIncoming() {
        return translatesIncoming;
    }

    public boolean translatesOutgoing() {
        return translatesOutgoing;
    }

    public static TranslationMode fromWire(String value) {
        if (value != null) {
            for (TranslationMode mode : values()) {
                if (mode.wireValue.equals(value.trim())) {
                    return mode;
                }
            }
        }
        throw new IllegalArgumentException(
            "translationMode must be off, incoming, or bidirectional"
        );
    }

    public static TranslationMode fromPersisted(String value, Boolean legacyEnabled) {
        if (value != null) {
            try {
                return fromWire(value);
            } catch (IllegalArgumentException ignored) {
                return OFF;
            }
        }
        if (legacyEnabled != null) {
            return legacyEnabled ? BIDIRECTIONAL : OFF;
        }
        return BIDIRECTIONAL;
    }
}
