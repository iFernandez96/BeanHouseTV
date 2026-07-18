package com.beanhouse.sender;

public final class ScrubberMathTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Drag release → seek-to target.
        check(ScrubberMath.targetMs(0,1000,5400000)==0,"drag to start seeks to 0");
        check(ScrubberMath.targetMs(1000,1000,5400000)==5400000,"drag to end seeks to duration");
        check(ScrubberMath.targetMs(500,1000,5400000)==2700000,"midpoint drag seeks to half");
        check(ScrubberMath.targetMs(-5,1000,5400000)==0,"underflow progress clamps to 0");
        check(ScrubberMath.targetMs(2000,1000,5400000)==5400000,"overflow progress clamps to duration");
        check(ScrubberMath.targetMs(500,1000,0)==0,"unknown duration never seeks past 0");
        check(ScrubberMath.targetMs(500,0,5400000)==0,"degenerate max is safe");

        // Position → progress round-trips within one step.
        int p=ScrubberMath.progressFor(2700000,5400000,1000);
        check(p==500,"half position renders at half progress");
        check(ScrubberMath.progressFor(-10,5400000,1000)==0,"negative position clamps");
        check(ScrubberMath.progressFor(6000000,5400000,1000)==1000,"past-end position clamps to full");
        check(ScrubberMath.progressFor(1234,0,1000)==0,"unknown duration renders empty");
        long roundTrip=ScrubberMath.targetMs(ScrubberMath.progressFor(748000,5400000,1000),1000,5400000);
        check(Math.abs(roundTrip-748000)<=5400000/1000,"progress↔position round-trip stays within one step");

        // Drift-snap rule: silent re-sync at ≤2 s, snap beyond.
        check(!ScrubberMath.driftExceeds(10000,10000),"no drift, no snap");
        check(!ScrubberMath.driftExceeds(10000,12000),"2 s drift re-syncs silently");
        check(ScrubberMath.driftExceeds(10000,12001),"beyond 2 s snaps");
        check(ScrubberMath.driftExceeds(12001,10000),"drift is symmetric");

        // Tabular timestamps.
        check("0:00".equals(ScrubberMath.formatTime(0)),"zero renders 0:00");
        check("0:00".equals(ScrubberMath.formatTime(-500)),"negative renders 0:00");
        check("41:23".equals(ScrubberMath.formatTime(2483000)),"minutes render m:ss");
        check("1:23:07".equals(ScrubberMath.formatTime(4987000)),"hours render h:mm:ss");

        System.out.println("ScrubberMathTest passed: "+assertions+" assertions");
    }
}
