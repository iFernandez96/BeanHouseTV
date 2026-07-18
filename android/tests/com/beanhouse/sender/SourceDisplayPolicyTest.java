package com.beanhouse.sender;

public final class SourceDisplayPolicyTest {
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        int[] landscape=SourceDisplayPolicy.boundedDimensions(4032,3024);check(landscape[0]==1440&&landscape[1]==1080,"12MP landscape fits the TV web surface without crop");
        int[] portrait=SourceDisplayPolicy.boundedDimensions(3024,4032);check(portrait[0]==810&&portrait[1]==1080,"portrait fits the TV web surface height");
        int[] oriented=SourceDisplayPolicy.orientedDimensions(4032,3024,6);check(oriented[0]==3024&&oriented[1]==4032,"EXIF rotation swaps sizing axes");
        check(SourceDisplayPolicy.sampleSize(8000,6000,2000,1500)==4,"decode sample is the largest non-upscaling power of two");
        check(SourceDisplayPolicy.sampleSize(4032,3024,1440,1080)==2,"12MP decode avoids allocating pixels the TV surface cannot address");
        check("tv1080-v2".equals(SourceDisplayPolicy.PROFILE),"profile changes invalidate older larger browser responses");
        System.out.println("SourceDisplayPolicyTest passed");
    }
}
