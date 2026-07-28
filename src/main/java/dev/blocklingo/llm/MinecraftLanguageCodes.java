package dev.blocklingo.llm;

import java.util.Locale;
import java.util.Map;

/**
 * Maps BlockLingo / BCP-47 style language tags onto Minecraft {@code lang/*.json}
 * codes such as {@code en_us} and {@code zh_cn}.
 */
public final class MinecraftLanguageCodes {
    private static final Map<String, String> ALIASES = Map.ofEntries(
        Map.entry("en", "en_us"),
        Map.entry("en_us", "en_us"),
        Map.entry("en_gb", "en_gb"),
        Map.entry("zh", "zh_cn"),
        Map.entry("zh_cn", "zh_cn"),
        Map.entry("zh_hans", "zh_cn"),
        Map.entry("zh_sg", "zh_cn"),
        Map.entry("zh_tw", "zh_tw"),
        Map.entry("zh_hk", "zh_tw"),
        Map.entry("zh_mo", "zh_tw"),
        Map.entry("zh_hant", "zh_tw"),
        Map.entry("ja", "ja_jp"),
        Map.entry("ja_jp", "ja_jp"),
        Map.entry("ko", "ko_kr"),
        Map.entry("ko_kr", "ko_kr"),
        Map.entry("fr", "fr_fr"),
        Map.entry("fr_fr", "fr_fr"),
        Map.entry("de", "de_de"),
        Map.entry("de_de", "de_de"),
        Map.entry("es", "es_es"),
        Map.entry("es_es", "es_es"),
        Map.entry("es_mx", "es_mx"),
        Map.entry("ru", "ru_ru"),
        Map.entry("ru_ru", "ru_ru"),
        Map.entry("pt", "pt_br"),
        Map.entry("pt_br", "pt_br"),
        Map.entry("pt_pt", "pt_pt"),
        Map.entry("it", "it_it"),
        Map.entry("it_it", "it_it"),
        Map.entry("ar", "ar_sa"),
        Map.entry("ar_sa", "ar_sa"),
        Map.entry("th", "th_th"),
        Map.entry("th_th", "th_th"),
        Map.entry("vi", "vi_vn"),
        Map.entry("vi_vn", "vi_vn")
    );

    private MinecraftLanguageCodes() {
    }

    public static boolean isAuto(String language) {
        return language == null || language.isBlank() || language.equalsIgnoreCase("auto");
    }

    /**
     * @return Minecraft language file code, or {@code null} when the tag is
     *     empty/auto or cannot be mapped
     */
    public static String toMinecraftCode(String language) {
        if (isAuto(language)) {
            return null;
        }
        String normalized = language.trim().toLowerCase(Locale.ROOT).replace('-', '_');
        String aliased = ALIASES.get(normalized);
        if (aliased != null) {
            return aliased;
        }
        if (normalized.matches("[a-z]{2}_[a-z]{2}")) {
            return normalized;
        }
        if (normalized.matches("[a-z]{2}")) {
            return normalized + '_' + normalized;
        }
        return null;
    }

    /**
     * Picks the two Minecraft language codes used to build a bilingual term
     * table for one translation job.
     *
     * <p>When the source is {@code auto}, English is preferred as the other
     * side of the pair; if the target is already English, {@code companion}
     * (typically the configured peer language) is used instead so CJK chat
     * still matches official names.</p>
     *
     * @return {@code null} when no useful pair can be formed
     */
    public static LanguagePair resolvePair(
        String sourceLanguage,
        String targetLanguage,
        String companionLanguage
    ) {
        String target = toMinecraftCode(targetLanguage);
        if (target == null) {
            return null;
        }
        String source;
        if (isAuto(sourceLanguage)) {
            if (!"en_us".equals(target)) {
                source = "en_us";
            } else {
                source = toMinecraftCode(companionLanguage);
                if (source == null || source.equals(target)) {
                    return null;
                }
            }
        } else {
            source = toMinecraftCode(sourceLanguage);
            if (source == null) {
                source = "en_us";
            }
        }
        if (source.equals(target)) {
            return null;
        }
        return new LanguagePair(source, target);
    }

    public record LanguagePair(String sourceCode, String targetCode) {
    }
}
