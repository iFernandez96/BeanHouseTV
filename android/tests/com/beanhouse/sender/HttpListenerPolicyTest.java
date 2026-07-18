package com.beanhouse.sender;

public final class HttpListenerPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(HttpListenerPolicy.retryDelayMs(1)==250,"first listener retry is prompt");
        check(HttpListenerPolicy.retryDelayMs(2)==500,"listener retry backs off");
        check(HttpListenerPolicy.retryDelayMs(99)==5000,"listener retry is bounded");
        check(!HttpListenerPolicy.sourceAvailable(true,false,true,true),"unhealthy listener is not advertised available");
        check(!HttpListenerPolicy.sourceAvailable(true,true,false,true),"unreadable source tree is not advertised available");
        check(!HttpListenerPolicy.sourceAvailable(true,true,true,false),"missing serving route is not advertised available");
        check(HttpListenerPolicy.sourceAvailable(true,true,true,true),"healthy listener with a readable folder and route is available");
        check(!HttpListenerPolicy.canOfferOriginal(false,true,false),"original offer requires phone listener");
        check(!HttpListenerPolicy.canOfferOriginal(true,false,false),"original offer requires an active serving route");
        check(HttpListenerPolicy.canOfferOriginal(true,true,false),"healthy routed listener can offer the original");
        check(HttpListenerPolicy.canOfferOriginal(false,false,true),"prepared computer output does not require phone serving");
        check(!HttpListenerPolicy.canStartPreparation(true,false),"desktop preparation cannot fetch a loopback-only source");
        check(HttpListenerPolicy.canStartPreparation(true,true),"desktop preparation can fetch a routed source");
        System.out.println("HttpListenerPolicyTest passed: "+assertions+" assertions");
    }
}
