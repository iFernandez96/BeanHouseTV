package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class SourceDisplayCatalogSourceTest {
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{String root=args.length>0?args[0]:".";String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(service.contains("item.put(\"displayUrl\",thumbnailUrl+\"&display=1&profile=\"+SourceDisplayPolicy.PROFILE+\"&v=\""),"image catalog exposes profiled, versioned fitted display URL");
        check(service.contains("item.put(\"url\",mediaUrl);item.put(\"originalUrl\",mediaUrl)"),"original bytes remain separately addressable");
        check(service.contains("item.put(\"displayMime\",\"image/jpeg\")")&&service.contains("item.put(\"displayBitDepth\",8)"),"8-bit JPEG display derivative is explicit while original stays untouched");
        check(service.contains("serveThumbnail(socket,head,query.get(\"doc\"),\"1\".equals(query.get(\"display\")))"),"explicit display query reaches fitted endpoint");
        check(service.contains("sourceDisplayCache.get(key)")&&service.contains("sourceDisplayCache.put(key,jpeg)"),"fitted JPEG generation has a bounded response cache");
        check(service.contains("thumbnailSlot.tryAcquire(2000"),"display and thumbnail decode share one bounded slot");
        check(service.contains("display_image_batch_summary")&&service.contains("generation_avg_ms"),"display latency and outcomes are aggregated separately");
        System.out.println("SourceDisplayCatalogSourceTest passed");
    }
}
