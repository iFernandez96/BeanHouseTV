package com.beanhouse.sender;

/** Host tests for {@link NowPlayingGatePolicy} — the #20 offline-UX state machine. */
public final class NowPlayingGatePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        long grace=NowPlayingGatePolicy.CONNECT_GRACE_MS;

        // (d) fully live.
        check(NowPlayingGatePolicy.state(true,true,true,999)==NowPlayingGatePolicy.LIVE,"all up is LIVE");
        // (c) peer present, hello pending.
        check(NowPlayingGatePolicy.state(true,true,false,999)==NowPlayingGatePolicy.WAITING_APP,"no hello is WAITING_APP");
        // (b) server up, no TV peer — regardless of appRemoteEnabled leftovers.
        check(NowPlayingGatePolicy.state(true,false,false,999)==NowPlayingGatePolicy.TV_OFFLINE,"no peer is TV_OFFLINE");
        check(NowPlayingGatePolicy.state(true,false,true,999)==NowPlayingGatePolicy.TV_OFFLINE,"stale enabled without peer is still TV_OFFLINE");
        // (a) vs grace: socket closed presents as Connecting inside the window, honest failure after.
        check(NowPlayingGatePolicy.state(false,false,false,0)==NowPlayingGatePolicy.CONNECTING,"t=0 is CONNECTING");
        check(NowPlayingGatePolicy.state(false,true,true,grace-1)==NowPlayingGatePolicy.CONNECTING,"inside grace is CONNECTING even with stale flags");
        check(NowPlayingGatePolicy.state(false,false,false,grace)==NowPlayingGatePolicy.SERVER_UNREACHABLE,"at grace boundary escalates to a");
        check(NowPlayingGatePolicy.state(false,false,false,grace*10)==NowPlayingGatePolicy.SERVER_UNREACHABLE,"long-closed socket is a");
        // Fail safe: a negative age (clock weirdness) must not present as an indefinite spinner.
        check(NowPlayingGatePolicy.state(false,false,false,-1)==NowPlayingGatePolicy.SERVER_UNREACHABLE,"negative age fails safe to a");

        // Affordances.
        check(NowPlayingGatePolicy.showsRetry(NowPlayingGatePolicy.SERVER_UNREACHABLE),"a shows retry");
        check(!NowPlayingGatePolicy.showsRetry(NowPlayingGatePolicy.TV_OFFLINE),"b has no retry");
        check(!NowPlayingGatePolicy.showsRetry(NowPlayingGatePolicy.CONNECTING),"grace has no retry");
        check(!NowPlayingGatePolicy.showsInfoBlock(NowPlayingGatePolicy.LIVE),"d shows the mirror");
        check(NowPlayingGatePolicy.showsInfoBlock(NowPlayingGatePolicy.WAITING_APP),"c shows the info block");
        check(NowPlayingGatePolicy.watchdogPending(NowPlayingGatePolicy.CONNECTING),"grace keeps the watchdog armed");
        check(!NowPlayingGatePolicy.watchdogPending(NowPlayingGatePolicy.LIVE),"live disarms the watchdog");

        // Log letters.
        check("a".equals(NowPlayingGatePolicy.logName(NowPlayingGatePolicy.SERVER_UNREACHABLE)),"a letter");
        check("b".equals(NowPlayingGatePolicy.logName(NowPlayingGatePolicy.TV_OFFLINE)),"b letter");
        check("c".equals(NowPlayingGatePolicy.logName(NowPlayingGatePolicy.WAITING_APP)),"c letter");
        check("d".equals(NowPlayingGatePolicy.logName(NowPlayingGatePolicy.LIVE)),"d letter");
        check("c-grace".equals(NowPlayingGatePolicy.logName(NowPlayingGatePolicy.CONNECTING)),"grace letter");
        check("unknown".equals(NowPlayingGatePolicy.logName(99)),"unknown state never blank");

        System.out.println("NowPlayingGatePolicyTest passed: "+assertions+" assertions");
    }
}
