package com.beanhouse.sender;

import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class ForegroundPromotionRetryPolicyTest {
    private static int assertions;
    public static void main(String[] args)throws Exception{
        check(ForegroundPromotionRetryPolicy.RETRY_INTERVAL_MS==30_000L,"retries are spaced 30 seconds apart");
        check(ForegroundPromotionRetryPolicy.MAX_ATTEMPTS==10,"promotion is retried at most 10 times");
        for(int attempts=1;attempts<ForegroundPromotionRetryPolicy.MAX_ATTEMPTS;attempts++){
            check(ForegroundPromotionRetryPolicy.onPromotionRejected(attempts,true)==ForegroundPromotionRetryPolicy.Action.RETRY,"attempt "+attempts+" with active work schedules another retry");
            check(ForegroundPromotionRetryPolicy.onPromotionRejected(attempts,false)==ForegroundPromotionRetryPolicy.Action.RETRY,"attempt "+attempts+" without active work schedules another retry");
            check(!ForegroundPromotionRetryPolicy.exhausted(attempts),"attempt "+attempts+" is within the bound");
        }
        check(ForegroundPromotionRetryPolicy.onPromotionRejected(ForegroundPromotionRetryPolicy.MAX_ATTEMPTS,true)==ForegroundPromotionRetryPolicy.Action.PAUSE_ACTIVE_WORK,"exhausted bound with an active transfer pauses the work instead of transferring silently");
        check(ForegroundPromotionRetryPolicy.onPromotionRejected(ForegroundPromotionRetryPolicy.MAX_ATTEMPTS,false)==ForegroundPromotionRetryPolicy.Action.STAY_DEFERRED,"exhausted bound without active work stays deferred until the next foreground");
        check(ForegroundPromotionRetryPolicy.onPromotionRejected(ForegroundPromotionRetryPolicy.MAX_ATTEMPTS+5,true)==ForegroundPromotionRetryPolicy.Action.PAUSE_ACTIVE_WORK,"attempts past the bound never schedule more retries");
        check(ForegroundPromotionRetryPolicy.exhausted(ForegroundPromotionRetryPolicy.MAX_ATTEMPTS),"the bound itself counts as exhausted");
        if(args.length==1){
            String service=read(args[0]+"/src/com/beanhouse/sender/TransferService.java");
            int defer=service.indexOf("private void deferForegroundPromotion"),deferEnd=service.indexOf("public void notifyAppForegrounded",defer);
            check(defer>=0&&deferEnd>defer,"deferForegroundPromotion exists");
            String deferBody=service.substring(defer,deferEnd);
            check(deferBody.contains("foregroundPromotionAttempts++"),"each rejection counts an attempt");
            check(deferBody.contains("ForegroundPromotionRetryPolicy.onPromotionRejected(foregroundPromotionAttempts"),"runtime state feeds the pure retry policy");
            check(deferBody.contains("handler.postDelayed(foregroundPromotionRetryTask,ForegroundPromotionRetryPolicy.RETRY_INTERVAL_MS)"),"deferred promotion schedules a bounded background retry");
            check(deferBody.contains("pauseCurrent()"),"exhausted promotion pauses the active delivery through the existing pause machinery");
            check(deferBody.contains("foreground_promotion_exhausted"),"exhausted promotion is logged");
            int retryTask=service.indexOf("foregroundPromotionRetryTask=new Runnable()");
            check(retryTask>=0,"retry task exists");
            String retryBody=service.substring(retryTask,service.indexOf("private void clearForegroundPromotionRetry",retryTask));
            check(retryBody.contains("if(serviceDestroyed||!foregroundPromotionBlocked)return;"),"a stale retry after foregrounding or shutdown is a no-op");
            check(retryBody.contains("foregroundPromotionBlocked=false;")&&retryBody.contains("reconcileServiceLifecycle(\"foreground_promotion_retry\")"),"retry clears the latch and reruns the lifecycle decision");
            int foregrounded=service.indexOf("public void notifyAppForegrounded()");
            String foregroundedBody=service.substring(foregrounded,service.indexOf("reconcileServiceLifecycle(\"app_foregrounded\")",foregrounded));
            check(foregroundedBody.contains("foregroundPromotionBlocked=false;clearForegroundPromotionRetry();"),"app foreground still clears the latch immediately and resets the retry budget");
            check(service.contains("foregroundActive=true;clearForegroundPromotionRetry();"),"successful promotion resets the retry budget");
            check(service.contains("handler.removeCallbacks(idleStopTask);handler.removeCallbacks(foregroundPromotionRetryTask);"),"service destroy cancels the scheduled retry");
        }
        System.out.println("ForegroundPromotionRetryPolicyTest passed: "+assertions+" assertions");
    }
    private static String read(String path)throws Exception{return new String(Files.readAllBytes(Paths.get(path)),Charset.forName("UTF-8"));}
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
}
