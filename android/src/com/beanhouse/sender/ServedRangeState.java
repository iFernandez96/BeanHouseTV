package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.List;

/** Bounded exact persistence for half-open byte ranges already served to the receiver. */
final class ServedRangeState {
    static final int MAX_PERSISTED_RANGES=128;
    private static final String PREFIX="v1;";

    private ServedRangeState(){}

    static String encode(List<long[]> ranges){
        if(ranges==null||ranges.isEmpty())return PREFIX;
        if(ranges.size()>MAX_PERSISTED_RANGES)return PREFIX+"!";
        StringBuilder encoded=new StringBuilder(PREFIX);
        for(int i=0;i<ranges.size();i++){
            long[] range=ranges.get(i);
            if(range==null||range.length<2)return PREFIX+"!";
            if(i>0)encoded.append(',');
            encoded.append(range[0]).append(':').append(range[1]);
        }
        return encoded.toString();
    }

    static Decoded decode(String encoded,long size){
        if(encoded==null||!encoded.startsWith(PREFIX)||size<=0)return null;
        String body=encoded.substring(PREFIX.length());
        ArrayList<long[]> ranges=new ArrayList<long[]>();
        if(body.length()==0)return new Decoded(ranges,0);
        if("!".equals(body))return null;
        String[] parts=body.split(",",-1);
        if(parts.length>MAX_PERSISTED_RANGES)return null;
        long previousEnd=-1,total=0;
        try{
            for(String part:parts){
                int separator=part.indexOf(':');
                if(separator<=0||separator==part.length()-1)return null;
                long start=Long.parseLong(part.substring(0,separator)),end=Long.parseLong(part.substring(separator+1));
                if(start<0||end<=start||end>size||start<=previousEnd)return null;
                long length=end-start;
                if(Long.MAX_VALUE-total<length)return null;
                ranges.add(new long[]{start,end});total+=length;previousEnd=end;
            }
            return new Decoded(ranges,total);
        }catch(Exception ignored){return null;}
    }

    static final class Decoded {
        final List<long[]> ranges;
        final long total;
        Decoded(List<long[]> values,long bytes){ranges=values;total=bytes;}
    }
}
