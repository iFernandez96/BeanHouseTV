package com.beanhouse.sender;

/** Pure sizing/encoding policy for the TV web-surface display JPEG. */
final class SourceDisplayPolicy {
    // The Samsung web application has a 1920x1080 surface even on a 4K panel.
    // Larger JPEGs add transfer and software-decode work without adding an
    // addressable UI pixel; the television performs the final panel upscale.
    static final int MAX_WIDTH=1920,MAX_HEIGHT=1080,JPEG_QUALITY=90,MAX_JPEG_BYTES=6*1024*1024;
    static final String PROFILE="tv1080-v2";
    private SourceDisplayPolicy(){}
    static int[] orientedDimensions(int width,int height,int orientation){return orientation>=5&&orientation<=8?new int[]{height,width}:new int[]{width,height};}
    static int[] boundedDimensions(int width,int height){
        if(width<=0||height<=0)return new int[]{MAX_WIDTH,MAX_HEIGHT};double scale=Math.min(1.0,Math.min(MAX_WIDTH/(double)width,MAX_HEIGHT/(double)height));return new int[]{Math.max(1,(int)Math.round(width*scale)),Math.max(1,(int)Math.round(height*scale))};
    }
    static int sampleSize(int rawWidth,int rawHeight,int targetWidth,int targetHeight){
        if(rawWidth<=0||rawHeight<=0||targetWidth<=0||targetHeight<=0)return 1;int sample=1;while(sample<=Integer.MAX_VALUE/2&&rawWidth/(sample*2)>=targetWidth&&rawHeight/(sample*2)>=targetHeight)sample*=2;return sample;
    }
}
