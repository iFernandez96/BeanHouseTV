package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;

/** Ordered URI deduplication shared by new and appended delivery batches. */
final class BatchInputPolicy {
    static final int MAX_QUEUE_ITEMS=100;
    private BatchInputPolicy(){}

    static int[] newUniqueIndices(Collection<String> existing,List<String> incoming){
        return newUniqueIndices(existing,incoming,Integer.MAX_VALUE);
    }

    static int[] newUniqueIndices(Collection<String> existing,List<String> incoming,int maximumTotal){
        HashSet<String> seen=new HashSet<String>();
        if(existing!=null)for(String key:existing)if(key!=null)seen.add(key);
        int capacity=Math.max(0,maximumTotal-seen.size());
        ArrayList<Integer> accepted=new ArrayList<Integer>();
        if(incoming!=null)for(int i=0;i<incoming.size();i++){
            String key=incoming.get(i);
            if(key!=null&&key.length()>0&&seen.add(key)&&accepted.size()<capacity)accepted.add(i);
        }
        int[] result=new int[accepted.size()];
        for(int i=0;i<result.length;i++)result[i]=accepted.get(i);
        return result;
    }
}
