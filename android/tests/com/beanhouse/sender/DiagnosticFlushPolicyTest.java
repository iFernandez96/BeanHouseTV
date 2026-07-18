package com.beanhouse.sender;

public final class DiagnosticFlushPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(DiagnosticFlushPolicy.retryDelayMs(1)==30_000L,"first failure waits 30 seconds");
        check(DiagnosticFlushPolicy.retryDelayMs(2)==60_000L,"second failure doubles delay");
        check(DiagnosticFlushPolicy.retryDelayMs(5)==480_000L,"backoff grows exponentially");
        check(DiagnosticFlushPolicy.retryDelayMs(20)==600_000L,"backoff is capped at ten minutes");
        check(!DiagnosticFlushPolicy.canAttempt(99,100),"attempts are gated before retry deadline");
        check(DiagnosticFlushPolicy.canAttempt(100,100),"deadline is inclusive");
        check(!DiagnosticFlushPolicy.shouldCoalesce(true,99,100),"pending flush cannot bypass a failed-attempt backoff");
        check(DiagnosticFlushPolicy.shouldCoalesce(true,100,100),"pending flush may coalesce after deadline");
        check(!DiagnosticFlushPolicy.shouldCoalesce(false,100,100),"no pending request means no coalesced flush");
        System.out.println("DiagnosticFlushPolicyTest passed: "+assertions+" assertions");
    }
}
