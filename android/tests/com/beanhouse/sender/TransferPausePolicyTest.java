package com.beanhouse.sender;

public final class TransferPausePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(!TransferPausePolicy.canPause(TransferPausePolicy.Phase.SELECTED),"selection is not pausable");
        check(!TransferPausePolicy.canPause(TransferPausePolicy.Phase.PREFLIGHT),"preflight is not pausable");
        check(!TransferPausePolicy.canPause(TransferPausePolicy.Phase.HASHING),"hashing is not pausable");
        check(!TransferPausePolicy.canPause(TransferPausePolicy.Phase.PREPARING),"conversion is not pausable");
        check(TransferPausePolicy.canPause(TransferPausePolicy.Phase.ADMISSION),"admission is cooperatively pausable");
        check(TransferPausePolicy.canPause(TransferPausePolicy.Phase.QUEUED),"receiver queue is pausable");
        check(TransferPausePolicy.canPause(TransferPausePolicy.Phase.SERVING),"range serving is pausable");
        check(TransferPausePolicy.canResume(TransferPausePolicy.Phase.PAUSED),"paused delivery resumes");
        check(!TransferPausePolicy.canResume(TransferPausePolicy.Phase.SERVING),"active delivery is not resumed twice");
        check(TransferPausePolicy.canResume(TransferPausePolicy.Phase.PAUSED,true,true,true,false,true,true),"original delivery resumes when TV, route, and listener are ready");
        check(!TransferPausePolicy.canResume(TransferPausePolicy.Phase.PAUSED,true,true,true,false,false,true),"original delivery waits for listener recovery");
        check(!TransferPausePolicy.canResume(TransferPausePolicy.Phase.PAUSED,true,true,true,false,true,false),"original delivery waits for a serving route");
        check(TransferPausePolicy.canResume(TransferPausePolicy.Phase.PAUSED,true,true,true,true,false,false),"prepared delivery does not depend on the phone serving path");
        check(TransferPausePolicy.resumeBlocker(TransferPausePolicy.Phase.PAUSED,true,true,false,false,true,true)==TransferPausePolicy.ResumeBlocker.TV_DISCONNECTED,"TV disconnection is distinguished from data-path failure");
        check(TransferPausePolicy.resumeBlocker(TransferPausePolicy.Phase.PAUSED,true,true,true,false,false,true)==TransferPausePolicy.ResumeBlocker.HTTP_UNHEALTHY,"listener failure is an actionable blocker");
        check(TransferPausePolicy.resumeBlocker(TransferPausePolicy.Phase.PAUSED,true,true,true,false,true,false)==TransferPausePolicy.ResumeBlocker.ROUTE_UNAVAILABLE,"route failure is an actionable blocker");
        check(TransferPausePolicy.resumeBlocker(TransferPausePolicy.Phase.PAUSED,false,true,true,false,true,true)==TransferPausePolicy.ResumeBlocker.NO_DELIVERY,"missing job cannot expose resume");
        check(TransferPausePolicy.isReceiverPause("paused"),"receiver pause state is recognized");
        check(TransferPausePolicy.clearsReceiverPause("accepted"),"accepted state clears stale pause");
        check(TransferPausePolicy.clearsReceiverPause("progress"),"progress state clears stale pause");
        check(TransferPausePolicy.clearsReceiverPause("resume")&&TransferPausePolicy.clearsReceiverPause("resumed"),"explicit receiver resume states clear pause");
        check(!TransferPausePolicy.clearsReceiverPause("stalled"),"stalled is not mistaken for resume");
        check(TransferPausePolicy.pausedHttpStatus()==503,"paused serving is retryable unavailable");
        check(TransferPausePolicy.retryAfterSeconds()==2,"paused retry interval is bounded");
        System.out.println("TransferPausePolicyTest passed: "+assertions+" assertions");
    }
}
