package com.beanhouse.sender;

/**
 * Pure cadence/skip decisions for the foreground TV poll so the catalog foreground-app scan (up
 * to 5 sequential HTTP GETs) does not run every 7 s or stall a pointer drag. The reachability
 * probe still runs every poll; only the expensive catalog scan is gated. No android.* — host-tested;
 * {@link TvController} owns the timestamps and the not-installed memo.
 */
final class TvRefreshPolicy {
    /** Don't run the catalog scan within this window of a pointer gesture (it shares the probe thread's cousin). */
    static final long POINTER_QUIET_MS = 1500;
    /** Scan on every Nth poll — a status-line label does not need 7 s freshness (≈21 s at N=3). */
    static final int SCAN_EVERY_N_POLLS = 3;
    private TvRefreshPolicy() {}

    /**
     * @param pollIndex       monotonically increasing poll counter
     * @param reachable       did this poll's reachability probe succeed
     * @param beanVisible     is BeanHouseTV itself foregrounded (then there is nothing to detect)
     * @param lastPointerAtMs elapsedRealtime of the last pointer gesture (0 = none)
     * @param nowMs           now, elapsedRealtime
     */
    static boolean shouldScanCatalog(int pollIndex, boolean reachable, boolean beanVisible, long lastPointerAtMs, long nowMs) {
        if (!reachable || beanVisible) return false;
        if (lastPointerAtMs > 0 && nowMs - lastPointerAtMs < POINTER_QUIET_MS) return false;
        return pollIndex % SCAN_EVERY_N_POLLS == 0;
    }

    /**
     * Abort the sequential catalog scan when the TV just vanished: a connect failure means every
     * remaining GET will burn the full connect timeout, so bail instead of stalling ~12 s.
     */
    static boolean abortScanOnConnectFailure(boolean connectFailure) { return connectFailure; }
}
