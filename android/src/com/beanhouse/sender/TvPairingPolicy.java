package com.beanhouse.sender;

/**
 * Pure pairing-state transitions for the Samsung remote channel (tv-control-protocol.md §3,
 * reliability-security.md §8 row 3). PAIRED means "we hold a token the TV has not rejected" —
 * it is a pairing fact, not a socket fact ({@link TvRemoteClient#isChannelOpen()} is the socket
 * fact; both must hold to send keys live). All inputs are explicit so every transition is
 * host-testable.
 */
final class TvPairingPolicy {
    static final int NEEDS_PAIRING=0;   // no token, or the TV denied/revoked it → just-in-time pairing card
    static final int CONNECTING=1;      // socket attempt in flight, outcome unknown
    static final int PAIRED=2;          // token held and honored
    static final int ERROR=3;           // paired but the TV is unreachable past its deadline
    private TvPairingPolicy(){}

    static String name(int state){
        switch(state){
            case NEEDS_PAIRING:return "needs_pairing";
            case CONNECTING:return "connecting";
            case PAIRED:return "paired";
            case ERROR:return "error";
            default:return "unknown";
        }
    }

    /** Resting state before any socket work: a stored token means an existing grant. */
    static int initial(boolean hasStoredToken){return hasStoredToken?PAIRED:NEEDS_PAIRING;}

    /** Any connect attempt (first pair or token'd reconnect) passes through CONNECTING. */
    static int onConnectStarted(){return CONNECTING;}

    /**
     * The {@code ms.channel.connect} frame arrived. A token in the frame = fresh grant (persist
     * it). No token but we connected WITH a stored token = the TV honored it silently (a rejected
     * token yields {@code ms.channel.unauthorized}/close instead). No token and none stored = the
     * on-TV Allow dialog is still up (or was dismissed) — surface the pairing card.
     */
    static int onChannelConnect(boolean tokenInFrame,boolean hadStoredToken){return tokenInFrame||hadStoredToken?PAIRED:NEEDS_PAIRING;}

    /** Deny, revocation (device removed in TV settings), or factory-reset path: the caller must also clear the stored token. */
    static int onUnauthorized(){return NEEDS_PAIRING;}

    /** Socket dropped. Reconnecting → CONNECTING; at rest the state falls back to the pairing fact. */
    static int onSocketClosed(boolean reconnecting,boolean hasStoredToken){return reconnecting?CONNECTING:(hasStoredToken?PAIRED:NEEDS_PAIRING);}

    /** No channel within the deadline: paired-but-unreachable is ERROR (TV asleep/off-LAN); unpaired stays NEEDS_PAIRING. */
    static int onConnectTimeout(boolean hasStoredToken){return hasStoredToken?ERROR:NEEDS_PAIRING;}

    /** Token-gated keys (power-off / source / generic remote) are only offered live when PAIRED. */
    static boolean canSendKeys(int state){return state==PAIRED;}
}
