package dev.blocklingo.llm;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.Minecraft;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.resources.Resource;
import net.minecraft.server.packs.resources.ResourceManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Loads official Minecraft {@code lang/*.json} maps from the client resource
 * manager and builds {@link TermGlossary} instances for chat translation.
 */
public final class GameLanguageGlossary {
    private static final Logger LOGGER = LoggerFactory.getLogger("blocklingo");

    private final ConcurrentHashMap<String, Map<String, String>> languageCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, TermGlossary> glossaryCache = new ConcurrentHashMap<>();

    public void invalidate() {
        languageCache.clear();
        glossaryCache.clear();
    }

    /**
     * Returns a prompt section listing official bilingual terms found in
     * {@code text}, or an empty string when none apply.
     */
    public String promptHint(
        String text,
        String sourceLanguage,
        String targetLanguage,
        String companionLanguage
    ) {
        List<TermGlossary.TermPair> hits = findHits(
            text,
            sourceLanguage,
            targetLanguage,
            companionLanguage
        );
        return TermGlossary.formatForPrompt(hits);
    }

    public List<TermGlossary.TermPair> findHits(
        String text,
        String sourceLanguage,
        String targetLanguage,
        String companionLanguage
    ) {
        MinecraftLanguageCodes.LanguagePair pair = MinecraftLanguageCodes.resolvePair(
            sourceLanguage,
            targetLanguage,
            companionLanguage
        );
        if (pair == null || text == null || text.isBlank()) {
            return List.of();
        }
        TermGlossary glossary = glossaryFor(pair.sourceCode(), pair.targetCode());
        return glossary.findHits(text);
    }

    private TermGlossary glossaryFor(String sourceCode, String targetCode) {
        String cacheKey = sourceCode + "->" + targetCode;
        TermGlossary cached = glossaryCache.get(cacheKey);
        if (cached != null) {
            return cached;
        }
        Map<String, String> sourceMap = languageMap(sourceCode);
        Map<String, String> targetMap = languageMap(targetCode);
        TermGlossary built = TermGlossary.fromLanguageMaps(sourceMap, targetMap);
        TermGlossary raced = glossaryCache.putIfAbsent(cacheKey, built);
        return raced != null ? raced : built;
    }

    private Map<String, String> languageMap(String code) {
        Map<String, String> cached = languageCache.get(code);
        if (cached != null) {
            return cached;
        }
        Map<String, String> loaded = loadLanguage(code);
        Map<String, String> raced = languageCache.putIfAbsent(code, loaded);
        return raced != null ? raced : loaded;
    }

    private static Map<String, String> loadLanguage(String code) {
        Minecraft minecraft = Minecraft.getInstance();
        if (minecraft == null) {
            return Map.of();
        }
        ResourceManager resources = minecraft.getResourceManager();
        if (resources == null) {
            return Map.of();
        }

        Map<String, String> merged = new HashMap<>();
        Map<Identifier, Resource> listed = resources.listResources(
            "lang",
            id -> id.getPath().equals("lang/" + code + ".json")
        );
        for (Resource resource : listed.values()) {
            mergeJson(merged, resource, code);
        }

        // Ensure the vanilla file is present even if listResources missed it.
        if (merged.isEmpty()) {
            Identifier vanilla = Identifier.fromNamespaceAndPath("minecraft", "lang/" + code + ".json");
            resources.getResource(vanilla).ifPresent(resource -> mergeJson(merged, resource, code));
        }

        if (merged.isEmpty()) {
            LOGGER.debug("BlockLingo glossary: no lang file for {}", code);
            return Map.of();
        }
        return Map.copyOf(merged);
    }

    private static void mergeJson(Map<String, String> target, Resource resource, String code) {
        try (InputStreamReader reader = new InputStreamReader(resource.open(), StandardCharsets.UTF_8)) {
            JsonElement root = JsonParser.parseReader(reader);
            if (root == null || !root.isJsonObject()) {
                return;
            }
            JsonObject object = root.getAsJsonObject();
            for (Map.Entry<String, JsonElement> entry : object.entrySet()) {
                JsonElement value = entry.getValue();
                if (value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isString()) {
                    target.put(entry.getKey(), value.getAsString());
                }
            }
        } catch (IOException | RuntimeException failure) {
            LOGGER.debug("BlockLingo glossary: failed reading lang/{}: {}", code, failure.toString());
        }
    }
}
