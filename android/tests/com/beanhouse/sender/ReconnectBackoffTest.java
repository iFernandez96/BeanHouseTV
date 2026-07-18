package com.beanhouse.sender;

public final class ReconnectBackoffTest {
    private static int assertions;
    public static void main(String[] args){
        long[] nominal={1000,2000,4000,8000,16000,32000,64000,128000,256000,300000,300000};
        for(int i=0;i<nominal.length;i++)assertEquals(nominal[i],ReconnectBackoff.delayForFailure(i+1,1));
        for(int failure=1;failure<=20;failure++){long high=ReconnectBackoff.delayForFailure(failure,1),low=ReconnectBackoff.delayForFailure(failure,0),middle=ReconnectBackoff.delayForFailure(failure,.5);check(low>=Math.round(high*ReconnectBackoff.MIN_JITTER_FACTOR),"jitter minimum");check(middle>=low&&middle<=high,"jitter middle");check(high<=ReconnectBackoff.MAX_DELAY_MS,"hard cap");}
        assertEquals(875,ReconnectBackoff.delayForFailure(1,.5));
        assertEquals(875,ReconnectBackoff.delayForFailure(1,Double.NaN));
        assertEquals(750,ReconnectBackoff.delayForFailure(1,-2));
        assertEquals(1000,ReconnectBackoff.delayForFailure(1,2));
        ReconnectBackoff backoff=new ReconnectBackoff();assertEquals(1000,backoff.nextDelay(1));assertEquals(2000,backoff.nextDelay(1));assertEquals(2,backoff.failureCount());check(!backoff.resetAfterConnection(ReconnectBackoff.STABLE_CONNECTION_MS-1),"short connection must retain failures");assertEquals(2,backoff.failureCount());check(backoff.resetAfterConnection(ReconnectBackoff.STABLE_CONNECTION_MS),"stable connection resets");assertEquals(0,backoff.failureCount());assertEquals(1000,backoff.nextDelay(1));backoff.reset();assertEquals(0,backoff.failureCount());
        for(int i=1;i<=10;i++)check(ReconnectBackoff.shouldLogFailure(i),"early failure logged");check(!ReconnectBackoff.shouldLogFailure(11),"failure 11 suppressed");check(ReconnectBackoff.shouldLogFailure(16),"power of two logged");check(!ReconnectBackoff.shouldLogFailure(17),"non-power suppressed");
        // Foreground cap (M1): bounded while foregrounded, untouched while backgrounded.
        assertEquals(ReconnectBackoff.FOREGROUND_MAX_DELAY_MS,ReconnectBackoff.capForForeground(ReconnectBackoff.MAX_DELAY_MS,true));
        assertEquals(ReconnectBackoff.MAX_DELAY_MS,ReconnectBackoff.capForForeground(ReconnectBackoff.MAX_DELAY_MS,false));
        assertEquals(1000,ReconnectBackoff.capForForeground(1000,true));
        check(ReconnectBackoff.FOREGROUND_MAX_DELAY_MS<ReconnectBackoff.MAX_DELAY_MS,"foreground cap is the tighter bound");
        System.out.println("ReconnectBackoffTest passed: "+assertions+" assertions");
    }
    private static void assertEquals(long expected,long actual){assertions++;if(expected!=actual)throw new AssertionError("expected="+expected+" actual="+actual);}
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
}
