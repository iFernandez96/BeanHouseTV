package com.beanhouse.sender;

/**
 * Pure wait-budget policy for the TV key channel (cycle 7 #22, L2-L4). A warm channel sends
 * immediately (fast path, no wait). A cold channel waits event-signaled in short bounded slices:
 * interactive keys fail fast (~800 ms — a dropped key during reconnect is acceptable and the
 * keepalive reconnects in the background) while user-composed text and clicks keep the full
 * 6 s budget (losing typed text is worse than waiting). No android.* — host-tested.
 */
final class ChannelWaitPolicy {
    /** Full budget: text / pointer clicks — user-composed intent worth waiting for. */
    static final long FULL_WAIT_MS=6000;
    /** Interactive budget: fire-and-forget keys — fail fast, never freeze the remote (L4). */
    static final long INTERACTIVE_WAIT_MS=800;
    /** Max monitor-wait slice: state changes wake the waiter instantly; this only bounds the
     *  re-check of the revocation bail (was a fixed 150 ms sleep — the poll-granularity tax, L3). */
    static final long WAIT_SLICE_MS=30;

    private ChannelWaitPolicy(){}

    /** True when the send can skip the wait entirely — the channel is open AND paired (L2). */
    static boolean warm(boolean channelOpen,boolean paired){return channelOpen&&paired;}

    /** The wait budget for one action. */
    static long budgetMs(boolean interactive){return interactive?INTERACTIVE_WAIT_MS:FULL_WAIT_MS;}

    /** The next bounded monitor-wait slice; never longer than the remaining budget, never <=0. */
    static long nextSliceMs(long remainingMs){
        if(remainingMs<=0)return 0;
        return Math.min(remainingMs,WAIT_SLICE_MS);
    }
}
