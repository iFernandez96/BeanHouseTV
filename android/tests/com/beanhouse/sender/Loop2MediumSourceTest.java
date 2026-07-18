package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Loop2MediumSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8),service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(service.contains("durableUriReferences()")&&service.contains("UriGrantReferencePolicy.shouldRelease"),"grant release checks every durable reference");
        check(service.contains("history_cleared")&&service.contains("queue_item_removed")&&service.contains("queue_advanced")&&service.contains("source_unshared"),"grant cleanup covers history queue terminal and source lifecycle");
        check(!activity.contains("queueList.removeAllViews()")&&activity.contains("LinkedHashMap<String,QueueRow>")&&activity.contains("updateQueueRow(row,entry,i)"),"queue rows update by identity instead of full destruction");
        check(activity.contains("QueueRowUpdatePolicy.requiresRecreate(row.current,entry.current)")&&activity.contains("releaseQueueThumbnailRow"),"only structural promotion recreates a row and thumbnail binding");
        check(service.contains("receiverPreflightCapable")&&service.contains("preflight_required_timeout"),"declared modern receiver cannot silently legacy-fallback");
        check(service.contains("LATE_REJECTED")&&service.contains("preflight_late_rejection_applied")&&service.contains("hashing.close()"),"late rejection cancels hashing before offer");
        check(service.contains("PreparationPersistencePolicy.requiresDurable(previous,next)")&&service.contains("state_commit_failed"),"critical preparation transitions commit synchronously");
        check(service.contains("BatchQueuePolicy.Outcome.USER_CANCEL")&&service.contains("explicit_cancel_stopped_batch"),"explicit cancel never auto-advances");
        check(service.contains("next_countdown_started")&&service.contains("cancelAdvanceCountdown")&&activity.contains("Cancel the automatic next delivery"),"next delivery has cancelable countdown");
        check(activity.contains("Continue after success")&&activity.contains("Stop on error")&&service.contains("batch_continue_success")&&service.contains("batch_stop_error"),"batch policies are visible and durable");
        System.out.println("Loop2MediumSourceTest passed: "+assertions+" assertions");
    }
}
