package com.beanhouse.sender;

public final class SourceImagePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        for(String name:new String[]{"photo.jpg","photo.JPEG","photo.png","photo.webp","photo.gif"})check(SourceImagePolicy.isImage(name,null),name+" is a shared-folder image");
        check(SourceImagePolicy.isImage("provider-item","image/jpeg"),"provider MIME works without an extension");
        check(!SourceImagePolicy.isImage("film.mp4","video/mp4"),"video remains outside image policy");
        check(!SourceImagePolicy.isImage("notes.txt","text/plain"),"arbitrary files remain hidden");
        check(!SourceImagePolicy.isImage("photo.heic","image/heic"),"raw HEIC stays hidden until a fitted-JPEG route exists");
        check(!SourceImagePolicy.isImage("photo.tiff","image/tiff"),"raw TIFF stays hidden until a fitted-JPEG route exists");
        check("image/jpeg".equals(SourceImagePolicy.mime("photo.JPG","application/octet-stream")),"JPEG extension supplies canonical MIME");
        check("image/jpeg".equals(SourceImagePolicy.mime("photo.jpg","image/png")),"known extension wins over a conflicting provider MIME");
        check("image/png".equals(SourceImagePolicy.mime("provider-item","image/x-png")),"provider PNG alias is canonicalized");
        check(SourceImagePolicy.thumbnailSampleSize(12000,9000,480,480)==16,"large phone photo decodes near thumbnail bounds");
        check(SourceImagePolicy.thumbnailSampleSize(Integer.MAX_VALUE,Integer.MAX_VALUE,480,480)>1000000,"extreme dimensions remain bounded without overflow");
        check(SourceImagePolicy.thumbnailSampleSize(400,300,480,480)==1,"small image is not downsampled");
        System.out.println("SourceImagePolicyTest passed: "+assertions+" assertions");
    }
}
