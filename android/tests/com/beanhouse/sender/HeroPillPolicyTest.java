package com.beanhouse.sender;

public final class HeroPillPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // The four resting faces (ux-interaction §2.3 table, revision §5.1).
        check(HeroPillPolicy.face(false,false,false,false,false)==HeroPillPolicy.WAKE,"asleep TV wears the wake face");
        check(HeroPillPolicy.face(true,false,false,false,false)==HeroPillPolicy.LAUNCH,"TV on another context offers launch");
        check(HeroPillPolicy.face(true,true,false,false,false)==HeroPillPolicy.CONNECTED,"BeanHouse foreground collapses to the check chip");
        check(HeroPillPolicy.face(false,false,true,false,false)==HeroPillPolicy.CONNECTED,"app WS live is connected even before a TV-plane probe");
        check(HeroPillPolicy.face(true,false,true,false,false)==HeroPillPolicy.LAUNCH,"a stale hello behind YouTube offers launch back, not a false check");

        // The macro in flight.
        check(HeroPillPolicy.face(false,false,false,true,false)==HeroPillPolicy.LAUNCHING,"WoL in flight morphs to launching");
        check(HeroPillPolicy.face(true,false,false,true,false)==HeroPillPolicy.LAUNCHING,"launch poll in flight morphs to launching");
        check(HeroPillPolicy.face(true,true,false,true,false)==HeroPillPolicy.CONNECTED,"confirmed truth outranks a stale spinner");
        check(HeroPillPolicy.face(false,false,true,true,false)==HeroPillPolicy.CONNECTED,"app WS handshake resolves the macro visually");

        // Failure face + retry.
        check(HeroPillPolicy.face(true,false,false,false,true)==HeroPillPolicy.FAILED,"a failed macro wears the retry face");
        check(HeroPillPolicy.face(false,false,false,false,true)==HeroPillPolicy.FAILED,"wake timeout wears the retry face");
        check(HeroPillPolicy.face(true,true,false,false,true)==HeroPillPolicy.CONNECTED,"success clears a stale failure");
        check(HeroPillPolicy.face(false,false,false,true,true)==HeroPillPolicy.LAUNCHING,"a retry in flight shows progress, not the old error");

        // In-flight resolution edges (never-stuck invariant).
        check(HeroPillPolicy.resolvesInFlight(true,true,false,false),"visible resolves");
        check(HeroPillPolicy.resolvesInFlight(false,false,true,false),"app WS resolves off-LAN (tailscale green)");
        check(!HeroPillPolicy.resolvesInFlight(true,false,true,false),"a lingering hello behind a native app does not resolve a launch-back early");
        check(HeroPillPolicy.resolvesInFlight(true,false,false,true),"an error resolves");
        check(!HeroPillPolicy.resolvesInFlight(true,false,false,false),"silence keeps the macro pending until its timeout");
        check(HeroPillPolicy.IN_FLIGHT_TIMEOUT_MS>=12000+5000,"UI deadline outlasts TvController.WAKE_TIMEOUT_MS (12 s) + the launch poll (5 s)");

        // Tap behavior: one action everywhere; the check chip is inert.
        check(HeroPillPolicy.tapLaunches(HeroPillPolicy.WAKE),"wake taps launch");
        check(HeroPillPolicy.tapLaunches(HeroPillPolicy.LAUNCH),"launch taps launch");
        check(HeroPillPolicy.tapLaunches(HeroPillPolicy.FAILED),"retry taps launch");
        check(HeroPillPolicy.tapLaunches(HeroPillPolicy.LAUNCHING),"an impatient tap re-runs the idempotent macro");
        check(!HeroPillPolicy.tapLaunches(HeroPillPolicy.CONNECTED),"the check chip is a chip, not a button");

        // Stable diagnostic names.
        check("wake".equals(HeroPillPolicy.name(HeroPillPolicy.WAKE)),"wake name");
        check("launch".equals(HeroPillPolicy.name(HeroPillPolicy.LAUNCH)),"launch name");
        check("launching".equals(HeroPillPolicy.name(HeroPillPolicy.LAUNCHING)),"launching name");
        check("connected".equals(HeroPillPolicy.name(HeroPillPolicy.CONNECTED)),"connected name");
        check("failed".equals(HeroPillPolicy.name(HeroPillPolicy.FAILED)),"failed name");
        check("unknown".equals(HeroPillPolicy.name(11)),"unknown name");

        System.out.println("HeroPillPolicyTest passed: "+assertions+" assertions");
    }
}
