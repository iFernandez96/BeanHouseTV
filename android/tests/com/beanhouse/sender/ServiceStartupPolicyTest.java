package com.beanhouse.sender;

public final class ServiceStartupPolicyTest {
    private static int assertions;
    public static void main(String[] args){
        for(int api:new int[]{23,25,26,31,33,34,35,36}){
            check(ServiceStartupPolicy.modeForApi(api)==ServiceStartupPolicy.Mode.START_SERVICE);
            check("startService".equals(ServiceStartupPolicy.contextMethodForApi(api)));
        }
        check(ServiceStartupPolicy.bindingCanRecover(true));
        check(!ServiceStartupPolicy.bindingCanRecover(false));
        for(int mask=0;mask<32;mask++){
            boolean active=(mask&1)!=0,preparing=(mask&2)!=0,paused=(mask&4)!=0,recoverable=(mask&8)!=0,shared=(mask&16)!=0;
            ServiceStartupPolicy.Decision actual=ServiceStartupPolicy.evaluate(active,preparing,paused,recoverable,shared);
            ServiceStartupPolicy.Reason expected=expected(active,preparing,paused,recoverable,shared);
            check(actual.reason==expected);
            check(actual.foreground==(expected!=ServiceStartupPolicy.Reason.IDLE));
            check(actual.keepStarted==actual.foreground);
            check(actual.restart==(actual.foreground?ServiceStartupPolicy.Restart.STICKY:ServiceStartupPolicy.Restart.NOT_STICKY));
        }
        check(ServiceStartupPolicy.evaluate(true,false,true,false,false).reason==ServiceStartupPolicy.Reason.IDLE);
        check(ServiceStartupPolicy.evaluate(true,false,true,false,true).reason==ServiceStartupPolicy.Reason.SHARED_LIBRARY);
        System.out.println("ServiceStartupPolicyTest passed: "+assertions+" assertions");
    }
    private static ServiceStartupPolicy.Reason expected(boolean active,boolean preparing,boolean paused,boolean recoverable,boolean shared){
        if(preparing)return ServiceStartupPolicy.Reason.PREPARING;
        if(paused&&recoverable)return ServiceStartupPolicy.Reason.PAUSED_RECOVERABLE;
        if(active&&!paused)return ServiceStartupPolicy.Reason.ACTIVE_TRANSFER;
        if(shared)return ServiceStartupPolicy.Reason.SHARED_LIBRARY;
        return ServiceStartupPolicy.Reason.IDLE;
    }
    private static void check(boolean value){assertions++;if(!value)throw new AssertionError();}
}
