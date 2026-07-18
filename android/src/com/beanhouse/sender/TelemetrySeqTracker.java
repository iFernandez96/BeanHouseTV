package com.beanhouse.sender;

import java.util.HashMap;
import java.util.Map;

/**
 * Per-channel monotonic sequence guard for {@code app-telemetry} (app-control-protocol.md §2.3).
 * Telemetry is last-writer-wins: a frame is dropped if its {@code seq} is ≤ the last accepted for
 * that channel (out-of-order or duplicate delivery). Pure, host-testable.
 */
final class TelemetrySeqTracker {
    /** Fresh frame, consecutive with (or establishing) the channel baseline. */
    static final int FRESH=0;
    /** Fresh frame, but one or more seqs were skipped since the last accepted frame (relay/TV drop). */
    static final int FRESH_GAP=1;
    /** Duplicate or out-of-order frame — drop it. */
    static final int STALE=2;

    private final Map<String,Long> lastSeq=new HashMap<String,Long>();

    /** Returns true if this frame is fresh and should be applied; false if stale (drop it). */
    boolean accept(String channel,long seq){return classify(channel,seq)!=STALE;}

    /**
     * Cycle-7 logging spec §4: classify AND record the frame in one step so the caller can
     * distinguish fresh-consecutive, fresh-with-gap ({@code seq > last+1}) and stale-duplicate.
     */
    int classify(String channel,long seq){
        Long last=lastSeq.get(channel);
        if(last!=null&&seq<=last)return STALE;
        int result=last==null||seq==last+1?FRESH:FRESH_GAP;
        lastSeq.put(channel,seq);
        return result;
    }

    /** Last accepted seq for a channel, or -1 if none has been accepted since the last reset. */
    long lastSeq(String channel){Long last=lastSeq.get(channel);return last==null?-1:last;}

    void reset(){lastSeq.clear();}
}
