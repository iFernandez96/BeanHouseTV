package com.beanhouse.sender;

/** Pure bounds and stale-result rules for lazy waiting-queue artwork. */
final class QueueThumbnailPolicy {
    static final int MAX_CACHE_ITEMS=8;
    static final int MAX_ACTIVE_LOADS=1;
    private QueueThumbnailPolicy(){}

    static boolean shouldLoad(boolean visible,boolean cached,boolean loading,boolean failed,int activeLoads){
        return visible&&!cached&&!loading&&!failed&&activeLoads<MAX_ACTIVE_LOADS;
    }

    static boolean acceptsResult(String expectedToken,String currentToken,boolean activityAlive){
        return activityAlive&&expectedToken!=null&&expectedToken.equals(currentToken);
    }

    static int[] boundedDimensions(int width,int height,int maxWidth,int maxHeight){
        int safeMaxWidth=Math.max(1,maxWidth),safeMaxHeight=Math.max(1,maxHeight);
        if(width<=0||height<=0)return new int[]{safeMaxWidth,safeMaxHeight};
        double scale=Math.min(1.0,Math.min(safeMaxWidth/(double)width,safeMaxHeight/(double)height));
        return new int[]{Math.max(1,(int)Math.round(width*scale)),Math.max(1,(int)Math.round(height*scale))};
    }
}
