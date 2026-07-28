package dev.blocklingo.llm;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class TermGlossaryTest {
    private static final Map<String, String> EN = Map.of(
        "entity.minecraft.creeper", "Creeper",
        "item.minecraft.ender_pearl", "Ender Pearl",
        "item.minecraft.elytra", "Elytra",
        "block.minecraft.obsidian", "Obsidian",
        "item.minecraft.bow", "Bow",
        "block.minecraft.air", "Air",
        "gui.done", "Done"
    );

    private static final Map<String, String> ZH = Map.of(
        "entity.minecraft.creeper", "苦力怕",
        "item.minecraft.ender_pearl", "末影珍珠",
        "item.minecraft.elytra", "鞘翅",
        "block.minecraft.obsidian", "黑曜石",
        "item.minecraft.bow", "弓",
        "block.minecraft.air", "空气",
        "gui.done", "完成"
    );

    @Test
    void findsEnglishAndChineseOfficialNames() {
        TermGlossary glossary = TermGlossary.fromLanguageMaps(EN, ZH);

        List<TermGlossary.TermPair> englishHits = glossary.findHits(
            "bring ender pearl and fight the creeper"
        );
        assertEquals(2, englishHits.size());
        assertTrue(englishHits.stream().anyMatch(pair ->
            pair.sourceName().equals("Ender Pearl") && pair.targetName().equals("末影珍珠")
        ));
        assertTrue(englishHits.stream().anyMatch(pair ->
            pair.sourceName().equals("Creeper") && pair.targetName().equals("苦力怕")
        ));

        List<TermGlossary.TermPair> chineseHits = glossary.findHits("我有末影珍珠和鞘翅");
        assertEquals(2, chineseHits.size());
        assertTrue(chineseHits.stream().anyMatch(pair -> pair.targetName().equals("末影珍珠")));
        assertTrue(chineseHits.stream().anyMatch(pair -> pair.targetName().equals("鞘翅")));
    }

    @Test
    void prefersLongestMatchAndUsesWordBoundaries() {
        TermGlossary glossary = TermGlossary.fromLanguageMaps(EN, ZH);

        List<TermGlossary.TermPair> hits = glossary.findHits("Ender Pearlstone is fake");
        assertTrue(hits.isEmpty(), "suffix must not match Ender Pearl");

        List<TermGlossary.TermPair> multi = glossary.findHits("need Ender Pearl now");
        assertEquals(1, multi.size());
        assertEquals("Ender Pearl", multi.getFirst().sourceName());
    }

    @Test
    void skipsUiKeysAndDeniedShortLatinNames() {
        TermGlossary glossary = TermGlossary.fromLanguageMaps(EN, ZH);
        assertTrue(glossary.findHits("click Done when ready").isEmpty());
        assertTrue(glossary.findHits("fresh air outside").isEmpty());
    }

    @Test
    void formatsPromptHintWithOfficialPairs() {
        TermGlossary glossary = TermGlossary.fromLanguageMaps(EN, ZH);
        String hint = TermGlossary.formatForPrompt(glossary.findHits("Elytra ready"));
        assertTrue(hint.contains("Elytra = 鞘翅"));
        assertTrue(hint.contains("Official Minecraft localization"));
        assertFalse(hint.contains("gui.done"));
    }

    @Test
    void dropsAmbiguousSharedEnglishLabels() {
        Map<String, String> en = Map.of(
            "entity.minecraft.wither", "Wither",
            "effect.minecraft.wither", "Wither"
        );
        Map<String, String> zh = Map.of(
            "entity.minecraft.wither", "凋灵",
            "effect.minecraft.wither", "凋零"
        );
        TermGlossary glossary = TermGlossary.fromLanguageMaps(en, zh);
        assertTrue(glossary.findHits("Wither boss").isEmpty());
    }
}
