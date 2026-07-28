package dev.blocklingo.config;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.fabricmc.loader.api.FabricLoader;

import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermission;
import java.util.Set;
import java.util.function.UnaryOperator;

/** Thread-safe persistence for the local configuration file. */
public final class ConfigStore {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final Set<PosixFilePermission> OWNER_ONLY = Set.of(
        PosixFilePermission.OWNER_READ,
        PosixFilePermission.OWNER_WRITE
    );

    private final Path path;
    private BlockLingoConfig config;

    public ConfigStore() {
        this(FabricLoader.getInstance().getConfigDir().resolve("blocklingo.json"));
    }

    ConfigStore(Path path) {
        this.path = path;
        this.config = load();
    }

    public synchronized BlockLingoConfig snapshot() {
        return new BlockLingoConfig(config);
    }

    public synchronized BlockLingoConfig update(UnaryOperator<BlockLingoConfig> updater) throws IOException {
        BlockLingoConfig candidate = updater.apply(new BlockLingoConfig(config));
        candidate.normalize();
        save(candidate);
        config = candidate;
        return new BlockLingoConfig(config);
    }

    public Path path() {
        return path;
    }

    private BlockLingoConfig load() {
        if (!Files.isRegularFile(path)) {
            BlockLingoConfig defaults = new BlockLingoConfig();
            defaults.normalize();
            try {
                save(defaults);
            } catch (IOException ignored) {
                // The HTTP server can still run with in-memory defaults. The
                // caller reports startup failures without ever logging secrets.
            }
            return defaults;
        }

        restrictPermissions(path);
        try (Reader reader = Files.newBufferedReader(path, StandardCharsets.UTF_8)) {
            JsonElement parsed = JsonParser.parseReader(reader);
            if (!parsed.isJsonObject()) {
                throw new IllegalArgumentException("Configuration root must be an object");
            }
            JsonObject object = parsed.getAsJsonObject();
            BlockLingoConfig loaded = GSON.fromJson(object, BlockLingoConfig.class);
            if (loaded == null) {
                loaded = new BlockLingoConfig();
            }
            String persistedMode = null;
            if (object.has("translationMode")) {
                JsonElement modeElement = object.get("translationMode");
                persistedMode = modeElement.isJsonPrimitive()
                    && modeElement.getAsJsonPrimitive().isString()
                        ? modeElement.getAsString()
                        : "";
            }
            boolean legacyModePresent = object.has("translationEnabled");
            Boolean legacyEnabled = legacyModePresent
                && object.get("translationEnabled").isJsonPrimitive()
                && object.getAsJsonPrimitive("translationEnabled").isBoolean()
                    ? object.get("translationEnabled").getAsBoolean()
                    : null;
            if (!object.has("translationMode") && legacyModePresent && legacyEnabled == null) {
                persistedMode = "";
            }
            loaded.translationMode = TranslationMode.fromPersisted(
                persistedMode,
                legacyEnabled
            );
            loaded.normalize();
            return loaded;
        } catch (Exception ignored) {
            BlockLingoConfig defaults = new BlockLingoConfig();
            defaults.normalize();
            return defaults;
        }
    }

    private void save(BlockLingoConfig value) throws IOException {
        Files.createDirectories(path.getParent());
        Path temporary = path.resolveSibling(path.getFileName() + ".tmp");
        try (Writer writer = Files.newBufferedWriter(temporary, StandardCharsets.UTF_8)) {
            GSON.toJson(value, writer);
        }
        restrictPermissions(temporary);
        try {
            Files.move(temporary, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException ignored) {
            Files.move(temporary, path, StandardCopyOption.REPLACE_EXISTING);
        }
        restrictPermissions(path);
    }

    private static void restrictPermissions(Path file) {
        try {
            Files.setPosixFilePermissions(file, OWNER_ONLY);
        } catch (IOException | UnsupportedOperationException ignored) {
            // Windows and non-POSIX file systems do not expose POSIX modes.
        }
    }
}
