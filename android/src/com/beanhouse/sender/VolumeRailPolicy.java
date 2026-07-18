package com.beanhouse.sender;

/**
 * Pure math + costume logic for the live volume rail (design-revision-all-features.md §3,
 * ux-interaction.md §2.4 Rail v2). The rail displays ABSOLUTE truth (confirmed telemetry level)
 * but the gesture is RELATIVE (~1 level per 8 dp) so a landing thumb can never slam the level;
 * the wire is idempotent absolute {@code set-volume {level}}, throttled and last-writer-wins.
 * When read-back is lost the rail changes costume (numbers → chevrons → dormant) instead of
 * pretending. Host-tested; no android.*.
 */
final class VolumeRailPolicy {
    /** App plane live + level known: gold fill to the true level, numbers on touch. */
    static final int LIVE=0;
    /** Paired amber fallback: relative KEY_VOLUP/VOLDOWN nudges, chevron costume, no fill/head. */
    static final int RELATIVE=1;
    /** Amber unpaired: rail dormant at 45%; tap points at the hero (launch restores volume). */
    static final int DORMANT=2;
    /** TV asleep/unreachable: hidden with the rest. */
    static final int HIDDEN=3;

    /** Drag mapping: one volume level per this many dp (display absolute, gesture relative). */
    static final float DP_PER_LEVEL=8f;
    /** Absolute set-volume coalescing window: one frame per throttle, last writer wins. */
    static final long SEND_THROTTLE_MS=75;
    /** Confirmed-vs-optimistic drift beyond this many levels snaps visibly (honesty contract). */
    static final int DRIFT_SNAP_LEVELS=2;
    private VolumeRailPolicy(){}

    /**
     * The routing ladder rendered as a costume (revision §3.3). Numbers mean we know; chevrons
     * mean we're nudging. {@code appPlaneLive} is the routed fact (hello accepted AND BeanHouseTV
     * holds the panel — PadRoutePolicy.APP_PLANE), not the raw hello, so a suspended widget
     * behind YouTube wears chevrons instead of dead numbers. App plane live but no volume
     * telemetry yet (older TV app / privilege missing) falls to the paired-relative nudge when
     * the TV plane can carry it, else dormant.
     */
    static int costume(boolean appPlaneLive,boolean volumeKnown,boolean tvReachable,boolean paired){
        if(appPlaneLive&&volumeKnown)return LIVE;
        if(appPlaneLive)return tvReachable&&paired?RELATIVE:DORMANT;
        if(!tvReachable)return HIDDEN;
        return paired?RELATIVE:DORMANT;
    }

    static int clamp(int level){return level<0?0:level>100?100:level;}

    /**
     * Relative drag: the level the thumb has earned from {@code dragPx} of upward travel
     * (negative = downward) starting at {@code startLevel}. {@code density} converts px→dp.
     */
    static int dragLevel(int startLevel,float dragUpPx,float density){
        if(density<=0)density=1;
        return clamp(startLevel+Math.round(dragUpPx/(DP_PER_LEVEL*density)));
    }

    /** Coalescing gate: at most one absolute set per throttle window; the release always sends. */
    static boolean shouldSend(long nowMs,long lastSentAtMs){return nowMs-lastSentAtMs>=SEND_THROTTLE_MS;}

    /** Tap zones at rest: top half = +1, bottom half = −1 (physical-rocker muscle memory). */
    static int tapStep(float touchY,float railHeight){return touchY<railHeight/2f?1:-1;}

    /** True when confirmed truth disagrees with the optimistic level enough to snap + soft-fail haptic. */
    static boolean drifted(int optimisticLevel,int confirmedLevel){return Math.abs(optimisticLevel-confirmedLevel)>DRIFT_SNAP_LEVELS;}

    /**
     * What the rail shows: the optimistic level while a drag owns the surface, confirmed truth
     * otherwise (telemetry is the single source of rest-state truth — it moves when anyone
     * changes volume anywhere).
     */
    static int displayLevel(boolean dragging,int optimisticLevel,int confirmedLevel){
        return dragging?optimisticLevel:confirmedLevel;
    }

    static String name(int costume){
        switch(costume){
            case LIVE:return "live";
            case RELATIVE:return "relative";
            case DORMANT:return "dormant";
            case HIDDEN:return "hidden";
            default:return "unknown";
        }
    }
}
