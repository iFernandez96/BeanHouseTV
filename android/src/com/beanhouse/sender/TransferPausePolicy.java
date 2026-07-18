package com.beanhouse.sender;

/** Pure pause capability rules. HTTP byte ranges make serving resumable after admission. */
final class TransferPausePolicy {
    enum Phase { SELECTED, PREFLIGHT, HASHING, PREPARING, ADMISSION, QUEUED, SERVING, PAUSED, TERMINAL }
    enum ResumeBlocker { NONE, NO_DELIVERY, NOT_PAUSED, TV_DISCONNECTED, ROUTE_UNAVAILABLE, HTTP_UNHEALTHY }

    private TransferPausePolicy(){}

    static boolean canPause(Phase phase){
        return phase==Phase.ADMISSION||phase==Phase.QUEUED||phase==Phase.SERVING;
    }

    static boolean canResume(Phase phase){return phase==Phase.PAUSED;}
    static ResumeBlocker resumeBlocker(Phase phase,boolean hasJob,boolean active,boolean connected,boolean prepared,boolean httpHealthy,boolean routeReady){
        if(!hasJob||!active)return ResumeBlocker.NO_DELIVERY;
        if(!canResume(phase))return ResumeBlocker.NOT_PAUSED;
        if(!connected)return ResumeBlocker.TV_DISCONNECTED;
        if(prepared)return ResumeBlocker.NONE;
        if(!routeReady)return ResumeBlocker.ROUTE_UNAVAILABLE;
        if(!httpHealthy)return ResumeBlocker.HTTP_UNHEALTHY;
        return ResumeBlocker.NONE;
    }
    static boolean canResume(Phase phase,boolean hasJob,boolean active,boolean connected,boolean prepared,boolean httpHealthy,boolean routeReady){return resumeBlocker(phase,hasJob,active,connected,prepared,httpHealthy,routeReady)==ResumeBlocker.NONE;}
    static boolean isReceiverPause(String state){return "paused".equals(state);}
    static boolean clearsReceiverPause(String state){return "accepted".equals(state)||"progress".equals(state)||"resume".equals(state)||"resumed".equals(state);}
    static int pausedHttpStatus(){return 503;}
    static int retryAfterSeconds(){return 2;}
}
