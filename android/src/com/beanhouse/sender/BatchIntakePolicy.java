package com.beanhouse.sender;

/** Bounds provider metadata/grant work before the authoritative queue admission pass. */
final class BatchIntakePolicy {
    static final int MAX_PROVIDER_INSPECTIONS=BatchInputPolicy.MAX_QUEUE_ITEMS;

    private BatchIntakePolicy(){}

    static int allowed(int alreadyPending,int incoming){
        int existing=Math.max(0,alreadyPending),offered=Math.max(0,incoming);
        return Math.min(offered,Math.max(0,MAX_PROVIDER_INSPECTIONS-existing));
    }

    static int rejected(int alreadyPending,int incoming){
        return Math.max(0,Math.max(0,incoming)-allowed(alreadyPending,incoming));
    }
}
