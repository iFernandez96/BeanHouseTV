package com.beanhouse.sender;

/**
 * Pure state machine for the wordless just-in-time pairing card
 * (design-revision-all-features.md §4). Touching a dormant token-gated control IS the pairing
 * gesture: the token-less socket is already connecting (the TV's Allow dialog is up) and the
 * card is a diorama of that situation — never an instruction sheet. Success un-dims the whole
 * app at once and the triggering action completes itself; deny/timeout reverts to dormant with
 * the state shown, not a lecture. The UI drives timing; every transition here is host-tested.
 */
final class PairingCardPolicy {
    static final int HIDDEN=0;    // no card — dormancy is the entire resting UX (state A)
    static final int WAITING=1;   // diorama up, Allow pulsing, honest 30 s ring (state B)
    static final int SUCCESS=2;   // sage flip; auto-dismiss ~1 s; run the pending action (state C)
    static final int FAILED=3;    // ring completed empty / denied: grey diorama + retry (state D)

    /** The honest budget: the ring sweeps this long before the card admits defeat. */
    static final long ALLOW_WINDOW_MS=30000;
    /** How long the sage checkmark lingers before the card dismisses itself. */
    static final long SUCCESS_DISMISS_MS=1000;
    private PairingCardPolicy(){}

    /**
     * A tap landed on a token-gated control. PAIRED runs the action directly (no card);
     * an unreachable TV routes to the wake affordance instead of a modal (state E);
     * otherwise the card rises — pairNow() has already put the Allow dialog on the TV.
     */
    static int onGatedTap(boolean paired,boolean tvReachable){
        if(paired)return HIDDEN;
        if(!tvReachable)return HIDDEN;
        return WAITING;
    }

    /** State E companion: the tap should pulse the hero chip (wake first) instead of raising the card. */
    static boolean pointsAtHero(boolean paired,boolean tvReachable){return !paired&&!tvReachable;}

    /** The action itself runs immediately only when already paired. */
    static boolean runsImmediately(boolean paired){return paired;}

    /**
     * A {@link TvPairingPolicy} transition arrived while the card is up. PAIRED flips to
     * SUCCESS from any visible state. NEEDS_PAIRING / CONNECTING keep WAITING (the dialog may
     * still be on screen — denial is indistinguishable from patience until the ring runs out).
     * ERROR (paired-but-unreachable can't happen here; connect gave up) fails the wait.
     */
    static int onPairingState(int card,int pairingState){
        if(card==HIDDEN)return HIDDEN;
        if(pairingState==TvPairingPolicy.PAIRED)return SUCCESS;
        if(card==WAITING&&pairingState==TvPairingPolicy.ERROR)return FAILED;
        return card;
    }

    /** The 30 s ring completed with no grant. */
    static int onRingExpired(int card){return card==WAITING?FAILED:card;}

    /** The ↻ on the failed card: back to state B, verbatim. */
    static int onRetry(int card){return card==FAILED?WAITING:card;}

    /** Swipe-down/scrim dismiss is memoryless — the next dormant tap shows the card again identically. */
    static int onDismiss(int card){return card==SUCCESS?card:HIDDEN;}

    /** The triggering action auto-completes exactly on the WAITING → SUCCESS edge (state C). */
    static boolean runsPendingAction(int from,int to){return from!=SUCCESS&&to==SUCCESS;}

    /** The app-wide simultaneous un-dim fires on the same edge. */
    static boolean unDimsEverything(int from,int to){return runsPendingAction(from,to);}

    static String name(int card){
        switch(card){
            case HIDDEN:return "hidden";
            case WAITING:return "waiting";
            case SUCCESS:return "success";
            case FAILED:return "failed";
            default:return "unknown";
        }
    }
}
