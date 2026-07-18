package com.beanhouse.sender;

public final class PairingCardPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // State A: dormancy is the whole resting UX — a paired tap never raises a card.
        check(PairingCardPolicy.onGatedTap(true,true)==PairingCardPolicy.HIDDEN,"paired tap runs the action, no card");
        check(PairingCardPolicy.runsImmediately(true),"paired runs immediately");
        check(!PairingCardPolicy.runsImmediately(false),"unpaired defers the action");

        // State B: unpaired tap on a reachable TV raises the diorama (Allow dialog is already up).
        check(PairingCardPolicy.onGatedTap(false,true)==PairingCardPolicy.WAITING,"unpaired reachable tap = WAITING");

        // State E: TV asleep — no card, the tap points at the hero's wake face instead.
        check(PairingCardPolicy.onGatedTap(false,false)==PairingCardPolicy.HIDDEN,"asleep tap raises no card");
        check(PairingCardPolicy.pointsAtHero(false,false),"asleep tap pulses the hero");
        check(!PairingCardPolicy.pointsAtHero(false,true),"reachable tap does not pulse the hero");
        check(!PairingCardPolicy.pointsAtHero(true,false),"paired never points at the hero");

        // State C: Allow pressed — PAIRED lands, card flips to SUCCESS from WAITING or FAILED.
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.WAITING,TvPairingPolicy.PAIRED)==PairingCardPolicy.SUCCESS,"WAITING + PAIRED = SUCCESS");
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.FAILED,TvPairingPolicy.PAIRED)==PairingCardPolicy.SUCCESS,"late Allow after a timeout still succeeds");
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.HIDDEN,TvPairingPolicy.PAIRED)==PairingCardPolicy.HIDDEN,"no card, no flip");

        // Patience: NEEDS_PAIRING / CONNECTING while the dialog is up keep the ring sweeping.
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.WAITING,TvPairingPolicy.NEEDS_PAIRING)==PairingCardPolicy.WAITING,"dialog still up keeps WAITING");
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.WAITING,TvPairingPolicy.CONNECTING)==PairingCardPolicy.WAITING,"reconnect keeps WAITING");
        check(PairingCardPolicy.onPairingState(PairingCardPolicy.WAITING,TvPairingPolicy.ERROR)==PairingCardPolicy.FAILED,"channel gave up = FAILED");

        // State D: the honest 30 s ring runs out.
        check(PairingCardPolicy.onRingExpired(PairingCardPolicy.WAITING)==PairingCardPolicy.FAILED,"expired ring fails the wait");
        check(PairingCardPolicy.onRingExpired(PairingCardPolicy.SUCCESS)==PairingCardPolicy.SUCCESS,"a stale timer cannot fail a success");
        check(PairingCardPolicy.onRingExpired(PairingCardPolicy.HIDDEN)==PairingCardPolicy.HIDDEN,"a stale timer cannot resurrect a card");

        // Retry: back to state B verbatim.
        check(PairingCardPolicy.onRetry(PairingCardPolicy.FAILED)==PairingCardPolicy.WAITING,"retry re-waits");
        check(PairingCardPolicy.onRetry(PairingCardPolicy.WAITING)==PairingCardPolicy.WAITING,"retry is a no-op mid-wait");

        // Dismiss is memoryless; a success dismisses on its own schedule.
        check(PairingCardPolicy.onDismiss(PairingCardPolicy.WAITING)==PairingCardPolicy.HIDDEN,"swipe-down hides");
        check(PairingCardPolicy.onDismiss(PairingCardPolicy.FAILED)==PairingCardPolicy.HIDDEN,"failed card dismisses");
        check(PairingCardPolicy.onDismiss(PairingCardPolicy.SUCCESS)==PairingCardPolicy.SUCCESS,"success owns its own dismissal");

        // The two success edges fire exactly once, together: pending action + app-wide un-dim.
        check(PairingCardPolicy.runsPendingAction(PairingCardPolicy.WAITING,PairingCardPolicy.SUCCESS),"WAITING->SUCCESS runs the trigger");
        check(PairingCardPolicy.runsPendingAction(PairingCardPolicy.FAILED,PairingCardPolicy.SUCCESS),"late-Allow success still completes the intent");
        check(!PairingCardPolicy.runsPendingAction(PairingCardPolicy.SUCCESS,PairingCardPolicy.SUCCESS),"a repeated SUCCESS does not double-fire");
        check(!PairingCardPolicy.runsPendingAction(PairingCardPolicy.WAITING,PairingCardPolicy.FAILED),"failure never runs the action");
        check(PairingCardPolicy.unDimsEverything(PairingCardPolicy.WAITING,PairingCardPolicy.SUCCESS),"un-dim rides the same edge");

        // Budgets are the design's numbers.
        check(PairingCardPolicy.ALLOW_WINDOW_MS==30000,"30 s honest ring");
        check(PairingCardPolicy.SUCCESS_DISMISS_MS==1000,"~1 s success linger");

        // Stable diagnostic names.
        check("hidden".equals(PairingCardPolicy.name(PairingCardPolicy.HIDDEN)),"hidden name");
        check("waiting".equals(PairingCardPolicy.name(PairingCardPolicy.WAITING)),"waiting name");
        check("success".equals(PairingCardPolicy.name(PairingCardPolicy.SUCCESS)),"success name");
        check("failed".equals(PairingCardPolicy.name(PairingCardPolicy.FAILED)),"failed name");
        check("unknown".equals(PairingCardPolicy.name(7)),"unknown name");

        System.out.println("PairingCardPolicyTest passed: "+assertions+" assertions");
    }
}
