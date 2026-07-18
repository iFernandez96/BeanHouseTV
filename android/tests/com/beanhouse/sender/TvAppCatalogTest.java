package com.beanhouse.sender;

import java.util.HashSet;
import java.util.Set;

public final class TvAppCatalogTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        TvAppCatalog.Entry[] entries=TvAppCatalog.entries();
        check(entries.length==5,"five catalog apps (got "+entries.length+")");

        // Every entry is launch-safe: URL-safe ID + non-empty label + chip; no duplicates.
        Set<String> ids=new HashSet<String>(),labels=new HashSet<String>();
        for(TvAppCatalog.Entry entry:entries){
            check(TvAppCatalog.isValidAppId(entry.appId),"catalog ID is valid: "+entry.appId);
            check(entry.label!=null&&entry.label.length()>0,"catalog label present for "+entry.appId);
            check(entry.chip!=null&&entry.chip.length()>0,"catalog chip present for "+entry.appId);
            check(entry.chip.length()<=11,"chip label fits the rail: "+entry.chip);
            check(entry.logo!=null&&entry.logo.length()>0,"logo key present for "+entry.appId);
            check((entry.bg>>>24)==0xFF,"bg is opaque ARGB for "+entry.appId);
            check((entry.fg>>>24)==0xFF,"fg is opaque ARGB for "+entry.appId);
            check(ids.add(entry.appId),"no duplicate ID: "+entry.appId);
            check(labels.add(entry.label),"no duplicate label: "+entry.label);
        }

        // The requested set: the four confirmed-installed apps lead; the id-pending Crunchyroll sits last.
        check("Netflix".equals(entries[0].label),"Netflix leads the row");
        check("Crunchyroll".equals(entries[entries.length-1].label),"the id-pending Crunchyroll sits last");
        check("Internet Browser".equals(TvAppCatalog.labelFor("3202010022079")),"browser id (verified) maps to its label");
        Set<String> present=new HashSet<String>();
        for(TvAppCatalog.Entry e:entries)present.add(e.label);
        for(String want:new String[]{"Netflix","YouTube","Prime Video","Crunchyroll","Internet Browser"})
            check(present.contains(want),"catalog includes "+want);

        // labelFor is the detection mapping (status scan -> status line); full label, not the chip.
        check("Netflix".equals(TvAppCatalog.labelFor("3201907018807")),"Netflix ID (verified on-TV) maps to its label");
        check("Prime Video".equals(TvAppCatalog.labelFor("3201910019365")),"status line shows the full label, not the chip");
        check(TvAppCatalog.labelFor("999")==null,"unknown ID maps to null");
        check(TvAppCatalog.labelFor(null)==null,"null ID maps to null");

        // entries() is a defensive copy — mutating the return must not poison the catalog.
        entries[0]=new TvAppCatalog.Entry("1","Poison","Poison",0xFF000000,0xFFFFFFFF,"poison");
        check("Netflix".equals(TvAppCatalog.entries()[0].label),"catalog is immutable from outside");

        // ID validation guards the URL path but accepts both Tizen ID shapes.
        check(TvAppCatalog.isValidAppId("3201606009684"),"numeric Smart-Hub ID valid");
        check(TvAppCatalog.isValidAppId("rJeHak5zRg.Crunchyroll"),"org-prefixed package ID valid");
        check(TvAppCatalog.isValidAppId("org.tizen.browser"),"dotted package ID valid");
        check(!TvAppCatalog.isValidAppId(""),"empty ID invalid");
        check(!TvAppCatalog.isValidAppId(null),"null ID invalid");
        check(!TvAppCatalog.isValidAppId("../../secret"),"path traversal invalid (slash rejected)");
        check(!TvAppCatalog.isValidAppId("a b"),"space rejected");
        check(!TvAppCatalog.isValidAppId("app%2e"),"percent-encoding rejected");

        System.out.println("TvAppCatalogTest passed: "+assertions+" assertions");
    }
}
