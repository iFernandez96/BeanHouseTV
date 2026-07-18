package com.beanhouse.sender;

public final class QueueRowUpdatePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(!QueueRowUpdatePolicy.requiresRecreate(true,true),"current progress preserves row");
        check(!QueueRowUpdatePolicy.requiresRecreate(false,false),"waiting updates preserve row");
        check(QueueRowUpdatePolicy.requiresRecreate(false,true),"promotion changes thumbnail structure once");
        check(!QueueRowUpdatePolicy.textChanged("ready","ready"),"identical labels avoid mutation");
        check(QueueRowUpdatePolicy.textChanged("9%","10%"),"progress label updates in place");
        System.out.println("QueueRowUpdatePolicyTest passed: "+assertions+" assertions");
    }
}
