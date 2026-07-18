package com.beanhouse.sender;

/**
 * Pure state-morph mapping for the BeanHouse activity chip — the Harmony-style one-tap
 * wake → launch → connected macro (design-revision-all-features.md §5.1, ux-interaction.md §2.3).
 * One chip, five faces; every face's tap is the same {@code openBeanHouse()} (which WoLs first
 * when the TV is asleep), so the chip never needs explaining. No wordy narration — the face IS
 * the state. Host-tested; no android.*.
 */
final class HeroPillPolicy {
    /** TV asleep/unreachable: the wake face (breathing outline). Tap = WoL → launch. */
    static final int WAKE=0;
    /** TV on, BeanHouse not foreground: the filled ember launch face. */
    static final int LAUNCH=1;
    /** Macro running (WoL/boot/launch/poll): quiet in-progress morph, everything else stays live. */
    static final int LAUNCHING=2;
    /** BeanHouse foreground / app WS live: the chip collapses to a quiet check. Tap = no-op. */
    static final int CONNECTED=3;
    /** The macro gave up (wake or foreground timeout): the retry face. */
    static final int FAILED=4;

    /** If no state resolves the macro by this deadline the UI clears in-flight on its own (never stuck). */
    static final long IN_FLIGHT_TIMEOUT_MS=25000;
    private HeroPillPolicy(){}

    /**
     * The face for the current instant. {@code actionInFlight} is UI-tracked (set on tap, cleared
     * by {@link #resolvesInFlight} or its timeout). {@code lastActionFailed} reflects
     * {@code TvPlaneState.lastError} from the most recent hero attempt.
     */
    static int face(boolean tvReachable,boolean appVisible,boolean appRemoteEnabled,boolean actionInFlight,boolean lastActionFailed){
        // Truth outranks the spinner — but a hello gone stale behind a foregrounded native app
        // (the suspended-widget lie, see PadRoutePolicy.widgetBackgrounded) is not truth: the
        // chip offers launch back instead of a false check.
        if((tvReachable&&appVisible)||(appRemoteEnabled&&!PadRoutePolicy.widgetBackgrounded(tvReachable,appVisible)))return CONNECTED;
        if(actionInFlight)return LAUNCHING;
        if(lastActionFailed)return FAILED;
        if(!tvReachable)return WAKE;
        return LAUNCH;
    }

    /**
     * The macro is over when the app is confirmed foregrounded or the plane reported an error.
     * The app WS counts only off-LAN (unreachable TV, the tailscale green) — on-LAN a lingering
     * hello behind a native app must not resolve a launch-back-to-BeanHouse early.
     */
    static boolean resolvesInFlight(boolean tvReachable,boolean appVisible,boolean appRemoteEnabled,boolean hasError){
        return appVisible||(appRemoteEnabled&&!tvReachable)||hasError;
    }

    /** Every face but CONNECTED launches on tap (CONNECTED is a chip, not a button). */
    static boolean tapLaunches(int face){return face!=CONNECTED;}

    static String name(int face){
        switch(face){
            case WAKE:return "wake";
            case LAUNCH:return "launch";
            case LAUNCHING:return "launching";
            case CONNECTED:return "connected";
            case FAILED:return "failed";
            default:return "unknown";
        }
    }
}
