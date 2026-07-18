package com.beanhouse.sender;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Single source of truth for formats exposed by Android's document picker. */
final class SupportedMediaTypes {
    private static final String[] PICKER_MIME_TYPES={
        "video/mp4",
        "video/x-matroska",
        "video/mkv",
        "video/x-mkv",
        "video/quicktime",
        "video/webm",
        "video/mp2t"
    };
    private static final List<String> SUPPORTED_EXTENSIONS=Collections.unmodifiableList(Arrays.asList(
        "mp4","m4v","mkv","mov","webm","ts","m2ts"
    ));

    private SupportedMediaTypes(){}

    static String[] pickerMimeTypes(){return PICKER_MIME_TYPES.clone();}

    static boolean supportsFileName(String name){
        String value=name==null?"":name.trim().toLowerCase(java.util.Locale.US);
        int dot=value.lastIndexOf('.');
        return dot>=0&&dot<value.length()-1&&SUPPORTED_EXTENSIONS.contains(value.substring(dot+1));
    }

    static boolean supports(String name,String mime){
        String value=name==null?"":name.trim().toLowerCase(java.util.Locale.US);
        int dot=value.lastIndexOf('.');
        if(dot>=0&&dot<value.length()-1)return SUPPORTED_EXTENSIONS.contains(value.substring(dot+1));
        String type=mime==null?"":mime.trim().toLowerCase(java.util.Locale.US);
        for(String supported:PICKER_MIME_TYPES)if(supported.equals(type))return true;
        return false;
    }

    static String userFacingList(){return "MP4, MKV, MOV, M4V, WebM, TS, or M2TS";}
}
