package com.beanhouse.sender;

public final class RetryHistoryPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(RetryHistoryPolicy.firstReadable(new boolean[]{true,true},new boolean[]{true,true},new boolean[]{false,true})==1,"stale newest failure does not mask an older readable retry");
        check(RetryHistoryPolicy.firstReadable(new boolean[]{true,true},new boolean[]{false,true},new boolean[]{true,true})==1,"non-retryable rows are skipped");
        check(RetryHistoryPolicy.firstReadable(new boolean[]{false,true},new boolean[]{true,true},new boolean[]{true,true})==1,"newer retryable non-failure rows cannot disagree with the retry UI");
        check(RetryHistoryPolicy.firstReadable(new boolean[]{true},new boolean[]{true},new boolean[]{false})==-1,"no readable retry reports unavailable");
        System.out.println("RetryHistoryPolicyTest passed: "+assertions+" assertions");
    }
}
