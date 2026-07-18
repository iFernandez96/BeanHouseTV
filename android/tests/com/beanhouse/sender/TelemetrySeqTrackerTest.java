package com.beanhouse.sender;

public final class TelemetrySeqTrackerTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        TelemetrySeqTracker t=new TelemetrySeqTracker();
        check(t.accept("now-playing",1),"first seq is accepted");
        check(t.accept("now-playing",2),"a higher seq is accepted");
        check(!t.accept("now-playing",2),"a duplicate seq is dropped");
        check(!t.accept("now-playing",1),"an out-of-order lower seq is dropped");
        check(t.accept("now-playing",412),"a jump forward is accepted");

        // Channels are independent.
        check(t.accept("screen",1),"a different channel keeps its own last seq");
        check(!t.accept("screen",1),"the second channel also drops its own duplicate");
        check(t.accept("now-playing",413),"the first channel is unaffected by the second");

        t.reset();
        check(t.accept("now-playing",1),"reset clears all channel state");

        // Cycle-7 logging spec §4: gap vs stale vs consecutive classification.
        TelemetrySeqTracker c=new TelemetrySeqTracker();
        check(c.lastSeq("health")==-1,"lastSeq is -1 before any frame");
        check(c.classify("health",7)==TelemetrySeqTracker.FRESH,"the first frame establishes the baseline as FRESH even at seq>1");
        check(c.lastSeq("health")==7,"lastSeq tracks the accepted frame");
        check(c.classify("health",8)==TelemetrySeqTracker.FRESH,"a consecutive frame is FRESH");
        check(c.classify("health",8)==TelemetrySeqTracker.STALE,"a duplicate is STALE");
        check(c.lastSeq("health")==8,"a stale frame does not move the high-water mark");
        check(c.classify("health",12)==TelemetrySeqTracker.FRESH_GAP,"a skipped range classifies as FRESH_GAP");
        check(c.lastSeq("health")==12,"a gapped frame still advances the high-water mark");
        check(c.classify("health",11)==TelemetrySeqTracker.STALE,"an out-of-order frame after a gap is STALE");
        check(c.classify("volume",1)==TelemetrySeqTracker.FRESH,"classification is per channel");
        c.reset();
        check(c.classify("health",1)==TelemetrySeqTracker.FRESH,"reset clears classification baselines");
        System.out.println("TelemetrySeqTrackerTest passed: "+assertions+" assertions");
    }
}
