package com.beanhouse.sender;

/** Keeps a user-visible manual-retry preparation failure paused across process restart. */
final class PreparationRestartPolicy {
    private PreparationRestartPolicy(){}

    static boolean shouldResume(boolean remoteJobStillRunning,boolean manualRetryRequired){
        return remoteJobStillRunning&&!manualRetryRequired;
    }
}
