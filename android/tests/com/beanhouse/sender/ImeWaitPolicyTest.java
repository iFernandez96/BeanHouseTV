package com.beanhouse.sender;

/** Host tests for {@link ImeWaitPolicy} (hack-audit 02 F5 / 04 F7 — de-hacking the 1200 ms settle). */
public final class ImeWaitPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Budget is a bounded, non-trivial timeout that exceeds the legacy fixed settle.
        check(ImeWaitPolicy.timeoutMs()==ImeWaitPolicy.FOCUS_TIMEOUT_MS,"timeout exposes the focus budget");
        check(ImeWaitPolicy.FOCUS_TIMEOUT_MS>ImeWaitPolicy.FALLBACK_SETTLE_MS,"focus budget exceeds the fixed settle");

        // Slice never exceeds the remaining budget nor the cap, and clamps at/below zero.
        check(ImeWaitPolicy.nextSliceMs(10)==10,"slice tracks a small remaining budget");
        check(ImeWaitPolicy.nextSliceMs(5000)==ImeWaitPolicy.WAIT_SLICE_MS,"slice is capped");
        check(ImeWaitPolicy.nextSliceMs(0)==0,"no slice at zero remaining");
        check(ImeWaitPolicy.nextSliceMs(-5)==0,"no slice past deadline");

        // Fallback settle is measured from launch: full settle up front, then decays to zero, never negative.
        check(ImeWaitPolicy.fallbackSleepMs(0)==ImeWaitPolicy.FALLBACK_SETTLE_MS,"no time elapsed → full settle");
        check(ImeWaitPolicy.fallbackSleepMs(400)==ImeWaitPolicy.FALLBACK_SETTLE_MS-400,"partial elapsed → remaining settle");
        check(ImeWaitPolicy.fallbackSleepMs(ImeWaitPolicy.FALLBACK_SETTLE_MS)==0,"settle already elapsed → no extra sleep");
        check(ImeWaitPolicy.fallbackSleepMs(5000)==0,"a long focus wait means no extra sleep (never negative)");

        System.out.println("ImeWaitPolicyTest passed: "+assertions+" assertions");
    }
}
