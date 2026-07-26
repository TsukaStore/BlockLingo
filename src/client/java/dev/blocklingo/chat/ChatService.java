package dev.blocklingo.chat;

import com.google.gson.JsonObject;
import com.mojang.authlib.GameProfile;
import dev.blocklingo.config.BlockLingoConfig;
import dev.blocklingo.config.ConfigStore;
import dev.blocklingo.llm.ChatCompletionsClient;
import dev.blocklingo.web.SseHub;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.PlayerChatMessage;

import java.io.IOException;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Coordinates Minecraft chat, translation jobs, history, and WebUI events. */
public final class ChatService implements AutoCloseable {
    private static final int MINECRAFT_CHAT_LIMIT = 256;
    private static final long ECHO_TTL_MILLIS = 15_000;

    private final ConfigStore configStore;
    private final ChatRepository repository;
    private final ChatCompletionsClient completions;
    private final SseHub events;
    private final ThreadPoolExecutor translations;
    private final ThreadLocal<Boolean> bypassOutgoingEvent = ThreadLocal.withInitial(() -> false);
    private final Map<String, ConcurrentLinkedQueue<Long>> expectedEchoes = new ConcurrentHashMap<>();

    public ChatService(
        ConfigStore configStore,
        ChatRepository repository,
        ChatCompletionsClient completions,
        SseHub events
    ) {
        this.configStore = configStore;
        this.repository = repository;
        this.completions = completions;
        this.events = events;
        this.translations = new ThreadPoolExecutor(
            2,
            3,
            30,
            TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(64),
            runnable -> {
                Thread thread = new Thread(runnable, "BlockLingo translator");
                thread.setDaemon(true);
                return thread;
            }
        );
        this.translations.allowCoreThreadTimeOut(true);
    }

    public void receiveMinecraftChat(
        Component displayedMessage,
        PlayerChatMessage signedMessage,
        GameProfile sender
    ) {
        String text = signedMessage == null ? displayedMessage.getString() : signedMessage.signedContent();
        if (text == null || text.isBlank()) {
            return;
        }
        if (isOwnMessage(signedMessage, sender)) {
            consumeExpectedEcho(text);
            return;
        }
        if (signedMessage == null && sender == null && consumeExpectedEcho(text)) {
            return;
        }

        BlockLingoConfig config = configStore.snapshot();
        String senderName = sender == null || sender.name() == null ? "Minecraft" : sender.name();
        ChatRecord record = ChatRecord.pending(senderName, text, "auto", config.userLanguage, "incoming");
        repository.add(record);
        events.broadcast("chat/message.created", record);

        if (!translationReady(config)) {
            record.translation = text;
            record.status = "complete";
            repository.checkpoint();
            events.broadcast("translation.completed", record);
            return;
        }
        submit(record, config, "auto", config.userLanguage, false);
    }

    /** Used by ClientSendMessageEvents.ALLOW_CHAT. */
    public boolean shouldAllowMinecraftChat(String text) {
        if (Boolean.TRUE.equals(bypassOutgoingEvent.get())) {
            return true;
        }
        BlockLingoConfig config = configStore.snapshot();
        if (!translationReady(config)) {
            rememberExpectedEcho(text);
            return true;
        }
        queueOutgoing(text, config.targetLanguage);
        return false;
    }

    public ChatRecord queueOutgoing(String text, String requestedTargetLanguage) {
        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("Message cannot be empty");
        }
        if (text.length() > 4_000) {
            throw new IllegalArgumentException("Message is too long");
        }

        BlockLingoConfig config = configStore.snapshot();
        String target = requestedTargetLanguage == null || requestedTargetLanguage.isBlank()
            ? config.targetLanguage
            : requestedTargetLanguage.trim();
        ChatRecord record = ChatRecord.pending("You", text.strip(), config.userLanguage, target, "outgoing");
        repository.add(record);
        events.broadcast("chat/message.created", record);

        if (config.translationEnabled && !translationReady(config)) {
            fail(record, "Translation is not configured");
            return record;
        }
        if (Minecraft.getInstance().getConnection() == null) {
            fail(record, "Not connected to a Minecraft server or world");
            return record;
        }
        if (!config.translationEnabled) {
            relayWithoutTranslation(record);
            return record;
        }
        submit(record, config, config.userLanguage, target, true);
        return record;
    }

    /** Sends the original text unchanged while translation is disabled. */
    private void relayWithoutTranslation(ChatRecord record) {
        String text = record.text;
        if (text.codePointCount(0, text.length()) > MINECRAFT_CHAT_LIMIT) {
            fail(record, "Message exceeds Minecraft's 256-character chat limit");
            return;
        }
        record.translation = text;
        record.status = "complete";
        record.error = null;
        repository.checkpoint();
        events.broadcast("translation.completed", record);
        sendTranslatedChat(record, text);
    }

    public void showAccessHint() {
        BlockLingoConfig config = configStore.snapshot();
        String url = "http://localhost:" + config.port + "/";
        Minecraft minecraft = Minecraft.getInstance();
        minecraft.execute(() -> minecraft.gui.hud.getChat().addClientSystemMessage(
            Component.literal("[BlockLingo] WebUI: " + url + " (open it on this PC to copy the paired LAN address)")
        ));
    }

    public ChatRepository repository() {
        return repository;
    }

    private void submit(
        ChatRecord record,
        BlockLingoConfig config,
        String sourceLanguage,
        String targetLanguage,
        boolean sendToMinecraft
    ) {
        try {
            translations.execute(() -> translate(
                record,
                config,
                sourceLanguage,
                targetLanguage,
                sendToMinecraft
            ));
        } catch (RejectedExecutionException overloaded) {
            fail(record, "Translation queue is full; try again shortly");
        }
    }

    private void translate(
        ChatRecord record,
        BlockLingoConfig config,
        String sourceLanguage,
        String targetLanguage,
        boolean sendToMinecraft
    ) {
        record.status = "streaming";
        try {
            String translated = completions.translate(
                config,
                record.text,
                sourceLanguage,
                targetLanguage,
                delta -> {
                    record.translation = record.translation + delta;
                    JsonObject payload = new JsonObject();
                    payload.addProperty("id", record.id);
                    payload.addProperty("delta", delta);
                    payload.addProperty("translation", record.translation);
                    events.broadcast("translation.delta", payload);
                }
            ).strip();
            record.translation = translated;

            if (sendToMinecraft && translated.codePointCount(0, translated.length()) > MINECRAFT_CHAT_LIMIT) {
                fail(record, "Translated message exceeds Minecraft's 256-character chat limit");
                return;
            }

            record.status = "complete";
            record.error = null;
            repository.checkpoint();
            events.broadcast("translation.completed", record);

            if (sendToMinecraft) {
                sendTranslatedChat(record, translated);
            } else if (!sameText(record.text, translated)) {
                displayIncomingTranslation(record.sender, translated);
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            fail(record, "Translation was interrupted");
        } catch (IOException | IllegalArgumentException failure) {
            fail(record, safeFailure(failure));
        } catch (RuntimeException failure) {
            fail(record, "Translation failed unexpectedly");
        }
    }

    private void sendTranslatedChat(ChatRecord record, String translated) {
        rememberExpectedEcho(translated);
        Minecraft minecraft = Minecraft.getInstance();
        minecraft.execute(() -> {
            if (minecraft.getConnection() == null) {
                forgetExpectedEcho(translated);
                fail(record, "Not connected to a Minecraft server or world");
                return;
            }
            try {
                bypassOutgoingEvent.set(true);
                minecraft.getConnection().sendChat(translated);
            } catch (RuntimeException failure) {
                forgetExpectedEcho(translated);
                fail(record, "Minecraft rejected the translated message");
            } finally {
                bypassOutgoingEvent.remove();
            }
        });
    }

    private static void displayIncomingTranslation(String sender, String translation) {
        Minecraft minecraft = Minecraft.getInstance();
        minecraft.execute(() -> minecraft.gui.hud.getChat().addClientSystemMessage(
            Component.literal("[BlockLingo] " + sender + ": " + translation)
        ));
    }

    private void fail(ChatRecord record, String message) {
        if ("error".equals(record.status) && Objects.equals(record.error, message)) {
            return;
        }
        record.status = "error";
        record.error = message;
        repository.checkpoint();
        events.broadcast("translation.error", record);
        if ("outgoing".equals(record.direction)) {
            Minecraft minecraft = Minecraft.getInstance();
            minecraft.execute(() -> minecraft.gui.hud.getChat().addClientSystemMessage(
                Component.literal("[BlockLingo] " + message)
            ));
        }
    }

    private static boolean translationReady(BlockLingoConfig config) {
        return config.translationEnabled
            && config.endpoint != null && !config.endpoint.isBlank()
            && config.model != null && !config.model.isBlank();
    }

    private static String safeFailure(Exception failure) {
        String message = failure.getMessage();
        if (message == null || message.isBlank()) {
            return "Translation failed";
        }
        return message.length() > 240 ? message.substring(0, 240) : message;
    }

    private static boolean sameText(String left, String right) {
        return normalize(left).equals(normalize(right));
    }

    private boolean isOwnMessage(PlayerChatMessage signedMessage, GameProfile sender) {
        Minecraft minecraft = Minecraft.getInstance();
        if (minecraft.player == null) {
            return false;
        }
        if (signedMessage != null && minecraft.player.getUUID().equals(signedMessage.sender())) {
            return true;
        }
        return sender != null && minecraft.player.getUUID().equals(sender.id());
    }

    private void rememberExpectedEcho(String text) {
        if (expectedEchoes.size() > 512) {
            long now = System.currentTimeMillis();
            expectedEchoes.entrySet().removeIf(entry -> {
                entry.getValue().removeIf(expiration -> expiration < now);
                return entry.getValue().isEmpty();
            });
        }
        expectedEchoes.computeIfAbsent(normalize(text), ignored -> new ConcurrentLinkedQueue<>())
            .add(System.currentTimeMillis() + ECHO_TTL_MILLIS);
    }

    private boolean consumeExpectedEcho(String text) {
        String key = normalize(text);
        ConcurrentLinkedQueue<Long> expirations = expectedEchoes.get(key);
        if (expirations == null) {
            return false;
        }
        long now = System.currentTimeMillis();
        Long expiration;
        while ((expiration = expirations.poll()) != null) {
            if (expiration >= now) {
                if (expirations.isEmpty()) {
                    expectedEchoes.remove(key, expirations);
                }
                return true;
            }
        }
        expectedEchoes.remove(key, expirations);
        return false;
    }

    private void forgetExpectedEcho(String text) {
        String key = normalize(text);
        ConcurrentLinkedQueue<Long> expirations = expectedEchoes.get(key);
        if (expirations != null) {
            expirations.poll();
            if (expirations.isEmpty()) {
                expectedEchoes.remove(key, expirations);
            }
        }
    }

    private static String normalize(String text) {
        return text == null ? "" : text.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    @Override
    public void close() {
        translations.shutdownNow();
        repository.close();
    }
}
