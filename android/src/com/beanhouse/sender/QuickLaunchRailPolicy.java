package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.List;

/**
 * Pure model for the customizable quick-launch rail (cycle 7 #12 — Fable ruling). The user picks
 * and orders up to {@link #MAX_SELECTED} apps from the catalog plus manually-added app IDs (this
 * TV refuses app enumeration, so the catalog + manual entries ARE the known universe). Selection
 * persists as an ordered CSV of app IDs; manual apps as {@code id~label} entries. First run
 * defaults to the verified set (Netflix / Prime / YouTube / Browser). No android.* — host-tested.
 */
final class QuickLaunchRailPolicy {
    static final int MAX_SELECTED=8;
    static final int MAX_LABEL_CHARS=24;

    private QuickLaunchRailPolicy(){}

    /** First-run default: the on-device-verified catalog set, in rail order. */
    static String[] defaultSelection(){
        return new String[]{"3201907018807","3201910019365","111299001912","3202010022079"};
    }

    /** Ordered, validated, de-duplicated IDs from the persisted CSV; empty list for null/blank. */
    static List<String> parseCsv(String raw){
        List<String> ids=new ArrayList<String>();
        if(raw==null)return ids;
        for(String part:raw.split(",")){
            String id=part.trim();
            if(id.length()>0&&TvAppCatalog.isValidAppId(id)&&!ids.contains(id))ids.add(id);
        }
        return ids;
    }

    static String toCsv(List<String> ids){
        StringBuilder b=new StringBuilder();
        for(String id:ids){if(b.length()>0)b.append(',');b.append(id);}
        return b.toString();
    }

    /** Manual entries as {@code [id,label]} pairs from the persisted {@code id~label,id~label} string. */
    static List<String[]> parseManual(String raw){
        List<String[]> entries=new ArrayList<String[]>();
        if(raw==null)return entries;
        for(String part:raw.split(",")){
            int sep=part.indexOf('~');
            if(sep<=0)continue;
            String id=part.substring(0,sep).trim(),label=part.substring(sep+1).trim();
            if(TvAppCatalog.isValidAppId(id)&&label.length()>0&&label.indexOf('~')<0&&!containsId(entries,id))entries.add(new String[]{id,label});
        }
        return entries;
    }

    static String toManual(List<String[]> entries){
        StringBuilder b=new StringBuilder();
        for(String[] e:entries){if(b.length()>0)b.append(',');b.append(e[0]).append('~').append(e[1]);}
        return b.toString();
    }

    private static boolean containsId(List<String[]> entries,String id){
        for(String[] e:entries)if(e[0].equals(id))return true;
        return false;
    }

    /** Toggle an app in/out of the ordered selection; a new pick appends at the end, capped at 8. */
    static List<String> toggle(List<String> selected,String id){
        List<String> next=new ArrayList<String>(selected);
        if(next.contains(id))next.remove(id);
        else if(next.size()<MAX_SELECTED&&TvAppCatalog.isValidAppId(id))next.add(id);
        return next;
    }

    /** Reorder within the selection; out-of-range indices are a no-op (defensive). */
    static List<String> move(List<String> selected,int from,int to){
        List<String> next=new ArrayList<String>(selected);
        if(from<0||from>=next.size()||to<0||to>=next.size()||from==to)return next;
        next.add(to,next.remove(from));
        return next;
    }

    /** Manual label sanitized for the {@code id~label} wire: separators stripped, trimmed, capped. */
    static String sanitizeLabel(String raw){
        if(raw==null)return null;
        String clean=raw.replace(",","").replace("~","").trim();
        if(clean.length()==0)return null;
        return clean.length()>MAX_LABEL_CHARS?clean.substring(0,MAX_LABEL_CHARS):clean;
    }

    /** Drop selected IDs no longer resolvable (catalog + manual universe); order preserved. */
    static List<String> reconcile(List<String> selected,List<String> knownIds){
        List<String> next=new ArrayList<String>();
        for(String id:selected)if(knownIds.contains(id))next.add(id);
        return next;
    }
}
