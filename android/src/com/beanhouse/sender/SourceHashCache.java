package com.beanhouse.sender;

import java.util.LinkedHashMap;
import java.util.Map;

public final class SourceHashCache {
    private final int capacity;
    private final LinkedHashMap<String,String> values=new LinkedHashMap<String,String>(16,.75f,true);
    public SourceHashCache(int capacity){if(capacity<1)throw new IllegalArgumentException("capacity");this.capacity=capacity;}
    public static String key(String documentId,long size,long modified){String id=documentId==null?"":documentId;return id.length()+":"+id+":"+size+":"+modified;}
    public synchronized String get(String key){return values.get(key);}
    public synchronized void put(String key,String sha256){if(key==null||sha256==null||!sha256.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("invalid hash entry");values.put(key,sha256);while(values.size()>capacity){Map.Entry<String,String> eldest=values.entrySet().iterator().next();values.remove(eldest.getKey());}}
    public synchronized int size(){return values.size();}
}
