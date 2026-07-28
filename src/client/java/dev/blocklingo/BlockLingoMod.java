package dev.blocklingo;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import dev.blocklingo.chat.ChatRepository;
import dev.blocklingo.chat.ChatService;
import dev.blocklingo.config.BlockLingoConfig;
import dev.blocklingo.config.ConfigStore;
import dev.blocklingo.llm.ChatCompletionsClient;
import dev.blocklingo.web.BlockLingoHttpServer;
import dev.blocklingo.web.SseHub;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientReceiveMessageEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientSendMessageEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.resource.v1.ResourceLoader;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.resources.ResourceManagerReloadListener;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;

/** Fabric client entry point for BlockLingo. */
public final class BlockLingoMod implements ClientModInitializer {
    public static final String MOD_ID = "blocklingo";
    private static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    private ChatService chatService;
    private BlockLingoHttpServer httpServer;

    @Override
    public void onInitializeClient() {
        Gson gson = new GsonBuilder().disableHtmlEscaping().create();
        ConfigStore configStore = new ConfigStore();
        BlockLingoConfig config = configStore.snapshot();
        SseHub events = new SseHub(gson);
        ChatCompletionsClient completions = new ChatCompletionsClient(gson);
        ChatRepository repository = new ChatRepository(config.maxHistory);

        chatService = new ChatService(configStore, repository, completions, events);
        httpServer = new BlockLingoHttpServer(configStore, chatService, completions, events);

        ClientReceiveMessageEvents.CHAT.register((message, signedMessage, sender, params, receivedAt) ->
            chatService.receiveMinecraftChat(message, signedMessage, sender)
        );
        ClientReceiveMessageEvents.GAME.register((message, overlay) -> {
            if (!overlay) {
                chatService.receiveMinecraftChat(message, null, null);
            }
        });
        ClientSendMessageEvents.ALLOW_CHAT.register(chatService::shouldAllowMinecraftChat);
        ClientPlayConnectionEvents.JOIN.register((handler, packetSender, client) -> chatService.showAccessHint());
        ClientLifecycleEvents.CLIENT_STOPPING.register(client -> close());
        ResourceLoader.get(PackType.CLIENT_RESOURCES).registerReloadListener(
            Identifier.fromNamespaceAndPath(MOD_ID, "game_language_glossary"),
            (ResourceManagerReloadListener) resourceManager -> {
                if (chatService != null) {
                    chatService.invalidateGlossary();
                }
            }
        );

        try {
            httpServer.start();
        } catch (IOException failure) {
            LOGGER.error(
                "BlockLingo WebUI could not bind to {}:{} (configuration: {})",
                config.bindAddress,
                config.port,
                configStore.path()
            );
        }
    }

    private synchronized void close() {
        if (httpServer != null) {
            httpServer.close();
            httpServer = null;
        }
        if (chatService != null) {
            chatService.close();
            chatService = null;
        }
    }
}
