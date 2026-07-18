package com.beanhouse.sender;

/** Pure rules for compatibility work that must survive Activity destruction. */
final class BackgroundQueueAnalysisPolicy {
    private BackgroundQueueAnalysisPolicy(){}

    static boolean shouldAnalyze(boolean batchMode,boolean analysisReady){return batchMode&&!analysisReady;}

    static boolean requiresPreparation(long size,MediaCompatibility.Outcome outcome){
        return size<=0||outcome!=MediaCompatibility.Outcome.DIRECT_PLAY;
    }

    static String label(long size,MediaCompatibility.Outcome outcome){
        return size<=0?"Unsupported":outcome.label;
    }
}
