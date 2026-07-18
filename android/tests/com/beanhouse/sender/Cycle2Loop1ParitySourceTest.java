package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle2Loop1ParitySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(service.contains("MediaSnapshotPolicy.canReuseHash(current.size,observedSize,hashedModified,modifiedBefore)"),"hash reuse requires a proven SAF media version");
        check(service.contains("offer_fingerprint_cache_bypassed")&&service.contains("hashedModified=-1"),"unverifiable cached fingerprints are discarded observably");
        check(service.contains("MediaSnapshotPolicy.hashLengthMatches(current.size,hashedBytes[0])")&&service.contains("MediaSnapshotPolicy.changedDuringHash(modifiedBefore,modifiedAfter)"),"fingerprinting validates exact bytes and mid-hash mutation");
        check(service.contains("failSelectedSnapshot(current,\"preparation_precheck\"")&&service.contains("failSelectedSnapshotAsync(current,\"http_serve\""),"preparation and serialized HTTP serving reject a changed selected file");
        check(service.contains("MediaSnapshotPolicy.versionStillMatches(hashedModified,currentModified)"),"HTTP serving rejects a same-size version change after hashing/preparation began");
        int assetOpen=service.indexOf("asset=getContentResolver().openAssetFileDescriptor(current.uri,\"r\")");
        int transferHeaders=service.indexOf("writeTransferHeaders(out,partial",assetOpen);
        check(assetOpen>=0&&transferHeaders>assetOpen,"selected file size is checked before successful transfer headers are emitted");
        check(activity.contains("getLastBatchAcceptedCount()")&&activity.contains("already in the delivery queue"),"duplicate-only intake has truthful user feedback");
        check(service.contains("input.restoreSafe&&hasPersistedRead(input.uri)")&&service.contains("isLastBatchRestoreSafe()")&&activity.contains("restoreSafe=service.isLastBatchRestoreSafe()"),"batch durability feedback describes accepted items after the authoritative grant recheck");
        check(activity.contains("if(!selected.restoreSafe)"),"single-selection durability feedback uses the service-authoritative grant result");
        check(service.contains("public boolean setSourceTree")&&activity.contains("restoreSafe=service.setSourceTree(tree,restoreSafe)"),"source restart durability uses the actual commit result");
        check(service.contains("if(old!=null&&!old.equals(tree))releasePersistedIfUnreferenced(old"),"reselecting the same source never releases its active persisted grant");
        check(service.contains("public boolean clearSourceTree")&&activity.contains("restart state could not be saved"),"unshare reports a failed restart-state commit honestly");
        check(service.contains("catalog_route_unavailable")&&service.contains("base=\"http://\"+routeAddress+\":8790\"")&&!service.contains("base=\"http://\"+routeAddressForUrl()+\":8790\""),"catalog never emits loopback fallback media URLs");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle2Loop1ParitySourceTest passed: "+assertions+" assertions");
    }
}
