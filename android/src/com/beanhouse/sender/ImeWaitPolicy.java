package com.beanhouse.sender;

/**
 * Pure wait-budget policy for the TV browser's address-bar IME focus (hack-audit 02 F5 / 04 F7).
 * Replaces the blind {@code Thread.sleep(1200)} settle before typing a shared URL: the caller waits
 * event-signaled for the TV's {@code ms.remote.imeStart} focus transition up to {@link #FOCUS_TIMEOUT_MS},
 * then types immediately. If no focus event ever arrives (older firmware that does not emit IME
 * events), it falls back to the legacy fixed settle — but never sleeps LESS than the time already
 * spent waiting has provided, so an eventless share is not double-penalised. No android.* — host-tested.
 */
final class ImeWaitPolicy {
    /** Max time to wait for the IME-focus event before giving up and using the fallback settle. */
    static final long FOCUS_TIMEOUT_MS=3000;
    /** Legacy fixed settle (the old magic number), used only when no focus event arrives. */
    static final long FALLBACK_SETTLE_MS=1200;
    /** Monitor re-check slice; focus events wake the waiter instantly — this only bounds re-checks. */
    static final long WAIT_SLICE_MS=50;

    private ImeWaitPolicy(){}

    /** The focus-wait budget. */
    static long timeoutMs(){return FOCUS_TIMEOUT_MS;}

    /** The next bounded monitor-wait slice; never longer than the remaining budget, never < 0. */
    static long nextSliceMs(long remainingMs){
        if(remainingMs<=0)return 0;
        return Math.min(remainingMs,WAIT_SLICE_MS);
    }

    /**
     * Remaining fallback settle after the focus wait fell through, measured from browser launch: the
     * total settle is never less than {@link #FALLBACK_SETTLE_MS}, and 0 once that much time has
     * already elapsed (the focus wait itself provided ample settle). Never negative.
     */
    static long fallbackSleepMs(long elapsedSinceLaunchMs){
        long remain=FALLBACK_SETTLE_MS-elapsedSinceLaunchMs;
        return remain>0?remain:0;
    }
}
