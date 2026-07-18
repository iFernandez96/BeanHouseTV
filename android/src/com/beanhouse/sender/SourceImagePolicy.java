package com.beanhouse.sender;

import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Still-image classification for shared-folder catalog and HTTP serving only. */
final class SourceImagePolicy {
    private static final Map<String,String> MIME_BY_EXTENSION;

    static {
        HashMap<String,String> values=new HashMap<String,String>();
        values.put("jpg","image/jpeg");
        values.put("jpeg","image/jpeg");
        values.put("png","image/png");
        values.put("webp","image/webp");
        values.put("gif","image/gif");
        MIME_BY_EXTENSION=Collections.unmodifiableMap(values);
    }

    private SourceImagePolicy(){}

    static boolean isImage(String name,String mime){
        String extension=extension(name);
        if(MIME_BY_EXTENSION.containsKey(extension))return true;
        return canonicalMime(mime)!=null;
    }

    static String mime(String name,String providerMime){
        String byName=MIME_BY_EXTENSION.get(extension(name));
        if(byName!=null)return byName;
        String canonical=canonicalMime(providerMime);
        return canonical==null?"application/octet-stream":canonical;
    }

    static int thumbnailSampleSize(int width,int height,int maxWidth,int maxHeight){
        if(width<=0||height<=0||maxWidth<=0||maxHeight<=0)return 1;
        int sample=1;
        while(((long)width+sample-1)/sample>(long)maxWidth*2||((long)height+sample-1)/sample>(long)maxHeight*2){
            if(sample>Integer.MAX_VALUE/2)break;
            sample*=2;
        }
        return sample;
    }

    private static String canonicalMime(String raw){
        String value=raw==null?"":raw.trim().toLowerCase(Locale.US);
        if("image/jpeg".equals(value)||"image/jpg".equals(value)||"image/pjpeg".equals(value))return"image/jpeg";
        if("image/png".equals(value)||"image/x-png".equals(value))return"image/png";
        if("image/webp".equals(value))return"image/webp";
        if("image/gif".equals(value))return"image/gif";
        return null;
    }

    private static String extension(String name){
        String value=name==null?"":name.trim().toLowerCase(Locale.US);
        int dot=value.lastIndexOf('.');
        return dot<0||dot==value.length()-1?"":value.substring(dot+1);
    }
}
