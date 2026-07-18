package com.beanhouse.sender;

public final class BatchIntakePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        check(BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS==BatchInputPolicy.MAX_QUEUE_ITEMS,"intake work and authoritative queue share one maximum");
        check(BatchIntakePolicy.allowed(0,12)==12,"small intake is unchanged");
        check(BatchIntakePolicy.allowed(0,1000)==100,"huge intake bounds provider inspections");
        check(BatchIntakePolicy.rejected(0,1000)==900,"skipped raw candidates are reported");
        check(BatchIntakePolicy.allowed(95,20)==5,"pending pre-bind work consumes the same bound");
        check(BatchIntakePolicy.rejected(95,20)==15,"pending overflow is explicit");
        check(BatchIntakePolicy.allowed(100,1)==0,"full intake performs no more provider work");
        check(BatchIntakePolicy.allowed(-1,-1)==0&&BatchIntakePolicy.rejected(-1,-1)==0,"invalid counts normalize safely");
        System.out.println("BatchIntakePolicyTest passed: "+assertions+" assertions");
    }
}
