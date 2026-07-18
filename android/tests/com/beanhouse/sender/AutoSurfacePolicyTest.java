package com.beanhouse.sender;

public final class AutoSurfacePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Transition detection: only idle/paused→playing arms the policy.
        check(AutoSurfacePolicy.playbackStarted(false,true),"idle→playing starts playback");
        check(!AutoSurfacePolicy.playbackStarted(true,true),"a position tick while playing is not a start");
        check(!AutoSurfacePolicy.playbackStarted(true,false),"playing→paused is not a start");
        check(!AutoSurfacePolicy.playbackStarted(false,false),"idle stays idle");

        // Already on the tab: nothing to do.
        check(AutoSurfacePolicy.onPlaybackStarted(true,true,false,0)==AutoSurfacePolicy.Action.NONE,"on-tab does nothing");

        // Cold launch / passive user (never picked a tab): open directly on BeanHouse (ux §1.2).
        check(AutoSurfacePolicy.onPlaybackStarted(false,false,false,0)==AutoSurfacePolicy.Action.SURFACE,"cold launch surfaces immediately");

        // Idle user (8 s no touch) auto-switches; an active user is only notified — never yanked.
        check(AutoSurfacePolicy.onPlaybackStarted(false,true,false,AutoSurfacePolicy.IDLE_THRESHOLD_MS)==AutoSurfacePolicy.Action.SURFACE,"idle user is surfaced");
        check(AutoSurfacePolicy.onPlaybackStarted(false,true,false,AutoSurfacePolicy.IDLE_THRESHOLD_MS-1)==AutoSurfacePolicy.Action.NOTIFY,"mid-interaction user is notified, not yanked");
        check(AutoSurfacePolicy.onPlaybackStarted(false,true,false,0)==AutoSurfacePolicy.Action.NOTIFY,"touching right now is mid-interaction");

        // A tab pinned while media was already playing is never yanked, however idle.
        check(AutoSurfacePolicy.onPlaybackStarted(false,true,true,Long.MAX_VALUE)==AutoSurfacePolicy.Action.NOTIFY,"pinned tab only notifies");

        System.out.println("AutoSurfacePolicyTest passed: "+assertions+" assertions");
    }
}
