package com.beanhouse.sender;

public final class ReconnectBackoff {
    public static final long INITIAL_DELAY_MS=1000;
    public static final long MAX_DELAY_MS=5*60*1000;
    /** Foreground cap (cycle 7 M1): a foregrounded app never sits out a long backoff, nudge or no nudge. */
    public static final long FOREGROUND_MAX_DELAY_MS=15*1000;
    public static final long STABLE_CONNECTION_MS=30*1000;
    public static final double MIN_JITTER_FACTOR=0.75;
    private int consecutiveFailures;

    public synchronized long nextDelay(double unitRandom){consecutiveFailures++;return delayForFailure(consecutiveFailures,unitRandom);}
    public synchronized int failureCount(){return consecutiveFailures;}
    public synchronized void reset(){consecutiveFailures=0;}

    /** Belt-and-suspenders bound (M1): while foregrounded the effective delay caps at 15 s. */
    public static long capForForeground(long delayMs,boolean foregrounded){
        return foregrounded?Math.min(delayMs,FOREGROUND_MAX_DELAY_MS):delayMs;
    }
    public synchronized boolean resetAfterConnection(long connectedDurationMs){if(connectedDurationMs<STABLE_CONNECTION_MS||consecutiveFailures==0)return false;reset();return true;}

    public static long delayForFailure(int failureNumber,double unitRandom){int failure=Math.max(1,failureNumber);long nominal=INITIAL_DELAY_MS;for(int i=1;i<failure&&nominal<MAX_DELAY_MS;i++)nominal=Math.min(MAX_DELAY_MS,nominal*2);double unit=Double.isNaN(unitRandom)?0.5:Math.max(0,Math.min(1,unitRandom));long delayed=Math.round(nominal*(MIN_JITTER_FACTOR+(1-MIN_JITTER_FACTOR)*unit));return Math.max(1,Math.min(MAX_DELAY_MS,delayed));}
    public static boolean shouldLogFailure(int failureNumber){return failureNumber<=10||(failureNumber>0&&(failureNumber&(failureNumber-1))==0);}
}
