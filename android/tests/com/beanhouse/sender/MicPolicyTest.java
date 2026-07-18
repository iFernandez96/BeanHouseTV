package com.beanhouse.sender;

/** Host tests for {@link MicPolicy} — the #10 voice-mic state machine. */
public final class MicPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        check(MicPolicy.visible(true),"voice capability shows the mic");
        check(!MicPolicy.visible(false),"no capability hides the mic");

        check(MicPolicy.onTap(MicPolicy.IDLE)==MicPolicy.LISTENING,"idle tap arms listening");
        check(MicPolicy.onTap(MicPolicy.LISTENING)==MicPolicy.IDLE,"listening tap stops");
        check(MicPolicy.onTap(MicPolicy.SENDING)==MicPolicy.LISTENING,"sending tap re-arms");

        check(MicPolicy.onFinalResult(true)==MicPolicy.SENDING,"final text rides the send path");
        check(MicPolicy.onFinalResult(false)==MicPolicy.IDLE,"empty result settles to idle");
        check(MicPolicy.onError()==MicPolicy.IDLE,"error never sticks in listening");
        check(MicPolicy.onSendComplete()==MicPolicy.IDLE,"send hand-off returns to idle");

        check("idle".equals(MicPolicy.name(MicPolicy.IDLE)),"idle name");
        check("listening".equals(MicPolicy.name(MicPolicy.LISTENING)),"listening name");
        check("sending".equals(MicPolicy.name(MicPolicy.SENDING)),"sending name");

        System.out.println("MicPolicyTest passed: "+assertions+" assertions");
    }
}
