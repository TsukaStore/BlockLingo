package dev.blocklingo.llm;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Prompt assembly lives on the client source set; these assertions document the
 * pure glossary formatting contract used by that prompt.
 */
final class TranslationPromptTest {
    @Test
    void emptyHitsProduceNoPromptSection() {
        assertTrue(TermGlossary.formatForPrompt(java.util.List.of()).isEmpty());
    }

    @Test
    void glossarySectionListsPairsWithoutTrailingNoise() {
        String hint = TermGlossary.formatForPrompt(java.util.List.of(
            new TermGlossary.TermPair("Creeper", "苦力怕"),
            new TermGlossary.TermPair("Obsidian", "黑曜石")
        ));
        assertTrue(hint.startsWith("Official Minecraft localization"));
        assertTrue(hint.contains("- Creeper = 苦力怕"));
        assertTrue(hint.contains("- Obsidian = 黑曜石"));
        assertFalse(hint.endsWith("\n"));
    }
}
