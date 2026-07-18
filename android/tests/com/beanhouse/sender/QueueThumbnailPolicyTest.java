package com.beanhouse.sender;

public final class QueueThumbnailPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(QueueThumbnailPolicy.shouldLoad(true,false,false,false,0),"visible uncached row loads");
        check(!QueueThumbnailPolicy.shouldLoad(false,false,false,false,0),"off-screen row stays lazy");
        check(!QueueThumbnailPolicy.shouldLoad(true,true,false,false,0),"cached row does not decode again");
        check(!QueueThumbnailPolicy.shouldLoad(true,false,true,false,0),"in-flight row is deduplicated");
        check(!QueueThumbnailPolicy.shouldLoad(true,false,false,true,0),"failed row keeps safe placeholder");
        check(!QueueThumbnailPolicy.shouldLoad(true,false,false,false,QueueThumbnailPolicy.MAX_ACTIVE_LOADS),"decode concurrency is bounded");
        check(QueueThumbnailPolicy.acceptsResult("token-a","token-a",true),"matching live row accepts result");
        check(!QueueThumbnailPolicy.acceptsResult("token-a","token-b",true),"reused row rejects stale result");
        check(!QueueThumbnailPolicy.acceptsResult("token-a","token-a",false),"destroyed Activity rejects result");
        int[] landscape=QueueThumbnailPolicy.boundedDimensions(3840,2160,320,180);check(landscape[0]==320&&landscape[1]==180,"4K landscape is bounded");
        int[] portrait=QueueThumbnailPolicy.boundedDimensions(1080,1920,320,180);check(portrait[0]==101&&portrait[1]==180,"portrait aspect ratio is retained");
        int[] unknown=QueueThumbnailPolicy.boundedDimensions(0,0,320,180);check(unknown[0]==320&&unknown[1]==180,"unknown metadata uses safe bounds");
        check(QueueThumbnailPolicy.MAX_CACHE_ITEMS<=8,"cache remains small");
        check(QueueThumbnailPolicy.MAX_ACTIVE_LOADS==1,"only one large frame can decode at once");
        System.out.println("QueueThumbnailPolicyTest passed: "+assertions+" assertions");
    }
}
