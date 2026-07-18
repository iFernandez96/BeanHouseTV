package com.beanhouse.sender;

import java.util.Arrays;
import java.util.List;

public final class SupportedMediaTypesTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        List<String> types=Arrays.asList(SupportedMediaTypes.pickerMimeTypes());
        check(types.contains("video/mp4"),"MP4 is selectable");
        check(types.contains("video/x-matroska")&&types.contains("video/mkv")&&types.contains("video/x-mkv"),"common MKV provider MIME variants are selectable");
        check(types.contains("video/quicktime"),"MOV is selectable");
        check(types.contains("video/webm"),"WebM is selectable");
        check(types.contains("video/mp2t"),"TS and M2TS are selectable");
        for(String name:new String[]{"movie.mp4","movie.M4V","movie.mkv","movie.mov","movie.webm","movie.ts","movie.m2ts"})check(SupportedMediaTypes.supportsFileName(name),name+" extension is recognized");
        check(!SupportedMediaTypes.supportsFileName("movie.avi"),"unsupported AVI is not advertised as supported");
        check(SupportedMediaTypes.supports("provider-item","video/x-matroska"),"known provider MIME works without a filename extension");
        check(SupportedMediaTypes.supports("movie.M4V","application/octet-stream"),"known extension works with a generic provider MIME");
        check(!SupportedMediaTypes.supports("movie.avi","video/x-msvideo"),"unsupported share result is rejected");
        check(!SupportedMediaTypes.supports("movie.avi","video/mp4"),"known unsupported extension wins over a conflicting provider MIME");
        check(!SupportedMediaTypes.supports("mystery","video/*"),"wildcard runtime MIME does not bypass format validation");
        check(SupportedMediaTypes.userFacingList().contains("M2TS"),"validation message names the full supported set");
        String[] copy=SupportedMediaTypes.pickerMimeTypes();copy[0]="broken";
        check("video/mp4".equals(SupportedMediaTypes.pickerMimeTypes()[0]),"callers cannot mutate the picker contract");
        System.out.println("SupportedMediaTypesTest passed: "+assertions+" assertions");
    }
}
