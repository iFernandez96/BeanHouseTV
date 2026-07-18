package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Small TTL/LRU cache for expensive Storage Access Framework folder listings. */
final class SourceCatalogCache<T> {
    static final class Snapshot<T> {final ArrayList<T> rows;final boolean truncated;Snapshot(List<T> values,boolean limited){rows=new ArrayList<T>(values);truncated=limited;}}
    private static final class Entry<T>{final Snapshot<T> snapshot;final long expiresAt;Entry(Snapshot<T> value,long expiry){snapshot=value;expiresAt=expiry;}}
    private final int maxFolders,maxRows;private final long ttlMs;private int rows;
    private final LinkedHashMap<String,Entry<T>> entries=new LinkedHashMap<String,Entry<T>>(8,.75f,true);
    SourceCatalogCache(int folderLimit,int rowLimit,long ttl){maxFolders=Math.max(1,folderLimit);maxRows=Math.max(1,rowLimit);ttlMs=Math.max(1,ttl);}
    synchronized Snapshot<T> get(String key,long now){Entry<T> entry=entries.get(key);if(entry==null)return null;if(now>=entry.expiresAt){remove(key);return null;}return new Snapshot<T>(entry.snapshot.rows,entry.snapshot.truncated);}
    synchronized void put(String key,List<T> values,boolean truncated,long now){if(key==null||values==null||values.size()>maxRows)return;remove(key);Snapshot<T> snapshot=new Snapshot<T>(values,truncated);entries.put(key,new Entry<T>(snapshot,now+ttlMs));rows+=snapshot.rows.size();trim();}
    synchronized void clear(){entries.clear();rows=0;}
    synchronized int folders(){return entries.size();}
    synchronized int rows(){return rows;}
    private void trim(){while(entries.size()>maxFolders||rows>maxRows){Map.Entry<String,Entry<T>> eldest=entries.entrySet().iterator().next();remove(eldest.getKey());}}
    private void remove(String key){Entry<T> removed=entries.remove(key);if(removed!=null)rows-=removed.snapshot.rows.size();}
}
