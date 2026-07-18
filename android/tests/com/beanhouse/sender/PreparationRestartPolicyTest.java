package com.beanhouse.sender;

public final class PreparationRestartPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(PreparationRestartPolicy.shouldResume(true,false),"running preparation resumes after ordinary process loss");
        check(!PreparationRestartPolicy.shouldResume(true,true),"manual-retry connection failure stays paused after restart");
        check(!PreparationRestartPolicy.shouldResume(false,false),"terminal preparation does not poll");
        System.out.println("PreparationRestartPolicyTest passed: "+assertions+" assertions");
    }
}
