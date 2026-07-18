package com.beanhouse.sender;

public final class SourceHashCacheTest {
    public static void main(String[] args){SourceHashCache cache=new SourceHashCache(2);String a=SourceHashCache.key("doc",10,20),changed=SourceHashCache.key("doc",11,20),b=SourceHashCache.key("b",1,1),c=SourceHashCache.key("c",1,1),hash=repeat('a',64);cache.put(a,hash);check(hash.equals(cache.get(a)));check(cache.get(changed)==null);cache.put(b,repeat('b',64));cache.get(a);cache.put(c,repeat('c',64));check(cache.get(b)==null);check(cache.get(a)!=null&&cache.get(c)!=null&&cache.size()==2);boolean rejected=false;try{cache.put(a,"bad");}catch(IllegalArgumentException expected){rejected=true;}check(rejected);System.out.println("SourceHashCacheTest passed: 5 assertions");}
    private static String repeat(char value,int count){StringBuilder result=new StringBuilder();while(count-->0)result.append(value);return result.toString();}
    private static void check(boolean value){if(!value)throw new AssertionError();}
}
