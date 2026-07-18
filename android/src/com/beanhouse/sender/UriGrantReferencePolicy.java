package com.beanhouse.sender;

import java.util.Collection;

/** Pure reference-counting decision for persisted document grants. */
final class UriGrantReferencePolicy {
    private UriGrantReferencePolicy(){}

    static boolean shouldRelease(String candidate,Collection<String> durableReferences){
        if(candidate==null||candidate.length()==0)return false;
        if(durableReferences!=null)for(String reference:durableReferences)if(candidate.equals(reference))return false;
        return true;
    }
}
