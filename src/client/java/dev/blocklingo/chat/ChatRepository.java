package dev.blocklingo.chat;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.reflect.TypeToken;
import net.fabricmc.loader.api.FabricLoader;

import java.io.Reader;
import java.io.Writer;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermission;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.Set;

/**
 * Bounded chat history. Mutations are immediately visible in memory and are
 * persisted asynchronously so Minecraft's render/network thread never waits
 * for disk I/O.
 */
public final class ChatRepository implements AutoCloseable {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final Type LIST_TYPE = new TypeToken<List<ChatRecord>>() { }.getType();

    private final Path path;
    private final int maxEntries;
    private final Map<String, ChatRecord> records = new LinkedHashMap<>();
    private final ExecutorService persistence = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "BlockLingo history writer");
        thread.setDaemon(true);
        return thread;
    });

    public ChatRepository(int maxEntries) {
        this(
            FabricLoader.getInstance().getConfigDir().resolve("blocklingo-history.json"),
            maxEntries
        );
    }

    ChatRepository(Path path, int maxEntries) {
        this.path = path;
        this.maxEntries = Math.max(25, maxEntries);
        load();
    }

    public synchronized void add(ChatRecord record) {
        records.put(record.id, record);
        trim();
        persistSnapshot();
    }

    public synchronized void checkpoint() {
        persistSnapshot();
    }

    public synchronized List<ChatRecord> snapshot() {
        return new ArrayList<>(records.values());
    }

    private void trim() {
        while (records.size() > maxEntries) {
            String first = records.keySet().iterator().next();
            records.remove(first);
        }
    }

    private void load() {
        if (!Files.isRegularFile(path)) {
            return;
        }
        try (Reader reader = Files.newBufferedReader(path, StandardCharsets.UTF_8)) {
            List<ChatRecord> loaded = GSON.fromJson(reader, LIST_TYPE);
            if (loaded != null) {
                for (ChatRecord record : loaded) {
                    if (record != null && record.id != null) {
                        records.put(record.id, record);
                    }
                }
                trim();
            }
        } catch (Exception ignored) {
            // A malformed history must not prevent the client from starting.
        }
    }

    private void persistSnapshot() {
        List<ChatRecord> snapshot = new ArrayList<>(records.values());
        persistence.execute(() -> write(snapshot));
    }

    private void write(List<ChatRecord> snapshot) {
        try {
            Files.createDirectories(path.getParent());
            Path temporary = path.resolveSibling(path.getFileName() + ".tmp");
            try (Writer writer = Files.newBufferedWriter(temporary, StandardCharsets.UTF_8)) {
                GSON.toJson(snapshot, LIST_TYPE, writer);
            }
            restrictPermissions(temporary);
            try {
                Files.move(temporary, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(temporary, path, StandardCopyOption.REPLACE_EXISTING);
            }
            restrictPermissions(path);
        } catch (Exception ignored) {
            // History is best-effort; chat and translation must keep working.
        }
    }

    private static void restrictPermissions(Path file) {
        try {
            Files.setPosixFilePermissions(file, Set.of(
                PosixFilePermission.OWNER_READ,
                PosixFilePermission.OWNER_WRITE
            ));
        } catch (Exception ignored) {
            // Non-POSIX file systems do not expose Unix file modes.
        }
    }

    @Override
    public void close() {
        persistence.shutdown();
    }
}
