package com.beanhouse.sender;

public final class HttpRequestFailurePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(HttpRequestFailurePolicy.action(true,false,false,true)==HttpRequestFailurePolicy.Action.REQUEST_LOCAL,"receiver disconnect is request local");
        check(HttpRequestFailurePolicy.action(true,false,true,false)==HttpRequestFailurePolicy.Action.REQUEST_LOCAL,"pause interruption is request local");
        check(HttpRequestFailurePolicy.action(true,false,false,false)==HttpRequestFailurePolicy.Action.TERMINAL_TRANSFER,"phone storage failure remains terminal");
        check(HttpRequestFailurePolicy.action(false,false,false,true)==HttpRequestFailurePolicy.Action.NON_TRANSFER,"malformed unrelated request cannot fail transfer");
        check(HttpRequestFailurePolicy.action(false,true,false,false)==HttpRequestFailurePolicy.Action.NON_TRANSFER,"source request failure cannot fail delivery");
        check(!HttpRequestFailurePolicy.countsAsFailure(true,true),"superseded source fetch disconnect is expected cancellation");
        check(HttpRequestFailurePolicy.countsAsFailure(true,false),"real source exception remains a failure");
        System.out.println("HttpRequestFailurePolicyTest passed: "+assertions+" assertions");
    }
}
