package com.beanhouse.sender;

public final class VolumeRailPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Costume ladder (design-revision §3.3): numbers mean we know; chevrons mean we're nudging.
        check(VolumeRailPolicy.costume(true,true,true,true)==VolumeRailPolicy.LIVE,"green + read-back = live");
        check(VolumeRailPolicy.costume(true,true,false,false)==VolumeRailPolicy.LIVE,"live needs neither reachability nor pairing (app plane)");
        check(VolumeRailPolicy.costume(true,false,true,true)==VolumeRailPolicy.RELATIVE,"green without read-back nudges via paired keys");
        check(VolumeRailPolicy.costume(true,false,true,false)==VolumeRailPolicy.DORMANT,"green without read-back, unpaired = dormant");
        check(VolumeRailPolicy.costume(true,false,false,true)==VolumeRailPolicy.DORMANT,"green without read-back, off-LAN TV plane = dormant");
        check(VolumeRailPolicy.costume(false,false,true,true)==VolumeRailPolicy.RELATIVE,"amber paired = chevrons");
        check(VolumeRailPolicy.costume(false,false,true,false)==VolumeRailPolicy.DORMANT,"amber unpaired = dormant");
        check(VolumeRailPolicy.costume(false,false,false,true)==VolumeRailPolicy.HIDDEN,"asleep = hidden");
        check(VolumeRailPolicy.costume(false,true,false,false)==VolumeRailPolicy.HIDDEN,"stale read-back without app WS never claims live");

        // Relative drag mapping: 1 level per 8 dp, clamped 0..100; a landing thumb moves nothing.
        check(VolumeRailPolicy.dragLevel(50,0f,1f)==50,"no travel, no change");
        check(VolumeRailPolicy.dragLevel(50,8f,1f)==51,"8 dp up = +1");
        check(VolumeRailPolicy.dragLevel(50,-24f,1f)==47,"24 dp down = -3");
        check(VolumeRailPolicy.dragLevel(50,16f,2f)==51,"density scales px to dp");
        check(VolumeRailPolicy.dragLevel(99,80f,1f)==100,"clamps at 100");
        check(VolumeRailPolicy.dragLevel(1,-80f,1f)==0,"clamps at 0");
        check(VolumeRailPolicy.dragLevel(50,8f,0f)==51,"bad density falls back sane");
        check(VolumeRailPolicy.clamp(-5)==0&&VolumeRailPolicy.clamp(140)==100&&VolumeRailPolicy.clamp(62)==62,"clamp bounds");

        // Coalescing: one absolute set per 75 ms window, last writer wins.
        check(!VolumeRailPolicy.shouldSend(1074,1000),"inside the window holds");
        check(VolumeRailPolicy.shouldSend(1075,1000),"window edge sends");
        check(VolumeRailPolicy.shouldSend(5000,1000),"stale marker always sends");

        // Tap zones: top half +1, bottom half -1.
        check(VolumeRailPolicy.tapStep(10f,200f)==1,"top tap steps up");
        check(VolumeRailPolicy.tapStep(150f,200f)==-1,"bottom tap steps down");
        check(VolumeRailPolicy.tapStep(100f,200f)==-1,"midline belongs to down (deterministic)");

        // Honesty contract: display truth at rest, optimistic under the thumb, visible snap on drift.
        check(VolumeRailPolicy.displayLevel(true,70,62)==70,"drag shows the optimistic level");
        check(VolumeRailPolicy.displayLevel(false,70,62)==62,"rest shows confirmed truth");
        check(!VolumeRailPolicy.drifted(64,62),"2 levels of drift is silent reconcile");
        check(VolumeRailPolicy.drifted(65,62),"3 levels of drift snaps");
        check(VolumeRailPolicy.drifted(10,62),"gross drift snaps");

        // VolumeState value semantics (the telemetry mirror the rail renders).
        check(!VolumeState.UNKNOWN.known(),"UNKNOWN is not known");
        check(new VolumeState(62,false).known(),"level 62 is known");
        check(new VolumeState(-3,false).level==-1,"negative levels normalize to unknown");
        check(new VolumeState(140,false).level==100,"overrange clamps to 100");
        check(new VolumeState(0,true).known(),"level 0 muted is still a known level (mute is a veil, not zero)");

        // Stable diagnostic names.
        check("live".equals(VolumeRailPolicy.name(VolumeRailPolicy.LIVE)),"live name");
        check("relative".equals(VolumeRailPolicy.name(VolumeRailPolicy.RELATIVE)),"relative name");
        check("dormant".equals(VolumeRailPolicy.name(VolumeRailPolicy.DORMANT)),"dormant name");
        check("hidden".equals(VolumeRailPolicy.name(VolumeRailPolicy.HIDDEN)),"hidden name");
        check("unknown".equals(VolumeRailPolicy.name(9)),"unknown name");

        System.out.println("VolumeRailPolicyTest passed: "+assertions+" assertions");
    }
}
