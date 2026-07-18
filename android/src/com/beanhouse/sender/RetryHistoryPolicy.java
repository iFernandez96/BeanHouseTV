package com.beanhouse.sender;

/** Selects the newest retryable history row that still has readable media access. */
final class RetryHistoryPolicy {
    private RetryHistoryPolicy(){}

    static int firstReadable(boolean[] failedOrCanceled,boolean[] retryable,boolean[] readable){
        if(failedOrCanceled==null||retryable==null||readable==null)return -1;
        int count=Math.min(failedOrCanceled.length,Math.min(retryable.length,readable.length));
        for(int i=0;i<count;i++)if(failedOrCanceled[i]&&retryable[i]&&readable[i])return i;
        return -1;
    }
}
