package mtgai;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/**
 * Records the all-seeing board state whenever it changes, so the viewer can scrub back through the game and replay
 * it. A daemon thread samples the game a few times a second (and right after every answered decision); a snapshot
 * is kept only when the state differs from the previous one. Snapshots are stored gzipped (a few KB each).
 */
public final class Timeline {
    private static final long SAMPLE_MS = 200;
    private static final int MAX_SNAPSHOTS = 8000;

    public static final class Snapshot {
        public final int index;
        public final long time;
        public final int turn;
        public final String phase;
        public final String activePlayer;
        /** Activity seq and game-log size at capture time: what happened before this snapshot. */
        public final long activitySeq;
        public final int logSize;
        final byte[] gz;
        Snapshot(int index, long time, int turn, String phase, String activePlayer, long activitySeq, int logSize, byte[] gz) {
            this.index = index; this.time = time; this.turn = turn; this.phase = phase; this.activePlayer = activePlayer;
            this.activitySeq = activitySeq; this.logSize = logSize; this.gz = gz;
        }
        Map<String, Object> meta() {
            return Json.obj("i", index, "time", time, "turn", turn, "phase", phase, "active", activePlayer);
        }
    }

    private final GameSession session;
    private final List<Snapshot> snaps = new ArrayList<>();
    private final Object wake = new Object();
    private volatile boolean running;
    private volatile boolean soon;
    private String lastJson;
    private Thread thread;

    Timeline(GameSession session) { this.session = session; }

    synchronized void start() {
        if (running) return;
        running = true;
        thread = new Thread(this::loop, "timeline-" + session.id);
        thread.setDaemon(true);
        thread.start();
    }

    void stop() {
        running = false;
        synchronized (wake) { wake.notifyAll(); }
        capture(); // the final board
    }

    /** Ask for a capture shortly (after an answer, when the board is likely to change). */
    void captureSoon() {
        soon = true;
        synchronized (wake) { wake.notifyAll(); }
    }

    private void loop() {
        while (running) {
            try {
                capture();
                synchronized (wake) {
                    if (!soon && running) wake.wait(SAMPLE_MS);
                }
                if (soon) { soon = false; Thread.sleep(40); }
            } catch (InterruptedException e) {
                return;
            } catch (Throwable t) {
                // a state that could not be read this time is simply skipped
            }
        }
    }

    private synchronized void capture() {
        var g = session.game;
        if (g == null) return;
        Map<String, Object> state;
        try {
            state = StateView.build(g, null, false, session.seatNamesByPlayerId());
        } catch (Throwable t) {
            return;
        }
        String json = Json.GSON.toJson(state);
        if (json.equals(lastJson)) return;
        lastJson = json;
        String active = null;
        Object ap = state.get("active_player");
        Object players = state.get("players");
        if (players instanceof List<?> pl) {
            for (Object o : pl) if (o instanceof Map<?, ?> pm && Objects.equals(pm.get("id"), ap)) active = String.valueOf(pm.get("name"));
        }
        int turn = state.get("turn") instanceof Number n ? n.intValue() : 0;
        synchronized (snaps) {
            if (snaps.size() >= MAX_SNAPSHOTS) thin();
            snaps.add(new Snapshot(snaps.isEmpty() ? 0 : snaps.get(snaps.size() - 1).index + 1, System.currentTimeMillis(), turn,
                    String.valueOf(state.get("phase")), active, session.activitySeq(), session.logSize(), gzip(json)));
        }
    }

    /** Drops every other snapshot from the older half, so a very long game keeps its shape within the cap. */
    private void thin() {
        int half = snaps.size() / 2;
        List<Snapshot> kept = new ArrayList<>();
        for (int i = 0; i < snaps.size(); i++) if (i >= half || i % 2 == 0) kept.add(snaps.get(i));
        snaps.clear();
        snaps.addAll(kept);
    }

    public List<Map<String, Object>> index() {
        List<Map<String, Object>> out = new ArrayList<>();
        synchronized (snaps) { for (Snapshot s : snaps) out.add(s.meta()); }
        return out;
    }

    /**
     * The snapshot with the given index, plus the activity and log entries that happened between the previous
     * snapshot and this one (what a replay should narrate when it arrives at this board).
     */
    public Map<String, Object> get(int index) {
        Snapshot s = null, prev = null;
        synchronized (snaps) {
            for (int k = 0; k < snaps.size(); k++) {
                if (snaps.get(k).index == index) { s = snaps.get(k); prev = k > 0 ? snaps.get(k - 1) : null; break; }
                if (snaps.get(k).index > index) { s = snaps.get(k); prev = k > 0 ? snaps.get(k - 1) : null; break; }
            }
            if (s == null && !snaps.isEmpty()) { s = snaps.get(snaps.size() - 1); prev = snaps.size() > 1 ? snaps.get(snaps.size() - 2) : null; }
        }
        if (s == null) return null;
        Map<String, Object> m = new LinkedHashMap<>(s.meta());
        m.put("state", Json.GSON.fromJson(gunzip(s.gz), Map.class));
        long fromSeq = prev == null ? 0 : prev.activitySeq;
        int fromLog = prev == null ? 0 : prev.logSize;
        m.put("activity", session.activityBetween(fromSeq, s.activitySeq));
        m.put("log_entries", session.logEntries(fromLog, s.logSize, 60));
        return m;
    }

    public int size() { synchronized (snaps) { return snaps.size(); } }

    private static byte[] gzip(String s) {
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            try (GZIPOutputStream z = new GZIPOutputStream(bo)) { z.write(s.getBytes(StandardCharsets.UTF_8)); }
            return bo.toByteArray();
        } catch (Exception e) {
            return new byte[0];
        }
    }

    private static String gunzip(byte[] b) {
        try (GZIPInputStream z = new GZIPInputStream(new ByteArrayInputStream(b))) {
            return new String(z.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "{}";
        }
    }
}
