package com.beanhouse.sender;

public final class SourceDisplayCacheTest {
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        SourceDisplayCache cache=new SourceDisplayCache(2,6);cache.put("a",new byte[3]);cache.put("b",new byte[3]);check(cache.get("a")!=null,"cache hit");cache.put("c",new byte[3]);check(cache.get("b")==null&&cache.get("a")!=null&&cache.get("c")!=null,"LRU byte and entry bounds");cache.put("huge",new byte[7]);check(cache.get("huge")==null,"oversized response is not retained");cache.clear();check(cache.size()==0&&cache.bytes()==0,"source change clears display cache");System.out.println("SourceDisplayCacheTest passed");
    }
}
