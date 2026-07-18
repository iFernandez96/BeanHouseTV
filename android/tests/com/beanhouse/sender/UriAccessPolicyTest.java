package com.beanhouse.sender;

public final class UriAccessPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(UriAccessPolicy.durability(true)==UriAccessPolicy.Durability.RESTORE_SAFE,"persisted access is restore safe");
        check(UriAccessPolicy.durability(false)==UriAccessPolicy.Durability.SESSION_ONLY,"temporary access is session only");
        check(UriAccessPolicy.queueSummary(3,2,true).contains("saved automatically"),"durable queue states restart guarantee");
        String temporary=UriAccessPolicy.queueSummary(3,2,false);
        check(temporary.contains("session only")&&temporary.contains("cannot survive"),"temporary queue states its limit");
        check(!UriAccessPolicy.selectionNotice(2,false).contains("saved"),"temporary share notice never claims persistence");
        check(UriAccessPolicy.sourceNotice(false).contains("session only"),"temporary source notice is honest");
        System.out.println("UriAccessPolicyTest passed: "+assertions+" assertions");
    }
}
