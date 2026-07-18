package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class SourceImageCatalogSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=new String(Files.readAllBytes(Paths.get(args[0],"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(service.contains("private boolean isSourceMedia")&&service.contains("isVideo(name,mime)||SourceImagePolicy.isImage(name,mime)"),"catalog eligibility includes videos and supported images");
        check(service.contains("if(isImage){item.put(\"type\",\"image\")")&&service.contains("item.put(\"mime\",SourceImagePolicy.mime(row.name,row.mime))"),"image catalog entries carry type and MIME");
        check(service.contains("item.put(\"type\",\"video\")")&&service.contains("item.put(\"probeUrl\""),"video catalog fields remain present");
        check(service.contains("image=meta!=null&&!video&&SourceImagePolicy.isImage(meta.name,meta.mime)")&&service.contains("subtitle?CatalogQuery.mime(meta.name):image?SourceImagePolicy.mime(meta.name,meta.mime):meta.mime"),"source media route serves image originals with canonical content type while preserving video precedence");
        check(service.contains("image?createImageThumbnail(document):createVideoThumbnail(document)")&&service.contains("BitmapFactory.Options bounds")&&service.contains("readImageOrientation(document)"),"image thumbnails use bounded decode and orientation handling");
        check(service.contains("if(Build.VERSION.SDK_INT<24)return 1")&&service.contains("android.media.ExifInterface"),"EXIF support is capability-gated for the legacy minimum SDK");
        System.out.println("SourceImageCatalogSourceTest passed: "+assertions+" assertions");
    }
}
