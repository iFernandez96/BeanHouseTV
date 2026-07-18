package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/** Pure filter/sort policy applied before catalog pagination. No android.* dependencies. */
final class SourceCatalogQuery {
    interface Adapter<T> {
        boolean directory(T value);
        boolean image(T value);
        String name(T value);
        long modified(T value);
        long size(T value);
    }
    static final class Options {
        final String media,sort,direction;
        Options(String mediaValue,String sortValue,String directionValue){media=media(mediaValue);sort=sort(sortValue);direction=direction(directionValue);}
    }
    static String media(String value){value=normalize(value);return"images".equals(value)||"videos".equals(value)?value:"all";}
    static String sort(String value){value=normalize(value);return"modified".equals(value)||"size".equals(value)?value:"name";}
    static String direction(String value){return"desc".equals(normalize(value))?"desc":"asc";}
    private static String normalize(String value){return value==null?"":value.trim().toLowerCase(Locale.US);}
    static <T> ArrayList<T> apply(List<T> input,final Adapter<T> adapter,Options options){
        final Options selected=options==null?new Options(null,null,null):options;ArrayList<T> result=new ArrayList<T>();
        if(input!=null)for(T value:input)if(value!=null&&(adapter.directory(value)||"all".equals(selected.media)||("images".equals(selected.media)?adapter.image(value):!adapter.image(value))))result.add(value);
        Collections.sort(result,new Comparator<T>(){public int compare(T left,T right){
            boolean leftDirectory=adapter.directory(left),rightDirectory=adapter.directory(right);if(leftDirectory!=rightDirectory)return leftDirectory?-1:1;
            int compared;if("modified".equals(selected.sort))compared=compareLong(adapter.modified(left),adapter.modified(right));else if("size".equals(selected.sort))compared=compareLong(adapter.size(left),adapter.size(right));else compared=compareName(adapter.name(left),adapter.name(right));
            if("desc".equals(selected.direction))compared=-compared;return compared!=0?compared:compareName(adapter.name(left),adapter.name(right));
        }});return result;
    }
    private static int compareLong(long left,long right){return left<right?-1:left>right?1:0;}
    private static int compareName(String left,String right){
        left=left==null?"":left;right=right==null?"":right;String a=left.toLowerCase(Locale.US),b=right.toLowerCase(Locale.US);int ai=0,bi=0;
        while(ai<a.length()&&bi<b.length()){
            char ac=a.charAt(ai),bc=b.charAt(bi);if(Character.isDigit(ac)&&Character.isDigit(bc)){int ae=ai,be=bi;while(ae<a.length()&&Character.isDigit(a.charAt(ae)))ae++;while(be<b.length()&&Character.isDigit(b.charAt(be)))be++;int az=ai,bz=bi;while(az<ae-1&&a.charAt(az)=='0')az++;while(bz<be-1&&b.charAt(bz)=='0')bz++;int al=ae-az,bl=be-bz;if(al!=bl)return al<bl?-1:1;int digits=a.substring(az,ae).compareTo(b.substring(bz,be));if(digits!=0)return digits;if(ae-ai!=be-bi)return ae-ai<be-bi?-1:1;ai=ae;bi=be;continue;}
            if(ac!=bc)return ac<bc?-1:1;ai++;bi++;
        }
        if(ai<a.length()||bi<b.length())return ai<a.length()?1:-1;return left.compareTo(right);
    }
}
