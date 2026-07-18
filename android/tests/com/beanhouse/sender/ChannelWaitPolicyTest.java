package com.beanhouse.sender;

/** Host tests for {@link ChannelWaitPolicy} — the #22 warm fast-path + bounded cold-wait budgets. */
public final class ChannelWaitPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // L2 fast path: warm only when open AND paired.
        check(ChannelWaitPolicy.warm(true,true),"open+paired is warm");
        check(!ChannelWaitPolicy.warm(true,false),"open but unpaired is cold");
        check(!ChannelWaitPolicy.warm(false,true),"paired but closed is cold");
        check(!ChannelWaitPolicy.warm(false,false),"closed unpaired is cold");

        // L4 budgets: interactive fails fast, composed input keeps the full budget.
        check(ChannelWaitPolicy.budgetMs(true)==ChannelWaitPolicy.INTERACTIVE_WAIT_MS,"interactive budget");
        check(ChannelWaitPolicy.budgetMs(false)==ChannelWaitPolicy.FULL_WAIT_MS,"full budget");
        check(ChannelWaitPolicy.INTERACTIVE_WAIT_MS<ChannelWaitPolicy.FULL_WAIT_MS,"interactive is the shorter budget");
        check(ChannelWaitPolicy.INTERACTIVE_WAIT_MS>=500,"interactive budget still allows a quick reconnect");

        // L3 slices: bounded, positive, remainder-capped.
        check(ChannelWaitPolicy.nextSliceMs(10_000)==ChannelWaitPolicy.WAIT_SLICE_MS,"long remainder uses the slice");
        check(ChannelWaitPolicy.nextSliceMs(10)==10,"short remainder is capped");
        check(ChannelWaitPolicy.nextSliceMs(0)==0,"zero remainder ends the wait");
        check(ChannelWaitPolicy.nextSliceMs(-5)==0,"negative remainder ends the wait");
        check(ChannelWaitPolicy.WAIT_SLICE_MS<=50,"slice keeps the revocation bail responsive");

        System.out.println("ChannelWaitPolicyTest passed: "+assertions+" assertions");
    }
}
