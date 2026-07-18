package com.beanhouse.sender;

/**
 * Pure two-plane routing decision for the pad region + button tier
 * (design-revision-all-features.md §5.2, ux-interaction.md rule 2): the user never chooses a
 * pipe — the same gestures ride the app plane when BeanHouse is live (green), Samsung keys when
 * the TV shows anything else (amber, token-gated), and go dormant/unavailable below that. The
 * opacity the UI applies tracks this routing context, which quietly shows the two-plane reality
 * without a word. Host-tested; no android.*.
 */
final class PadRoutePolicy {
    /** BeanHouse app WS live (app-hello accepted) — D-pad, Back, Home, and transport ride sendAppCommand. */
    static final int APP_PLANE=0;
    /** TV reachable, not BeanHouse (or app WS down), phone paired — gestures ride Samsung KEY_*. */
    static final int TV_PLANE=1;
    /** Same amber context but unpaired — controls sit dormant at 45%; first touch pairs just-in-time. */
    static final int TV_PLANE_DORMANT=2;
    /** TV asleep / off-LAN — the pad is quiet; the hero offers wake. */
    static final int UNAVAILABLE=3;
    private PadRoutePolicy(){}

    /**
     * The routing ladder. {@code appRemoteEnabled} (a valid app-hello this session) is the green
     * signal — but only while BeanHouseTV actually holds the panel. Tizen suspends the widget the
     * moment a native app (YouTube, Netflix) foregrounds (config.xml background-support=disable),
     * yet the suspended socket lingers server-side until the hourly prune, so the hello alone
     * would keep pouring dpad frames into a frozen app. {@code widgetBackgrounded} is the
     * TV-plane REST truth that breaks that lie and drops the ladder to Samsung keys, which land
     * regardless of the foreground app. {@code appVisible} still breaks the tie the other way
     * when the app WS is down but the REST status says BeanHouseTV is foreground: keys route
     * TV-plane (the firmware forwards them to the app), so the surface stays live rather than
     * lying dormant.
     */
    static int route(boolean appRemoteEnabled,boolean widgetBackgrounded,boolean tvReachable,boolean paired){
        if(appRemoteEnabled&&!widgetBackgrounded)return APP_PLANE;
        if(!tvReachable)return UNAVAILABLE;
        return paired?TV_PLANE:TV_PLANE_DORMANT;
    }

    /**
     * TV-plane truth that some OTHER app owns the panel: the TV answered :8001 and its app-status
     * REST says BeanHouseTV is not visible (7 s poll, or the instant openCatalogApp mark). Only an
     * affirmative not-visible counts — an asleep/off-LAN TV (reachable=false) proves nothing
     * about the widget, which keeps the green app-WS-over-tailscale route alive.
     */
    static boolean widgetBackgrounded(boolean tvReachable,boolean appVisible){return tvReachable&&!appVisible;}

    static boolean isDormant(int route){return route==TV_PLANE_DORMANT;}
    static boolean isLive(int route){return route==APP_PLANE||route==TV_PLANE;}

    /**
     * App-plane dpad key name → Samsung KEY_* code for the amber route
     * (tv-control-protocol.md §4.1). Null for names with no TV-plane equivalent.
     */
    static String tvKeyFor(String appKey){
        if("up".equals(appKey))return "KEY_UP";
        if("down".equals(appKey))return "KEY_DOWN";
        if("left".equals(appKey))return "KEY_LEFT";
        if("right".equals(appKey))return "KEY_RIGHT";
        if("enter".equals(appKey))return "KEY_ENTER";
        if("back".equals(appKey))return "KEY_RETURN";
        if("home".equals(appKey))return "KEY_HOME";
        return null;
    }

    static String name(int route){
        switch(route){
            case APP_PLANE:return "app";
            case TV_PLANE:return "tv";
            case TV_PLANE_DORMANT:return "tv_dormant";
            case UNAVAILABLE:return "unavailable";
            default:return "unknown";
        }
    }
}
