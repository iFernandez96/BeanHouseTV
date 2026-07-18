package com.beanhouse.sender;

import java.util.Arrays;

public final class SourceCatalogCacheTest {
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        SourceCatalogCache<String> cache=new SourceCatalogCache<String>(2,5,100);
        cache.put("a",Arrays.asList("1","2"),false,0);cache.put("b",Arrays.asList("3","4"),true,0);
        check(cache.get("a",50)!=null,"fresh hit");cache.put("c",Arrays.asList("5","6"),false,50);
        check(cache.get("b",50)==null&&cache.get("a",50)!=null&&cache.get("c",50)!=null,"LRU folder bound");
        check(cache.get("a",101)==null,"TTL expiry");cache.clear();check(cache.folders()==0&&cache.rows()==0,"clear invalidates all snapshots");
        cache.put("oversized",Arrays.asList("1","2","3","4","5","6"),false,0);check(cache.folders()==0,"single oversized listing is not cached");
        System.out.println("SourceCatalogCacheTest passed");
    }
}
