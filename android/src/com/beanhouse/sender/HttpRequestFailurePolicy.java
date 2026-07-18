package com.beanhouse.sender;

/** Separates request-local transport interruptions from failures opening/reading the selected film. */
final class HttpRequestFailurePolicy {
    enum Action { REQUEST_LOCAL, TERMINAL_TRANSFER, NON_TRANSFER }

    private HttpRequestFailurePolicy(){}

    static Action action(boolean matchedTransfer,boolean sourceRequest,boolean locallyInterrupted,boolean clientDisconnected){
        if(sourceRequest||!matchedTransfer)return Action.NON_TRANSFER;
        if(locallyInterrupted||clientDisconnected)return Action.REQUEST_LOCAL;
        return Action.TERMINAL_TRANSFER;
    }
    static boolean countsAsFailure(boolean sourceRequest,boolean clientDisconnected){return!(sourceRequest&&clientDisconnected);}
}
