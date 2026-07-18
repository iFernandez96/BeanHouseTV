package com.beanhouse.sender;

/**
 * Local position interpolation between the TV's ~1 Hz now-playing ticks (ux-interaction.md §3.2,
 * android-architecture.md §3). The scrubber advances smoothly from the last authoritative sample
 * using wall-clock delta × playback speed, clamped to the duration; a fresh sample re-anchors it.
 * Pure, host-testable — the caller supplies wall-clock times.
 */
final class NowPlayingInterpolator {
    private boolean playing;
    private long basePositionMs,baseWallMs,durationMs;
    private double speed=1;
    private boolean primed;

    /** Re-anchor to an authoritative telemetry sample. */
    void sample(long positionMs,long durationMs,boolean playing,double speed,long wallMs){
        this.basePositionMs=positionMs<0?0:positionMs;
        this.durationMs=durationMs;
        this.playing=playing;
        this.speed=speed<=0?1:speed;
        this.baseWallMs=wallMs;
        this.primed=true;
    }

    boolean isPrimed(){return primed;}

    /** Interpolated position at {@code wallMs}. When paused/idle it holds the last sampled position. */
    long positionAt(long wallMs){
        if(!primed)return 0;
        if(!playing)return clamp(basePositionMs);
        long elapsed=wallMs-baseWallMs;
        if(elapsed<0)elapsed=0;
        return clamp(basePositionMs+(long)(elapsed*speed));
    }

    private long clamp(long pos){
        if(pos<0)pos=0;
        if(durationMs>0&&pos>durationMs)pos=durationMs;
        return pos;
    }
}
