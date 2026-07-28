package dev.blocklingo.llm;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Bilingual Minecraft term table built from official {@code lang/*.json} maps.
 *
 * <p>Matching is longest-first with occupied ranges so overlapping hits do not
 * double-count. Latin needles use case-insensitive whole-word matching; other
 * scripts use exact substring matching.</p>
 */
public final class TermGlossary {
    public static final int DEFAULT_MAX_HITS = 20;
    private static final int MIN_LATIN_NEEDLE = 3;
    private static final int MIN_OTHER_NEEDLE = 2;
    private static final Set<String> LATIN_DENYLIST = Set.of("air", "red", "npc");

    private static final String[] KEY_PREFIXES = {
        "item.",
        "block.",
        "entity.",
        "biome.",
        "enchantment.",
        "effect.",
        "fluid.",
        "trim_pattern.",
        "trim_material."
    };

    private final List<Needle> needles;

    private TermGlossary(List<Needle> needles) {
        this.needles = List.copyOf(needles);
    }

    public static TermGlossary empty() {
        return new TermGlossary(List.of());
    }

    /**
     * Builds a glossary from two official language maps sharing translation
     * keys (for example {@code en_us} and {@code zh_cn}).
     */
    public static TermGlossary fromLanguageMaps(
        Map<String, String> sourceLang,
        Map<String, String> targetLang
    ) {
        if (sourceLang == null || targetLang == null || sourceLang.isEmpty() || targetLang.isEmpty()) {
            return empty();
        }

        Map<String, String> sourceToTarget = new HashMap<>();
        Map<String, String> targetToSource = new HashMap<>();
        Set<String> ambiguousSource = new HashSet<>();
        Set<String> ambiguousTarget = new HashSet<>();

        for (Map.Entry<String, String> entry : sourceLang.entrySet()) {
            String key = entry.getKey();
            if (!isGameTermKey(key) || !targetLang.containsKey(key)) {
                continue;
            }
            String sourceName = entry.getValue();
            String targetName = targetLang.get(key);
            if (!isUsableName(sourceName) || !isUsableName(targetName)) {
                continue;
            }
            if (sourceName.equals(targetName)) {
                continue;
            }

            String priorTarget = sourceToTarget.putIfAbsent(sourceName, targetName);
            if (priorTarget != null && !priorTarget.equals(targetName)) {
                ambiguousSource.add(sourceName);
            }
            String priorSource = targetToSource.putIfAbsent(targetName, sourceName);
            if (priorSource != null && !priorSource.equals(sourceName)) {
                ambiguousTarget.add(targetName);
            }
        }

        ambiguousSource.forEach(sourceToTarget::remove);
        ambiguousTarget.forEach(targetToSource::remove);

        Map<String, TermPair> pairsById = new LinkedHashMap<>();
        List<Needle> needles = new ArrayList<>();

        for (Map.Entry<String, String> entry : sourceToTarget.entrySet()) {
            TermPair pair = new TermPair(entry.getKey(), entry.getValue());
            String id = pair.id();
            pairsById.putIfAbsent(id, pair);
            addNeedles(needles, entry.getKey(), id);
        }
        for (Map.Entry<String, String> entry : targetToSource.entrySet()) {
            TermPair pair = new TermPair(entry.getValue(), entry.getKey());
            String id = pair.id();
            pairsById.putIfAbsent(id, pair);
            addNeedles(needles, entry.getKey(), id);
        }

        needles.sort(Comparator
            .comparingInt((Needle needle) -> needle.pattern.length())
            .reversed()
            .thenComparing(needle -> needle.pattern));

        // Resolve pair identity after sorting needles.
        List<Needle> resolved = new ArrayList<>(needles.size());
        for (Needle needle : needles) {
            TermPair pair = pairsById.get(needle.pairId);
            if (pair != null) {
                resolved.add(new Needle(needle.pattern, needle.latin, pair));
            }
        }
        return new TermGlossary(resolved);
    }

    public boolean isEmpty() {
        return needles.isEmpty();
    }

    public int size() {
        return needles.size();
    }

    public List<TermPair> findHits(String text) {
        return findHits(text, DEFAULT_MAX_HITS);
    }

    public List<TermPair> findHits(String text, int maxHits) {
        if (text == null || text.isBlank() || needles.isEmpty() || maxHits <= 0) {
            return List.of();
        }

        boolean[] occupied = new boolean[text.length()];
        LinkedHashMap<String, TermPair> hits = new LinkedHashMap<>();
        String lowerText = text.toLowerCase(Locale.ROOT);

        for (Needle needle : needles) {
            if (hits.size() >= maxHits) {
                break;
            }
            int from = 0;
            while (from < text.length()) {
                int index = indexOf(text, lowerText, needle, from);
                if (index < 0) {
                    break;
                }
                int end = index + needle.pattern.length();
                if (!rangeOccupied(occupied, index, end) && boundaryOk(text, index, end, needle.latin)) {
                    markOccupied(occupied, index, end);
                    hits.putIfAbsent(needle.pair.id(), needle.pair);
                    if (hits.size() >= maxHits) {
                        break;
                    }
                }
                from = index + 1;
            }
        }
        return List.copyOf(hits.values());
    }

    public static String formatForPrompt(Collection<TermPair> hits) {
        if (hits == null || hits.isEmpty()) {
            return "";
        }
        StringBuilder builder = new StringBuilder(Math.min(1_500, hits.size() * 40));
        builder.append(
            "Official Minecraft localization for terms found in this message "
                + "(prefer these exact names; do not invent alternate translations):\n"
        );
        for (TermPair pair : hits) {
            builder.append("- ")
                .append(pair.sourceName())
                .append(" = ")
                .append(pair.targetName())
                .append('\n');
            if (builder.length() > 1_400) {
                break;
            }
        }
        return builder.toString().stripTrailing();
    }

    static boolean isGameTermKey(String key) {
        if (key == null || key.isBlank()) {
            return false;
        }
        for (String prefix : KEY_PREFIXES) {
            if (key.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    static boolean isUsableName(String name) {
        if (name == null) {
            return false;
        }
        String trimmed = name.strip();
        if (trimmed.length() < MIN_OTHER_NEEDLE) {
            return false;
        }
        if (trimmed.indexOf('%') >= 0) {
            return false;
        }
        if (trimmed.indexOf('\n') >= 0 || trimmed.indexOf('\r') >= 0) {
            return false;
        }
        return true;
    }

    private static void addNeedles(List<Needle> needles, String name, String pairId) {
        if (!isUsableName(name)) {
            return;
        }
        boolean latin = isLatinNeedle(name);
        if (latin) {
            String lower = name.toLowerCase(Locale.ROOT);
            if (name.indexOf(' ') < 0 && lower.length() < MIN_LATIN_NEEDLE) {
                return;
            }
            if (LATIN_DENYLIST.contains(lower)) {
                return;
            }
            needles.add(new Needle(name, true, pairId));
        } else {
            if (name.codePointCount(0, name.length()) < MIN_OTHER_NEEDLE) {
                return;
            }
            needles.add(new Needle(name, false, pairId));
        }
    }

    private static boolean isLatinNeedle(String name) {
        for (int index = 0; index < name.length(); ) {
            int codePoint = name.codePointAt(index);
            if (Character.isLetter(codePoint) && codePoint > 0xFF) {
                return false;
            }
            index += Character.charCount(codePoint);
        }
        // Prefer word-boundary matching when the name is mostly ASCII letters/digits/spaces.
        for (int index = 0; index < name.length(); ) {
            int codePoint = name.codePointAt(index);
            if (Character.isLetterOrDigit(codePoint) || Character.isWhitespace(codePoint)
                || codePoint == '\'' || codePoint == '-' || codePoint == '.') {
                index += Character.charCount(codePoint);
                continue;
            }
            return false;
        }
        return name.chars().anyMatch(Character::isLetter);
    }

    private static int indexOf(String text, String lowerText, Needle needle, int from) {
        if (needle.latin) {
            return lowerText.indexOf(needle.lowerPattern, from);
        }
        return text.indexOf(needle.pattern, from);
    }

    private static boolean boundaryOk(String text, int start, int end, boolean latin) {
        if (!latin) {
            return true;
        }
        if (start > 0 && isWordChar(text.codePointBefore(start))) {
            return false;
        }
        if (end < text.length() && isWordChar(text.codePointAt(end))) {
            return false;
        }
        return true;
    }

    private static boolean isWordChar(int codePoint) {
        return Character.isLetterOrDigit(codePoint) || codePoint == '_';
    }

    private static boolean rangeOccupied(boolean[] occupied, int start, int end) {
        for (int index = start; index < end; index++) {
            if (occupied[index]) {
                return true;
            }
        }
        return false;
    }

    private static void markOccupied(boolean[] occupied, int start, int end) {
        for (int index = start; index < end; index++) {
            occupied[index] = true;
        }
    }

    public record TermPair(String sourceName, String targetName) {
        public TermPair {
            Objects.requireNonNull(sourceName, "sourceName");
            Objects.requireNonNull(targetName, "targetName");
        }

        String id() {
            return sourceName + '\u0000' + targetName;
        }
    }

    private static final class Needle {
        private final String pattern;
        private final String lowerPattern;
        private final boolean latin;
        private final String pairId;
        private final TermPair pair;

        private Needle(String pattern, boolean latin, String pairId) {
            this.pattern = pattern;
            this.lowerPattern = latin ? pattern.toLowerCase(Locale.ROOT) : pattern;
            this.latin = latin;
            this.pairId = pairId;
            this.pair = null;
        }

        private Needle(String pattern, boolean latin, TermPair pair) {
            this.pattern = pattern;
            this.lowerPattern = latin ? pattern.toLowerCase(Locale.ROOT) : pattern;
            this.latin = latin;
            this.pairId = pair.id();
            this.pair = pair;
        }
    }
}
