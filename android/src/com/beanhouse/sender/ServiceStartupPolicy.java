package com.beanhouse.sender;

public final class ServiceStartupPolicy {
    public enum Mode {START_SERVICE,START_FOREGROUND_SERVICE}
    public enum Reason {IDLE,ACTIVE_TRANSFER,PREPARING,PAUSED_RECOVERABLE,SHARED_LIBRARY}
    public enum Restart {NOT_STICKY,STICKY}
    public static final class Decision {
        public final Reason reason;
        public final boolean foreground,keepStarted;
        public final Restart restart;
        private Decision(Reason value){reason=value;foreground=value!=Reason.IDLE;keepStarted=foreground;restart=foreground?Restart.STICKY:Restart.NOT_STICKY;}
    }
    private ServiceStartupPolicy(){}
    public static Mode modeForApi(int apiLevel){return Mode.START_SERVICE;}
    public static String contextMethodForApi(int apiLevel){return modeForApi(apiLevel)==Mode.START_FOREGROUND_SERVICE?"startForegroundService":"startService";}
    public static boolean bindingCanRecover(boolean bindingRequested){return bindingRequested;}
    public static Decision evaluate(boolean transferActive,boolean preparing,boolean paused,boolean pausedRecoverable,boolean sharedLibrary){
        if(preparing)return new Decision(Reason.PREPARING);
        if(paused&&pausedRecoverable)return new Decision(Reason.PAUSED_RECOVERABLE);
        if(transferActive&&!paused)return new Decision(Reason.ACTIVE_TRANSFER);
        if(sharedLibrary)return new Decision(Reason.SHARED_LIBRARY);
        return new Decision(Reason.IDLE);
    }
}
