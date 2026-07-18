package com.beanhouse.sender;

/** Bounded retry rules for the phone HTTP serving plane. */
final class HttpListenerPolicy {
    static final long BASE_DELAY_MS=250;
    static final long MAX_DELAY_MS=5000;

    private HttpListenerPolicy(){}

    static long retryDelayMs(int consecutiveFailures){
        int exponent=Math.max(0,Math.min(5,consecutiveFailures-1));
        return Math.min(MAX_DELAY_MS,BASE_DELAY_MS*(1L<<exponent));
    }

    static boolean sourceAvailable(boolean hasSource,boolean listenerHealthy,boolean sourceReadable,boolean routeReady){
        return hasSource&&listenerHealthy&&sourceReadable&&routeReady;
    }

    static boolean canOfferOriginal(boolean listenerHealthy,boolean routeReady,boolean prepared){
        return prepared||(listenerHealthy&&routeReady);
    }

    static boolean canStartPreparation(boolean listenerHealthy,boolean routeReady){return listenerHealthy&&routeReady;}
}
