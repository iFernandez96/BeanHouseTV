package com.beanhouse.sender;

import java.util.LinkedHashMap;
import java.util.Map;

/** Byte-bounded LRU of immutable fitted JPEG responses. */
final class SourceDisplayCache {
    private final int maxEntries;private final long maxBytes;private long bytes;
    private final LinkedHashMap<String,byte[]> entries=new LinkedHashMap<String,byte[]>(4,.75f,true);
    SourceDisplayCache(int entriesLimit,long byteLimit){maxEntries=Math.max(1,entriesLimit);maxBytes=Math.max(1,byteLimit);}
    synchronized byte[] get(String key){return entries.get(key);}
    synchronized void put(String key,byte[] value){if(key==null||value==null||value.length==0||value.length>maxBytes)return;remove(key);entries.put(key,value);bytes+=value.length;trim();}
    synchronized void clear(){entries.clear();bytes=0;}
    synchronized int size(){return entries.size();}
    synchronized long bytes(){return bytes;}
    private void trim(){while(entries.size()>maxEntries||bytes>maxBytes){Map.Entry<String,byte[]> eldest=entries.entrySet().iterator().next();remove(eldest.getKey());}}
    private void remove(String key){byte[] removed=entries.remove(key);if(removed!=null)bytes-=removed.length;}
}
