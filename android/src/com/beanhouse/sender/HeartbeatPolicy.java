package com.beanhouse.sender;

/**
 * Pure liveness decision for {@link WebSocketConnection}: a silently half-dead TCP socket (doze,
 * Wi-Fi blip, no FIN) is otherwise only noticed when the 75 s read timeout fires. If we sent a
 * ping and no pong came back within a couple of heartbeat intervals, the link is dead and the
 * transport should force a reconnect instead of waiting out the read timeout. No android.* so it
 * is host-tested; the transport supplies the timestamps.
 */
final class HeartbeatPolicy {
    /** A pong must arrive within this many heartbeat intervals of the ping, or the link is declared dead. */
    static final int MISSED_PONG_INTERVALS = 2;
    private HeartbeatPolicy() {}

    /**
     * @param lastPingAt          elapsedRealtime of the last ping we sent (0 = none outstanding)
     * @param lastPongAt          elapsedRealtime of the last pong received
     * @param nowMs               now, elapsedRealtime
     * @param heartbeatIntervalMs the ping cadence
     * @return true when a ping went unanswered past the grace window — caller should drop + reconnect.
     */
    static boolean linkDead(long lastPingAt, long lastPongAt, long nowMs, long heartbeatIntervalMs) {
        if (lastPingAt <= 0) return false;            // nothing sent yet
        if (lastPongAt >= lastPingAt) return false;   // the outstanding ping was answered
        return nowMs - lastPingAt > MISSED_PONG_INTERVALS * heartbeatIntervalMs;
    }

    /**
     * Pong-seen safety (cycle 7 #19): the Samsung TV channel may NEVER answer pings, so the
     * missed-pong watchdog must only arm once this connection has proven it pongs at all —
     * otherwise a healthy TV key channel gets false-killed every 2 intervals. The signal channel
     * (the server pongs promptly) keeps fast dead-detection.
     *
     * @param pongSeen true once at least one pong arrived on the CURRENT connection
     */
    static boolean linkDead(boolean pongSeen, long lastPingAt, long lastPongAt, long nowMs, long heartbeatIntervalMs) {
        return pongSeen && linkDead(lastPingAt, lastPongAt, nowMs, heartbeatIntervalMs);
    }
}
