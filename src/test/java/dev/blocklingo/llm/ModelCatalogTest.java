package dev.blocklingo.llm;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.URI;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class ModelCatalogTest {
    @Test
    void derivesModelsUrlFromChatCompletionsUrl() {
        assertEquals(
            URI.create("https://api.example.com/v1/models"),
            ModelCatalog.deriveModelsEndpoint("https://api.example.com/v1/chat/completions")
        );
    }

    @Test
    void preservesGatewayPrefixAndQueryWhileRemovingTrailingSlashAndFragment() {
        assertEquals(
            URI.create("http://localhost:11434/openai/v1/models?tenant=alpha%20one"),
            ModelCatalog.deriveModelsEndpoint(
                "http://localhost:11434/openai/v1/chat/completions/?tenant=alpha%20one#ignored"
            )
        );
    }

    @Test
    void rejectsLegacyCompletionsAndV1BaseUrlsBecauseRequestsUseTheFullConfiguredUrl() {
        assertThrows(
            IllegalArgumentException.class,
            () -> ModelCatalog.deriveModelsEndpoint("https://api.example.com/v1/completions")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> ModelCatalog.deriveModelsEndpoint("https://api.example.com/v1/")
        );
    }

    @Test
    void rejectsAmbiguousOrCredentialBearingUrls() {
        assertThrows(
            IllegalArgumentException.class,
            () -> ModelCatalog.deriveModelsEndpoint("https://api.example.com/custom/chat")
        );
        assertThrows(
            IllegalArgumentException.class,
            () -> ModelCatalog.deriveModelsEndpoint("https://user:secret@api.example.com/v1/chat/completions")
        );
    }

    @Test
    void parsesDeduplicatesAndSortsModelIds() throws IOException {
        String response = """
            {
              "object": "list",
              "data": [
                {"id": "z-model"},
                {"id": " a-model "},
                {"id": "z-model"},
                {"id": ""},
                {"id": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"},
                {"name": "ignored"},
                null
              ]
            }
            """;

        assertEquals(List.of("a-model", "z-model"), ModelCatalog.parseModelIds(response));
    }

    @Test
    void rejectsMalformedModelLists() {
        assertThrows(IOException.class, () -> ModelCatalog.parseModelIds("not json"));
        assertThrows(IOException.class, () -> ModelCatalog.parseModelIds("{\"models\": []}"));
        assertThrows(IOException.class, () -> ModelCatalog.parseModelIds("[]"));
    }

    @Test
    void enforcesModelIdLengthAndModelCountLimits() throws IOException {
        JsonObject root = new JsonObject();
        JsonArray data = new JsonArray();

        JsonObject acceptedBoundary = new JsonObject();
        acceptedBoundary.addProperty("id", "x".repeat(255));
        data.add(acceptedBoundary);

        JsonObject rejectedBoundary = new JsonObject();
        rejectedBoundary.addProperty("id", "y".repeat(256));
        data.add(rejectedBoundary);

        for (int index = 0; index < 2_100; index++) {
            JsonObject model = new JsonObject();
            model.addProperty("id", "model-%04d".formatted(index));
            data.add(model);
        }
        root.add("data", data);

        List<String> result = ModelCatalog.parseModelIds(root.toString());
        assertEquals(2_000, result.size());
        assertTrue(result.contains("x".repeat(255)));
        assertFalse(result.contains("y".repeat(256)));
    }

    @Test
    void blankDraftKeyKeepsSavedKeyAndExplicitKeyIsEphemeralSelection() {
        assertEquals("saved-key", ModelCatalog.effectiveApiKey("saved-key", null, false, false));
        assertEquals("saved-key", ModelCatalog.effectiveApiKey("saved-key", "", false, false));
        assertEquals("saved-key", ModelCatalog.effectiveApiKey("saved-key", "   ", false, false));
        assertEquals("draft-key", ModelCatalog.effectiveApiKey("saved-key", " draft-key ", false, false));
        assertEquals("", ModelCatalog.effectiveApiKey("saved-key", null, true, false));
        assertEquals("", ModelCatalog.effectiveApiKey("saved-key", "draft-key", true, false));
    }

    @Test
    void endpointChangeNeverReusesSavedKeyWithoutANewNonBlankKey() {
        assertEquals("", ModelCatalog.effectiveApiKey("old-provider-key", null, false, true));
        assertEquals("", ModelCatalog.effectiveApiKey("old-provider-key", "", false, true));
        assertEquals("", ModelCatalog.effectiveApiKey("old-provider-key", "   ", false, true));
        assertEquals(
            "new-provider-key",
            ModelCatalog.effectiveApiKey("old-provider-key", "new-provider-key", false, true)
        );
    }
}
