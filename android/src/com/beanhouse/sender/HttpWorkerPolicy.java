package com.beanhouse.sender;

/** Bounded serving-plane capacity shared by the listener and its tests. */
final class HttpWorkerPolicy {
    static final int WORKERS=4;
    static final int QUEUE_CAPACITY=16;
    static final int BUSY_RETRY_SECONDS=2;
    private HttpWorkerPolicy(){}
}
