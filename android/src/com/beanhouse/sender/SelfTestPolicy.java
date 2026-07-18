package com.beanhouse.sender;

/**
 * Pure pass/fail model for the one-tap connection self-test (cycle 7 #25). Five hops, probed in
 * dependency order; the verdict names the FIRST broken hop so the user sees exactly where the
 * chain breaks instead of a generic "offline". No android.* — host-tested.
 */
final class SelfTestPolicy {
    static final int HOP_SERVER=0,HOP_TV_ROOM=1,HOP_APP_HELLO=2,HOP_KEY_CHANNEL=3,HOP_TV_REST=4;
    static final int HOP_COUNT=5;

    private SelfTestPolicy(){}

    /** Raw probe facts → per-hop pass/fail. Hello + gate fold into one hop (the app-plane fact). */
    static boolean[] hops(boolean serverHealthOk,boolean tvPresentInRoom,boolean helloSeen,boolean gateEnabled,
                          boolean keyChannelWarm,boolean tvRestReachable){
        return new boolean[]{serverHealthOk,tvPresentInRoom,helloSeen&&gateEnabled,keyChannelWarm,tvRestReachable};
    }

    static String label(int hop){
        switch(hop){
            case HOP_SERVER:return "Computer answering";
            case HOP_TV_ROOM:return "TV joined the room";
            case HOP_APP_HELLO:return "BeanHouse app live";
            case HOP_KEY_CHANNEL:return "TV key channel warm";
            case HOP_TV_REST:return "TV reachable directly";
            default:return "?";
        }
    }

    /** First failing hop index, or -1 when the whole chain is green. */
    static int firstBroken(boolean[] hops){
        for(int i=0;i<hops.length;i++)if(!hops[i])return i;
        return -1;
    }

    static String verdict(boolean[] hops){
        int broken=firstBroken(hops);
        return broken<0?"Everything is connected.":"Breaks at: "+label(broken);
    }
}
