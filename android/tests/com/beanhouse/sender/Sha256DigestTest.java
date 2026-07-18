package com.beanhouse.sender;

import java.io.*;

public final class Sha256DigestTest {
    public static void main(String[] args)throws Exception{final long[] progress={0};String digest=Sha256Digest.compute(new ByteArrayInputStream("abc".getBytes("UTF-8")),null,new Sha256Digest.Progress(){public void onProgress(long bytes){progress[0]=bytes;}});assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",digest);if(progress[0]!=3)throw new AssertionError("Expected 3 progress bytes, got "+progress[0]);boolean canceled=false;try{Sha256Digest.compute(new ByteArrayInputStream(new byte[16]),new Sha256Digest.Cancellation(){public boolean isCancelled(){return true;}});}catch(InterruptedIOException expected){canceled=true;}if(!canceled)throw new AssertionError("Expected cancellation");System.out.println("Sha256DigestTest passed");}
    private static void assertEquals(Object expected,Object actual){if(!expected.equals(actual))throw new AssertionError("expected="+expected+" actual="+actual);}
}
