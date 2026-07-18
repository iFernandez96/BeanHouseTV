package com.beanhouse.sender;

public final class SignalEndpointListTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        SignalEndpointList.Result result=SignalEndpointList.validate(" 192.0.2.75, Desktop.local  198.51.100.15 ");
        check(result.valid,"mixed IP/hostname list is valid");
        check("192.0.2.75,desktop.local,198.51.100.15".equals(result.value),"routes normalize in user order");
        check(result.hosts.length==3,"normalized hosts are exposed");
        check(SignalEndpointList.validate("192.0.2.75 192.0.2.75").hosts.length==1,"duplicates collapse");
        check(!SignalEndpointList.validate("").valid,"empty list is rejected");
        check(!SignalEndpointList.validate("http://192.0.2.75:8787").valid,"schemes and ports are rejected");
        check(!SignalEndpointList.validate("one two three four five").valid,"route count is bounded");
        System.out.println("SignalEndpointListTest passed: "+assertions+" assertions");
    }
}
