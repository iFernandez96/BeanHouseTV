package com.beanhouse.sender;

import java.util.Arrays;
import java.util.List;

/** Host tests for {@link QuickLaunchRailPolicy} — the #12 customizable rail model. */
public final class QuickLaunchRailPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Default = the verified catalog four, in order.
        String[] def=QuickLaunchRailPolicy.defaultSelection();
        check(def.length==4&&"3201907018807".equals(def[0]),"default starts with Netflix");
        for(String id:def)check(TvAppCatalog.labelFor(id)!=null,"default id resolves in the catalog: "+id);

        // CSV round-trip, validation, dedup.
        List<String> parsed=QuickLaunchRailPolicy.parseCsv(" 111299001912 ,bad id!,111299001912,rJeHak5zRg.Crunchyroll");
        check(parsed.size()==2,"invalid + duplicate ids dropped");
        check("111299001912,rJeHak5zRg.Crunchyroll".equals(QuickLaunchRailPolicy.toCsv(parsed)),"csv round-trip");
        check(QuickLaunchRailPolicy.parseCsv(null).isEmpty(),"null csv is empty");

        // Manual entries.
        List<String[]> manual=QuickLaunchRailPolicy.parseManual("abc.App~Crunchy,bad~~x,abc.App~Dupe,noSep");
        check(manual.size()==1&&"Crunchy".equals(manual.get(0)[1]),"manual parse validates + dedups");
        check("abc.App~Crunchy".equals(QuickLaunchRailPolicy.toManual(manual)),"manual round-trip");

        // Toggle: append at end, remove, cap at 8.
        List<String> sel=QuickLaunchRailPolicy.toggle(Arrays.asList("a1","b2"),"c3");
        check(sel.size()==3&&"c3".equals(sel.get(2)),"new pick appends at the end");
        check(QuickLaunchRailPolicy.toggle(sel,"b2").size()==2,"toggle off removes");
        List<String> eight=Arrays.asList("a1","a2","a3","a4","a5","a6","a7","a8");
        check(QuickLaunchRailPolicy.toggle(eight,"a9").size()==8,"cap holds at 8");
        check(QuickLaunchRailPolicy.toggle(eight,"a8").size()==7,"removal always allowed at cap");
        check(QuickLaunchRailPolicy.toggle(Arrays.asList("a1"),"bad id!").size()==1,"invalid id never selected");

        // Move.
        check("b2".equals(QuickLaunchRailPolicy.move(Arrays.asList("a1","b2","c3"),1,0).get(0)),"move to front");
        check("a1".equals(QuickLaunchRailPolicy.move(Arrays.asList("a1","b2"),5,0).get(0)),"out-of-range move is a no-op");

        // Labels.
        check("My App".equals(QuickLaunchRailPolicy.sanitizeLabel(" My App ")),"label trimmed");
        check(QuickLaunchRailPolicy.sanitizeLabel(" ,~ ")==null,"separator-only label rejected");
        check(QuickLaunchRailPolicy.sanitizeLabel("123456789012345678901234567890").length()==QuickLaunchRailPolicy.MAX_LABEL_CHARS,"label capped");

        // Reconcile drops unknown, keeps order.
        List<String> rec=QuickLaunchRailPolicy.reconcile(Arrays.asList("a1","gone","b2"),Arrays.asList("b2","a1"));
        check(rec.size()==2&&"a1".equals(rec.get(0)),"reconcile keeps order, drops unknown");

        System.out.println("QuickLaunchRailPolicyTest passed: "+assertions+" assertions");
    }
}
