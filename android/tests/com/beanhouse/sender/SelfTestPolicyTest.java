package com.beanhouse.sender;

/** Host tests for {@link SelfTestPolicy} — the #25 connection self-test verdicts. */
public final class SelfTestPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        boolean[] allGreen=SelfTestPolicy.hops(true,true,true,true,true,true);
        check(allGreen.length==SelfTestPolicy.HOP_COUNT,"five hops");
        check(SelfTestPolicy.firstBroken(allGreen)==-1,"all green has no broken hop");
        check("Everything is connected.".equals(SelfTestPolicy.verdict(allGreen)),"green verdict");

        boolean[] serverDown=SelfTestPolicy.hops(false,true,true,true,true,true);
        check(SelfTestPolicy.firstBroken(serverDown)==SelfTestPolicy.HOP_SERVER,"server hop breaks first");
        check(SelfTestPolicy.verdict(serverDown).contains("Computer answering"),"verdict names the server hop");

        boolean[] noTv=SelfTestPolicy.hops(true,false,false,false,true,true);
        check(SelfTestPolicy.firstBroken(noTv)==SelfTestPolicy.HOP_TV_ROOM,"missing TV names the room hop");

        // Hello without the gate (or vice versa) fails the app-plane hop.
        check(!SelfTestPolicy.hops(true,true,true,false,true,true)[SelfTestPolicy.HOP_APP_HELLO],"hello without gate fails");
        check(!SelfTestPolicy.hops(true,true,false,true,true,true)[SelfTestPolicy.HOP_APP_HELLO],"gate without hello fails");

        boolean[] coldChannel=SelfTestPolicy.hops(true,true,true,true,false,true);
        check(SelfTestPolicy.firstBroken(coldChannel)==SelfTestPolicy.HOP_KEY_CHANNEL,"cold channel named");
        boolean[] restDown=SelfTestPolicy.hops(true,true,true,true,true,false);
        check(SelfTestPolicy.firstBroken(restDown)==SelfTestPolicy.HOP_TV_REST,"TV REST named last");

        for(int i=0;i<SelfTestPolicy.HOP_COUNT;i++)check(!"?".equals(SelfTestPolicy.label(i)),"hop "+i+" has a label");

        System.out.println("SelfTestPolicyTest passed: "+assertions+" assertions");
    }
}
