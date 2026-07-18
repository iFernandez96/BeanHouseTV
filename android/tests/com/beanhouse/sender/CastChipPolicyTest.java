package com.beanhouse.sender;

public final class CastChipPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static void checkEquals(Object expected,Object actual,String message){check(expected.equals(actual),message+" (expected "+expected+", got "+actual+")");}

    public static void main(String[] args){
        // -------- state precedence --------
        // Open sheet hides everything, even during a delivery or a flash.
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(true,false,false,true,false,false,false,false,true),"open sheet hides the dock");
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(true,false,false,false,false,false,true,false,false),"open sheet hides a done flash");
        // Terminal flashes outrank live states.
        checkEquals(CastChipPolicy.DONE,CastChipPolicy.state(false,false,false,false,false,false,true,false,true),"done flash outranks now-playing");
        checkEquals(CastChipPolicy.FAILED,CastChipPolicy.state(false,false,false,false,false,false,false,true,true),"failed flash outranks now-playing");
        checkEquals(CastChipPolicy.DONE,CastChipPolicy.state(false,false,false,false,false,false,true,true,false),"done outranks failed when both linger");
        // Active transfer costumes.
        checkEquals(CastChipPolicy.DELIVERING,CastChipPolicy.state(false,false,false,true,false,false,false,false,false),"active unpaused unprepared transfer delivers");
        checkEquals(CastChipPolicy.PREPARING,CastChipPolicy.state(false,false,false,true,true,false,false,false,false),"preparing transfer shows preparing");
        checkEquals(CastChipPolicy.PAUSED,CastChipPolicy.state(false,false,false,true,true,true,false,false,false),"paused outranks preparing");
        // Transfer outranks now-playing.
        checkEquals(CastChipPolicy.DELIVERING,CastChipPolicy.state(false,false,false,true,false,false,false,false,true),"transfer outranks now-playing");
        // Cast surface suppresses the transfer costume (it has the full progress region)...
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(false,true,false,true,false,false,false,false,false),"cast surface suppresses the transfer chip");
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(false,true,false,false,false,false,true,false,false),"cast surface suppresses the done flash");
        // ...but still mirrors now-playing there.
        checkEquals(CastChipPolicy.NOW_PLAYING,CastChipPolicy.state(false,true,false,true,false,false,false,false,true),"cast surface still mirrors now-playing");
        // Now-playing mirror never docks on its own tab.
        checkEquals(CastChipPolicy.NOW_PLAYING,CastChipPolicy.state(false,false,false,false,false,false,false,false,true),"idle app with playback shows the mirror chip");
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(false,false,true,false,false,false,false,false,true),"BeanHouse tab hides the mirror chip");
        checkEquals(CastChipPolicy.HIDDEN,CastChipPolicy.state(false,false,false,false,false,false,false,false,false),"nothing playing, nothing sending: hidden");

        // -------- transfer costume classification --------
        check(CastChipPolicy.transferCostume(CastChipPolicy.PREPARING)&&CastChipPolicy.transferCostume(CastChipPolicy.DELIVERING)&&CastChipPolicy.transferCostume(CastChipPolicy.PAUSED)&&CastChipPolicy.transferCostume(CastChipPolicy.DONE)&&CastChipPolicy.transferCostume(CastChipPolicy.FAILED),"all transfer states use the transfer costume");
        check(!CastChipPolicy.transferCostume(CastChipPolicy.HIDDEN)&&!CastChipPolicy.transferCostume(CastChipPolicy.NOW_PLAYING),"hidden and mirror states are not transfer costumes");

        // -------- terminal transition classification --------
        checkEquals(CastChipPolicy.TERMINAL_DONE,CastChipPolicy.terminal(true,false,"Delivered safely to BeanHouse TV"),"delivered classifies as done");
        checkEquals(CastChipPolicy.TERMINAL_FAILED,CastChipPolicy.terminal(true,false,"BeanHouse TV did not answer the delivery request. Tap Retry."),"tap-retry classifies as failed");
        checkEquals(CastChipPolicy.TERMINAL_FAILED,CastChipPolicy.terminal(true,false,"House Courier could not read this film from phone storage. Tap Retry."),"could-not classifies as failed");
        checkEquals(CastChipPolicy.TERMINAL_NONE,CastChipPolicy.terminal(true,false,"Delivery canceled. Tap Retry."),"user cancellation flashes nothing");
        checkEquals(CastChipPolicy.TERMINAL_NONE,CastChipPolicy.terminal(true,true,"Delivered safely to BeanHouse TV"),"still-active transition is not terminal");
        checkEquals(CastChipPolicy.TERMINAL_NONE,CastChipPolicy.terminal(false,false,"Delivered safely to BeanHouse TV"),"already-idle status is not a new terminal");
        checkEquals(CastChipPolicy.TERMINAL_NONE,CastChipPolicy.terminal(true,false,null),"null message is safe");
        checkEquals(CastChipPolicy.TERMINAL_NONE,CastChipPolicy.terminal(true,false,"Fresh delivery attempt ready."),"neutral idle copy flashes nothing");

        // -------- labels --------
        checkEquals("↑ Dune · 42% · 12 min",CastChipPolicy.label(CastChipPolicy.DELIVERING,"Dune",42,700),"delivering label matches the blueprint grammar");
        checkEquals("↑ Dune · 42%",CastChipPolicy.label(CastChipPolicy.DELIVERING,"Dune",42,0),"unknown ETA is omitted, not zero");
        checkEquals("↑ Dune · preparing…",CastChipPolicy.label(CastChipPolicy.PREPARING,"Dune",0,0),"preparing label");
        checkEquals("↑ Dune · paused",CastChipPolicy.label(CastChipPolicy.PAUSED,"Dune",42,700),"paused label ignores stale percent");
        checkEquals("✓ Delivered · Dune",CastChipPolicy.label(CastChipPolicy.DONE,"Dune",100,0),"done label");
        checkEquals("✕ Dune failed · tap for details",CastChipPolicy.label(CastChipPolicy.FAILED,"Dune",13,0),"failed label");
        checkEquals("↑ Delivery · 42%",CastChipPolicy.label(CastChipPolicy.DELIVERING,"  ",42,0),"blank names fall back to a neutral title");
        checkEquals("",CastChipPolicy.label(CastChipPolicy.NOW_PLAYING,"Dune",42,0),"non-transfer states have no transfer label");
        checkEquals("↑ Dune · 100%",CastChipPolicy.label(CastChipPolicy.DELIVERING,"Dune",240,0),"percent clamps high");
        checkEquals("↑ Dune · 0%",CastChipPolicy.label(CastChipPolicy.DELIVERING,"Dune",-4,0),"percent clamps low");

        // -------- eta formatting --------
        checkEquals("",CastChipPolicy.etaLabel(0),"zero eta renders empty");
        checkEquals("45 s",CastChipPolicy.etaLabel(45),"seconds under a minute");
        checkEquals("1 min",CastChipPolicy.etaLabel(60),"exactly a minute");
        checkEquals("12 min",CastChipPolicy.etaLabel(700),"round up to whole minutes");
        checkEquals("2 h ",CastChipPolicy.etaLabel(7200),"whole hours drop the minute part");
        checkEquals("1 h 30 min",CastChipPolicy.etaLabel(5400),"mixed hours and minutes");

        // -------- progress underline --------
        checkEquals(0,CastChipPolicy.progressPermille(50,0),"unknown total yields empty underline");
        checkEquals(500,CastChipPolicy.progressPermille(50,100),"midpoint");
        checkEquals(1000,CastChipPolicy.progressPermille(200,100),"overrun clamps to full");
        checkEquals(0,CastChipPolicy.progressPermille(-5,100),"negative received clamps to empty");
        checkEquals(2000L,CastChipPolicy.DONE_FLASH_MS,"done flash dwell is the designed 2 s");

        System.out.println("CastChipPolicyTest passed: "+assertions+" assertions");
    }
}
