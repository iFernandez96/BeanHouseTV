package com.beanhouse.sender;

/**
 * Pure state machine for the BeanHouse tab's offline UX (cycle 7 #20 — Fable ruling). Four honest
 * states replace the old opaque touch-eating overlay:
 * <ul>
 *   <li>{@link #SERVER_UNREACHABLE} (a) — the signal WebSocket is NOT open: no BeanHouse computer
 *       is answering. Shows host + Retry + change-address link.</li>
 *   <li>{@link #TV_OFFLINE} (b) — server connected but no TV peer in the room.</li>
 *   <li>{@link #WAITING_APP} (c) — TV peer present but no accepted app-hello yet.</li>
 *   <li>{@link #LIVE} (d) — app-remote enabled; the normal playing/idle blocks render.</li>
 * </ul>
 * Plus {@link #CONNECTING}: for the first {@link #CONNECT_GRACE_MS} after the tab is shown /
 * foregrounded, a not-yet-open socket presents as "Connecting…" instead of instantly alarming;
 * past the grace window it escalates to (a) so a wrong address never shows an indefinite spinner.
 * Fail-safe: any unknown combination lands in an informative state, never a blank. No android.*.
 */
final class NowPlayingGatePolicy {
    static final int CONNECTING=0,SERVER_UNREACHABLE=1,TV_OFFLINE=2,WAITING_APP=3,LIVE=4;
    /** The connection-age watchdog window: how long "Connecting…" may stand in for "can't reach". */
    static final long CONNECT_GRACE_MS=8000;

    private NowPlayingGatePolicy(){}

    static int state(boolean serverConnected,boolean tvPeerReady,boolean appRemoteEnabled,long msSinceShown){
        if(serverConnected)return tvPeerReady?(appRemoteEnabled?LIVE:WAITING_APP):TV_OFFLINE;
        return msSinceShown>=0&&msSinceShown<CONNECT_GRACE_MS?CONNECTING:SERVER_UNREACHABLE;
    }

    /** Only the honest server-unreachable state carries the Retry button + address link. */
    static boolean showsRetry(int state){return state==SERVER_UNREACHABLE;}

    /** The live mirror (playing/idle blocks) renders only in LIVE; every other state shows the info block. */
    static boolean showsInfoBlock(int state){return state!=LIVE;}

    /** Whether the escalation watchdog still needs a re-check (a grace-window "Connecting…" is provisional). */
    static boolean watchdogPending(int state){return state==CONNECTING;}

    /** Short letter for structured logs (spec: a/b/c/d; CONNECTING logs as c-grace). */
    static String logName(int state){
        switch(state){
            case SERVER_UNREACHABLE:return "a";
            case TV_OFFLINE:return "b";
            case WAITING_APP:return "c";
            case LIVE:return "d";
            case CONNECTING:return "c-grace";
            default:return "unknown";
        }
    }
}
