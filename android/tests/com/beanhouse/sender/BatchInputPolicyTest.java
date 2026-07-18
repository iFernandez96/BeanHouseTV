package com.beanhouse.sender;

import java.util.Arrays;
import java.util.Collections;

public final class BatchInputPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static void indices(int[] actual,int... expected){check(Arrays.equals(actual,expected),"expected="+Arrays.toString(expected)+" actual="+Arrays.toString(actual));}

    public static void main(String[] args){
        indices(BatchInputPolicy.newUniqueIndices(Collections.<String>emptyList(),Arrays.asList("a","b","a","c")),0,1,3);
        indices(BatchInputPolicy.newUniqueIndices(Arrays.asList("current","waiting"),Arrays.asList("waiting","new","current","later","new")),1,3);
        indices(BatchInputPolicy.newUniqueIndices(Arrays.asList("a"),Arrays.asList(null,"","a")));
        indices(BatchInputPolicy.newUniqueIndices(null,Arrays.asList("one")),0);
        indices(BatchInputPolicy.newUniqueIndices(Arrays.asList("one"),null));
        indices(BatchInputPolicy.newUniqueIndices(Arrays.asList("current"),Arrays.asList("a","b","c"),3),0,1);
        indices(BatchInputPolicy.newUniqueIndices(Arrays.asList("current","waiting"),Arrays.asList("waiting","new"),2));
        check(BatchInputPolicy.MAX_QUEUE_ITEMS==100,"live and restored queues share one capacity bound");
        System.out.println("BatchInputPolicyTest passed: "+assertions+" assertions");
    }
}
