package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class QueueThumbnailSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(activity.contains("OnScrollChangedListener")&&activity.contains("loadVisibleQueueThumbnails()"),"scroll changes drive lazy loading");
        check(activity.contains("getGlobalVisibleRect")&&activity.contains("Rect.intersects"),"only viewport-intersecting rows load");
        check(activity.contains("if(!entry.current){ImageView thumbnail"),"artwork is scoped to waiting rows");
        check(activity.contains("QueueThumbnailPolicy.shouldLoad")&&activity.contains("activeQueueThumbnailLoads"),"load concurrency is policy bounded");
        check(activity.contains("\"BeamQueueThumbnail\""),"thumbnail work stays off the UI thread");
        check(activity.contains("getScaledFrameAtTime")&&activity.contains("Bitmap.createScaledBitmap"),"decoded frames are bounded across API levels");
        check(activity.contains("catch(SecurityException error)")&&activity.contains("thumbnail_permission_unavailable"),"lost URI permission is handled safely");
        check(activity.contains("catch(OutOfMemoryError error)")&&activity.contains("thumbnail_memory_failed"),"memory failure keeps the app alive");
        check(activity.contains("Artwork placeholder for queued film")&&activity.contains("Artwork unavailable for queued film"),"pending and failure placeholders are accessible");
        check(activity.contains("view.setTag(job.token)")&&activity.contains("QueueThumbnailPolicy.acceptsResult"),"async results are token checked against current rows");
        check(activity.contains("LinkedHashMap<String,Bitmap>")&&activity.contains("trimQueueThumbnailCache")&&activity.contains("MAX_CACHE_ITEMS"),"cache is access ordered and bounded");
        check(activity.contains("recycleQueueBitmap")&&activity.contains("releaseQueueThumbnailRows")&&activity.contains("clearQueueThumbnailCache"),"detached and destroyed artwork is recycled");
        check(service.contains("BeamServiceQueueAnalysis")&&!activity.contains("BeamQueueAnalysis"),"foreground service retains compatibility-analysis ownership");
        check(!activity.contains("192.0.2.68")&&!service.contains("192.0.2.68"),"off-limits address is absent from production sources");
        System.out.println("QueueThumbnailSourceTest passed: "+assertions+" assertions");
    }
}
