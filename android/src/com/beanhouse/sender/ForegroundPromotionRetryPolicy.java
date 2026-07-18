package com.beanhouse.sender;

/** Pure rules for retrying a rejected foreground promotion. On Android 12+ the system can reject
 * startForeground for background starts; instead of transferring silently forever, promotion is
 * retried on a bounded schedule and active work is paused into the recoverable state once the
 * bound is exhausted. An app foreground always clears the deferral immediately. */
final class ForegroundPromotionRetryPolicy {
    static final long RETRY_INTERVAL_MS=30_000L;
    static final int MAX_ATTEMPTS=10;
    enum Action { RETRY, PAUSE_ACTIVE_WORK, STAY_DEFERRED }

    private ForegroundPromotionRetryPolicy(){}

    /** Decides what happens after the given number of consecutive rejected promotion attempts. */
    static Action onPromotionRejected(int rejectedAttempts,boolean transferActive){
        if(rejectedAttempts<MAX_ATTEMPTS)return Action.RETRY;
        return transferActive?Action.PAUSE_ACTIVE_WORK:Action.STAY_DEFERRED;
    }

    static boolean exhausted(int rejectedAttempts){return rejectedAttempts>=MAX_ATTEMPTS;}
}
