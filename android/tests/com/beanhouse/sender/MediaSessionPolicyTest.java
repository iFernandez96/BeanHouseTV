package com.beanhouse.sender;

/** Host tests for {@link MediaSessionPolicy} — the #27 lock-screen controls policy. */
public final class MediaSessionPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        check(MediaSessionPolicy.active(true,true),"live plane with an item is active");
        check(!MediaSessionPolicy.active(true,false),"idle item deactivates");
        check(!MediaSessionPolicy.active(false,true),"dead plane deactivates even mid-item");

        check(MediaSessionPolicy.stateFor("playing")==MediaSessionPolicy.S_PLAYING,"playing maps");
        check(MediaSessionPolicy.stateFor("paused")==MediaSessionPolicy.S_PAUSED,"paused maps");
        check(MediaSessionPolicy.stateFor("buffering")==MediaSessionPolicy.S_BUFFERING,"buffering maps");
        check(MediaSessionPolicy.stateFor("idle")==MediaSessionPolicy.S_STOPPED,"idle maps to stopped");
        check(MediaSessionPolicy.stateFor(null)==MediaSessionPolicy.S_STOPPED,"null fails safe to stopped");

        check(MediaSessionPolicy.actions(false,false)==MediaSessionPolicy.A_PLAY_PAUSE,"play/pause always offered");
        check((MediaSessionPolicy.actions(false,true)&MediaSessionPolicy.A_SEEK_TO)!=0,"seek gated on seekTo cap");
        check((MediaSessionPolicy.actions(true,false)&MediaSessionPolicy.A_SKIP)!=0,"skips gated on transport cap");
        check((MediaSessionPolicy.actions(false,false)&MediaSessionPolicy.A_SKIP)==0,"no skips without the cap");

        check(MediaSessionPolicy.remoteVolume(true)&&!MediaSessionPolicy.remoteVolume(false),"volume attaches only when known");
        check(MediaSessionPolicy.notificationVisible(true)&&!MediaSessionPolicy.notificationVisible(false),"notification tracks activity");
        check(MediaSessionPolicy.ongoing(true)&&!MediaSessionPolicy.ongoing(false),"ongoing only while playing");

        System.out.println("MediaSessionPolicyTest passed: "+assertions+" assertions");
    }
}
