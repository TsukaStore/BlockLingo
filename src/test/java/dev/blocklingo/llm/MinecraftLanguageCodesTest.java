package dev.blocklingo.llm;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class MinecraftLanguageCodesTest {
    @Test
    void mapsCommonTagsToMinecraftLangCodes() {
        assertEquals("zh_cn", MinecraftLanguageCodes.toMinecraftCode("zh-CN"));
        assertEquals("zh_cn", MinecraftLanguageCodes.toMinecraftCode("zh"));
        assertEquals("zh_tw", MinecraftLanguageCodes.toMinecraftCode("zh-TW"));
        assertEquals("en_us", MinecraftLanguageCodes.toMinecraftCode("en"));
        assertEquals("ja_jp", MinecraftLanguageCodes.toMinecraftCode("ja"));
        assertEquals("ko_kr", MinecraftLanguageCodes.toMinecraftCode("ko-KR"));
    }

    @Test
    void treatsAutoAsUnset() {
        assertTrue(MinecraftLanguageCodes.isAuto("auto"));
        assertTrue(MinecraftLanguageCodes.isAuto(""));
        assertNull(MinecraftLanguageCodes.toMinecraftCode("auto"));
    }

    @Test
    void autoIntoChinesePairsWithEnglish() {
        MinecraftLanguageCodes.LanguagePair pair = MinecraftLanguageCodes.resolvePair(
            "auto",
            "zh-CN",
            "en"
        );
        assertEquals(new MinecraftLanguageCodes.LanguagePair("en_us", "zh_cn"), pair);
    }

    @Test
    void autoIntoEnglishUsesCompanionLanguage() {
        MinecraftLanguageCodes.LanguagePair pair = MinecraftLanguageCodes.resolvePair(
            "auto",
            "en",
            "zh-CN"
        );
        assertEquals(new MinecraftLanguageCodes.LanguagePair("zh_cn", "en_us"), pair);
    }

    @Test
    void explicitChineseToEnglishPair() {
        MinecraftLanguageCodes.LanguagePair pair = MinecraftLanguageCodes.resolvePair(
            "zh-CN",
            "en",
            "ja"
        );
        assertEquals(new MinecraftLanguageCodes.LanguagePair("zh_cn", "en_us"), pair);
    }

    @Test
    void sameLanguagePairIsSkipped() {
        assertNull(MinecraftLanguageCodes.resolvePair("en", "en", "en"));
        assertNull(MinecraftLanguageCodes.resolvePair("auto", "en", "en"));
    }
}
