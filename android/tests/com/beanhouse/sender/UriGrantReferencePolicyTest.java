package com.beanhouse.sender;

import java.util.Arrays;
import java.util.Collections;

public final class UriGrantReferencePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(!UriGrantReferencePolicy.shouldRelease("content://film/a",Arrays.asList("content://film/a","content://film/b")),"active reference retains grant");
        check(UriGrantReferencePolicy.shouldRelease("content://film/a",Collections.singletonList("content://film/b")),"unreferenced grant releases");
        check(!UriGrantReferencePolicy.shouldRelease("",Collections.<String>emptyList()),"empty candidate is ignored");
        check(UriGrantReferencePolicy.shouldRelease("content://film/a",null),"no references releases candidate");
        System.out.println("UriGrantReferencePolicyTest passed: "+assertions+" assertions");
    }
}
