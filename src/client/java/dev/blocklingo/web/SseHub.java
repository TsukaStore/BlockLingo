package dev.blocklingo.web;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpExchange;

import java.io.BufferedWriter;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/** A small fan-out hub for authenticated EventSource clients. */
public final class SseHub {
    private static final int CLIENT_QUEUE_CAPACITY = 256;

    private final Gson gson;
    private final Set<Client> clients = ConcurrentHashMap.newKeySet();

    public SseHub(Gson gson) {
        this.gson = gson;
    }

    /**
     * Sends both a named event and a default-message envelope. This keeps the
     * stream compatible with clients that only use EventSource#onmessage while
     * preserving efficient named listeners.
     */
    public void broadcast(String event, Object payload) {
        String json = gson.toJson(payload);
        String named = "event: " + event + "\ndata: " + json + "\n\n";

        JsonObject envelope = new JsonObject();
        envelope.addProperty("type", event);
        envelope.add("payload", gson.toJsonTree(payload));
        String generic = "data: " + gson.toJson(envelope) + "\n\n";

        for (Client client : clients) {
            client.offer(named + generic);
        }
    }

    /** Revokes existing streams after the access token is rotated. */
    public void disconnectAll() {
        for (Client client : clients) {
            client.close();
        }
    }

    /** Blocks for the lifetime of this EventSource connection. */
    public void connect(HttpExchange exchange) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-cache, no-transform");
        exchange.getResponseHeaders().set("Connection", "keep-alive");
        exchange.getResponseHeaders().set("X-Accel-Buffering", "no");
        exchange.sendResponseHeaders(200, 0);

        Client client = new Client();
        clients.add(client);
        try (BufferedWriter writer = new BufferedWriter(
            new OutputStreamWriter(exchange.getResponseBody(), StandardCharsets.UTF_8)
        )) {
            writer.write(": BlockLingo event stream\n\n");
            writer.flush();
            while (true) {
                String frame;
                try {
                    frame = client.queue.poll(15, TimeUnit.SECONDS);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    return;
                }
                if (client.closed) {
                    return;
                }
                writer.write(frame == null ? ": keepalive\n\n" : frame);
                writer.flush();
            }
        } catch (IOException disconnected) {
            // EventSource clients disconnect routinely while navigating/retrying.
        } finally {
            clients.remove(client);
            exchange.close();
        }
    }

    private static final class Client {
        private final BlockingQueue<String> queue = new ArrayBlockingQueue<>(CLIENT_QUEUE_CAPACITY);
        private volatile boolean closed;

        private void offer(String frame) {
            if (closed) {
                return;
            }
            if (!queue.offer(frame)) {
                queue.poll();
                queue.offer(frame);
            }
        }

        private void close() {
            closed = true;
            queue.offer(": closing\n\n");
        }
    }
}
