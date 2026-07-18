package com.beanhouse.sender;

/**
 * Pure gesture math for the pointer face (ProcessMouseDevice): converts raw touch travel into
 * integer cursor deltas without losing sub-pixel motion, and classifies tap-vs-drag so a tap
 * becomes a cursor click instead of a twitch. No android.* so every decision is host-tested;
 * the renderer ({@link RemoteSection}) owns the MotionEvents, {@link TvController} owns the wire.
 */
final class PointerMath {
    /** Finger px → cursor units at density 1; the TV cursor feel matches SmartThings around ~1.6. */
    static final float SENSITIVITY = 1.6f;
    /** A touch that travels less than this many dp total is a tap (click), not a move. */
    static final float TAP_SLOP_DP = 10f;
    /** A tap must also lift within this window; longer holds are aborted drags, not clicks. */
    static final long TAP_MAX_MS = 300;
    /** Coalescing cadence: flush accumulated deltas to the wire at most every this many ms. */
    static final long MOVE_FLUSH_INTERVAL_MS = 24;

    private float restX, restY;   // sub-unit remainders so slow precise motion is never dropped

    /**
     * Fold one raw finger delta (px) into the accumulator and return the whole cursor units now
     * sendable as {x, y}. The fractional remainder stays behind for the next event, so ten
     * 0.3-unit nudges still land 3 units of motion instead of zero.
     */
    int[] consume(float rawDxPx, float rawDyPx, float density) {
        // Cursor units per finger px: density-normalized so the same thumb arc moves the TV
        // cursor the same distance on every phone (~1.07 units/px at density 3).
        float scale = density <= 0 ? SENSITIVITY : SENSITIVITY * 2f / density;
        restX += rawDxPx * scale;
        restY += rawDyPx * scale;
        int outX = (int) restX, outY = (int) restY;
        restX -= outX;
        restY -= outY;
        return new int[]{outX, outY};
    }

    /** Drop the remainders (finger lifted; stale sub-units must not bleed into the next gesture). */
    void reset() { restX = 0; restY = 0; }

    /** Tap classification: little total travel AND a quick lift. Travel/slop are both px-domain. */
    static boolean isTap(float travelPx, long heldMs, float density) {
        float slopPx = TAP_SLOP_DP * (density <= 0 ? 1f : density);
        return travelPx <= slopPx && heldMs <= TAP_MAX_MS;
    }
}
