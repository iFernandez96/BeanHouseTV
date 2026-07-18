package com.beanhouse.sender;

/**
 * Immutable mirror of the TV app's {@code volume} telemetry channel
 * (design-revision-all-features.md §3.4): the TRUE absolute master level from
 * {@code tizen.tvaudiocontrol} read-back, pushed on connect and on every change from any source
 * (physical remote included). {@code level} is 0–100, or -1 while never reported this session —
 * the rail's live costume is only worn when {@link #known()}. Pure value type.
 */
final class VolumeState {
    static final VolumeState UNKNOWN=new VolumeState(-1,false);
    final int level;      // confirmed absolute 0..100, -1 = never reported
    final boolean muted;  // mute is a veil, not zero — level is preserved underneath

    VolumeState(int level,boolean muted){this.level=level<0?-1:level>100?100:level;this.muted=muted;}

    boolean known(){return level>=0;}
}
