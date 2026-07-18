package com.beanhouse.sender;

import java.util.Locale;

/**
 * Pure scrubber math for the BeanHouse tab (ux-interaction.md §3.2): drag-progress →
 * {@code seek-to} target, position → progress, the 2 s drift-snap rule, and timestamp
 * formatting (tabular, h:mm:ss). Host-testable; no android.
 */
final class ScrubberMath {
    private ScrubberMath(){}

    /** Re-sync silently unless drift exceeds this; then the thumb snaps to the confirmed spot. */
    static final long DRIFT_SNAP_MS=2000;

    /** Seek target for a drag release at {@code progress}/{@code max}, clamped into the file. */
    static long targetMs(int progress,int max,long durationMs){
        if(max<=0||durationMs<=0)return 0;
        if(progress<0)progress=0;
        if(progress>max)progress=max;
        return (long)((progress/(double)max)*durationMs);
    }

    /** Progress (0..max) for a playback position. */
    static int progressFor(long positionMs,long durationMs,int max){
        if(durationMs<=0||max<=0)return 0;
        if(positionMs<0)positionMs=0;
        if(positionMs>durationMs)positionMs=durationMs;
        return (int)Math.round((positionMs/(double)durationMs)*max);
    }

    /** True when the locally shown position drifted far enough from telemetry to snap. */
    static boolean driftExceeds(long shownMs,long confirmedMs){
        return Math.abs(shownMs-confirmedMs)>DRIFT_SNAP_MS;
    }

    /** h:mm:ss (or m:ss under an hour); negative/unknown renders 0:00. */
    static String formatTime(long ms){
        if(ms<0)ms=0;
        long totalSeconds=ms/1000,hours=totalSeconds/3600,minutes=(totalSeconds%3600)/60,seconds=totalSeconds%60;
        if(hours>0)return String.format(Locale.US,"%d:%02d:%02d",hours,minutes,seconds);
        return String.format(Locale.US,"%d:%02d",minutes,seconds);
    }
}
