package dev.blocklingo.chat;

import java.time.Instant;
import java.util.UUID;

/** Wire and persistence model shared with the WebUI. */
public final class ChatRecord {
    public final String id;
    public final String sender;
    public final String text;
    public volatile String translation;
    public final String sourceLanguage;
    public final String targetLanguage;
    public final String direction;
    public final String timestamp;
    public volatile String status;
    public volatile String error;

    private ChatRecord(
        String id,
        String sender,
        String text,
        String translation,
        String sourceLanguage,
        String targetLanguage,
        String direction,
        String timestamp,
        String status,
        String error
    ) {
        this.id = id;
        this.sender = sender;
        this.text = text;
        this.translation = translation;
        this.sourceLanguage = sourceLanguage;
        this.targetLanguage = targetLanguage;
        this.direction = direction;
        this.timestamp = timestamp;
        this.status = status;
        this.error = error;
    }

    public static ChatRecord pending(
        String sender,
        String text,
        String sourceLanguage,
        String targetLanguage,
        String direction
    ) {
        return new ChatRecord(
            UUID.randomUUID().toString(),
            sender,
            text,
            "",
            sourceLanguage,
            targetLanguage,
            direction,
            Instant.now().toString(),
            "pending",
            null
        );
    }

    public static ChatRecord system(String text, boolean error) {
        return new ChatRecord(
            UUID.randomUUID().toString(),
            "BlockLingo",
            text,
            "",
            "",
            "",
            "system",
            Instant.now().toString(),
            error ? "error" : "complete",
            error ? text : null
        );
    }
}
