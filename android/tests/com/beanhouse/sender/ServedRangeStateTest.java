package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.Arrays;

public final class ServedRangeStateTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        ArrayList<long[]> ranges=new ArrayList<long[]>();ranges.add(new long[]{0,100});ranges.add(new long[]{300,450});
        String encoded=ServedRangeState.encode(ranges);
        ServedRangeState.Decoded decoded=ServedRangeState.decode(encoded,1000);
        check("v1;0:100,300:450".equals(encoded),"exact half-open ranges encode deterministically");
        check(decoded!=null&&decoded.total==250&&decoded.ranges.size()==2,"noncontiguous progress restores exactly");
        check(ServedRangeState.decode("v1;",1000).total==0,"empty exact state restores");
        check(ServedRangeState.decode("v1;0:100,100:200",1000)==null,"unmerged adjacent ranges are rejected");
        check(ServedRangeState.decode("v1;50:40",1000)==null,"backward range is rejected");
        check(ServedRangeState.decode("v1;0:1001",1000)==null,"range beyond file is rejected");
        check(ServedRangeState.decode("v1;0:100,90:120",1000)==null,"overlap is rejected");
        check(ServedRangeState.decode("broken",1000)==null,"unknown schema is rejected");
        ArrayList<long[]> tooMany=new ArrayList<long[]>();for(int i=0;i<=ServedRangeState.MAX_PERSISTED_RANGES;i++)tooMany.add(new long[]{i*2L,i*2L+1});
        check("v1;!".equals(ServedRangeState.encode(tooMany))&&ServedRangeState.decode("v1;!",1000)==null,"pathological fragmentation fails closed instead of inventing a prefix");
        check(ServedRangeState.decode(ServedRangeState.encode(Arrays.asList(new long[]{900,1000})),1000).total==100,"tail range survives restart");
        System.out.println("ServedRangeStateTest passed: "+assertions+" assertions");
    }
}
