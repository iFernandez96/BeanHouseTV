package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Phone-side pending-command bookkeeping for the app-remote (app-control-protocol.md §8, §10).
 * Pure state machine (no android, no timers): the caller supplies wall-clock timestamps and drives
 * timing on its own handler. Responsibilities:
 * <ul>
 *   <li>mint idempotency-key {@code cid}s as {@code installId + "-" + counter};</li>
 *   <li>track outstanding commands and let a 600 ms missing-{@code received} deadline trigger
 *       exactly ONE retransmit of the same {@code cid} (the TV's cid LRU dedupes it);</li>
 *   <li>resolve a {@code cid} on its terminal ack, ignoring duplicate/stale acks;</li>
 *   <li>fail every pending command at once when the TV peer leaves ({@code tv-unreachable}).</li>
 * </ul>
 */
final class AppCommandTracker {
    static final long RECEIVED_TIMEOUT_MS=600;

    static final class Pending {
        final String cid,name;
        final long sentAt;
        boolean received,retransmitted;
        Pending(String cid,String name,long sentAt){this.cid=cid;this.name=name;this.sentAt=sentAt;}
    }

    private final String installId;
    private long counter;
    private final Map<String,Pending> pending=new LinkedHashMap<String,Pending>();

    AppCommandTracker(String installId){this.installId=installId==null?"phone-unknown":installId;}

    String nextCid(){return installId+"-"+(++counter);}

    /** Register a freshly-sent command. Idempotent for an already-tracked cid (a retransmit). */
    Pending track(String cid,String name,long nowMs){
        Pending existing=pending.get(cid);
        if(existing!=null)return existing;
        Pending p=new Pending(cid,name,nowMs);
        pending.put(cid,p);
        return p;
    }

    /** Mark the {@code received} phase; stops the retransmit deadline. Returns false if not pending. */
    boolean markReceived(String cid){
        Pending p=pending.get(cid);
        if(p==null)return false;
        p.received=true;
        return true;
    }

    /** Resolve a terminal ack; removes the entry. Returns the entry, or null for a duplicate/unknown cid. */
    Pending resolve(String cid){return pending.remove(cid);}

    boolean isPending(String cid){return pending.containsKey(cid);}
    int pendingCount(){return pending.size();}

    /** Commands whose {@code received} deadline elapsed with no retransmit yet — caller resends each once. */
    List<Pending> retransmitDue(long nowMs){
        List<Pending> due=new ArrayList<Pending>();
        for(Pending p:pending.values())if(!p.received&&!p.retransmitted&&nowMs-p.sentAt>=RECEIVED_TIMEOUT_MS){p.retransmitted=true;due.add(p);}
        return due;
    }

    /** Commands with no terminal ack within {@code ttlMs}; removed and returned so the UI can revert them. */
    List<Pending> expire(long nowMs,long ttlMs){
        List<Pending> out=new ArrayList<Pending>();
        java.util.Iterator<Pending> it=pending.values().iterator();
        while(it.hasNext()){Pending p=it.next();if(nowMs-p.sentAt>=ttlMs){it.remove();out.add(p);}}
        return out;
    }

    /** Peer-left / TV unreachable: drop and return every outstanding command so the UI can fail them. */
    List<Pending> failAll(){
        List<Pending> all=new ArrayList<Pending>(pending.values());
        pending.clear();
        return all;
    }
}
