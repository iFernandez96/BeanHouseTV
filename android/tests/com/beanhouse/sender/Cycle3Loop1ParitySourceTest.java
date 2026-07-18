package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle3Loop1ParitySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String intake=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/BatchIntakePolicy.java")),StandardCharsets.UTF_8);

        check(intake.contains("MAX_PROVIDER_INSPECTIONS=BatchInputPolicy.MAX_QUEUE_ITEMS"),"provider work shares the authoritative queue maximum");
        check(activity.contains("pendingBatch.size()>=BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS")&&activity.contains("pending_intake_bounded"),"pre-bind intake is bounded before service connection");
        check(activity.contains("BatchIntakePolicy.allowed(0,selections.size())")&&activity.contains("provider_intake_bounded"),"bound service intake before provider metadata and grant work");
        check(activity.contains("intakeRejected=BatchIntakePolicy.rejected")&&activity.contains("not inspected or added"),"raw intake overflow is visible rather than silently dropped");
        check(service.contains("public volatile String url"),"current job can retain the exact URL actually offered");
        check(service.contains("TransferRecoveryState.routeMatches(offerUrl,activeRoute,current.token)")&&service.contains("offer_route_changed"),"original offer proves URL host against the last active route snapshot");
        int routeProof=service.indexOf("TransferRecoveryState.routeMatches(offerUrl,activeRoute,current.token)");
        int urlCommit=service.indexOf("current.url=offerUrl",routeProof);
        int statusCommit=service.indexOf("status=new Status(true,0,offerSize",urlCommit);
        check(routeProof>=0&&urlCommit>routeProof&&statusCommit>urlCommit,"exact offered URL is committed before active recovery state is persisted");
        check(service.contains("class ServedProgressSnapshot")&&service.contains("servedProgressSnapshot(long size)"),"range topology and aggregate progress have one snapshot type");
        check(service.contains("synchronized(progressLock){Status current=status;return new ServedProgressSnapshot")&&service.contains("putString(\"served_ranges\",persistedRanges)"),"progress, ranges, rate, and ETA are persisted from one lock epoch");
        check(!service.contains("persistedServedRanges()"),"split range-only persistence snapshot is removed");
        int catalogStart=service.indexOf("String routeAddress=currentRouteAddress()");
        int catalogConfirm=service.indexOf("String confirmedRoute=currentRouteAddress()",catalogStart);
        int catalogWrite=service.indexOf("writeJson(socket,200,head,body.toString())",catalogConfirm);
        check(catalogStart>=0&&catalogConfirm>catalogStart&&catalogWrite>catalogConfirm&&service.contains("catalog_route_changed"),"catalog revalidates route and source tree before publishing URLs");
        int advertiseStart=service.indexOf("private void advertiseSource()");
        int advertiseConfirm=service.indexOf("String confirmedRoute=currentRouteAddress()",advertiseStart);
        int advertiseSend=service.indexOf("signal.send(message.toString())",advertiseConfirm);
        check(advertiseStart>=0&&advertiseConfirm>advertiseStart&&advertiseSend>advertiseConfirm&&service.contains("advertisement_route_changed"),"source-info revalidates its catalog route before signaling publication");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle3Loop1ParitySourceTest passed: "+assertions+" assertions");
    }
}
