package com.beanhouse.sender;

public final class BackgroundQueueAnalysisPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(BackgroundQueueAnalysisPolicy.shouldAnalyze(true,false),"unanalyzed batch item runs in background");
        check(!BackgroundQueueAnalysisPolicy.shouldAnalyze(true,true),"ready item is not analyzed twice");
        check(!BackgroundQueueAnalysisPolicy.shouldAnalyze(false,false),"single-item UI review remains unchanged");
        check(!BackgroundQueueAnalysisPolicy.requiresPreparation(100,MediaCompatibility.Outcome.DIRECT_PLAY),"direct play stays original");
        check(BackgroundQueueAnalysisPolicy.requiresPreparation(100,MediaCompatibility.Outcome.REMUX_NEEDED),"remux prepares");
        check(BackgroundQueueAnalysisPolicy.requiresPreparation(100,MediaCompatibility.Outcome.UNKNOWN),"unknown result prepares conservatively");
        check(BackgroundQueueAnalysisPolicy.requiresPreparation(-1,MediaCompatibility.Outcome.DIRECT_PLAY),"unknown size remains blocked");
        check(BackgroundQueueAnalysisPolicy.label(-1,MediaCompatibility.Outcome.UNKNOWN).equals("Unsupported"),"unknown size is explicit");
        check(BackgroundQueueAnalysisPolicy.label(100,MediaCompatibility.Outcome.DIRECT_PLAY).equals("Direct Play"),"known outcome label survives");
        System.out.println("BackgroundQueueAnalysisPolicyTest passed: "+assertions+" assertions");
    }
}
