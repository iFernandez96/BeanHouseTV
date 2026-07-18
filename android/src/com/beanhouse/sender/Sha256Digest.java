package com.beanhouse.sender;

import java.io.*;
import java.security.MessageDigest;

public final class Sha256Digest {
    public interface Cancellation {boolean isCancelled();}
    public interface Progress {void onProgress(long bytesRead);}
    private Sha256Digest(){}
    public static String compute(InputStream input,Cancellation cancellation)throws Exception{return compute(input,cancellation,null);}
    public static String compute(InputStream input,Cancellation cancellation,Progress progress)throws Exception{MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] buffer=new byte[256*1024];int count;long total=0;while((count=input.read(buffer))>=0){if(cancellation!=null&&cancellation.isCancelled())throw new InterruptedIOException("SHA-256 preparation canceled");if(count>0){digest.update(buffer,0,count);total+=count;if(progress!=null)progress.onProgress(total);}}if(cancellation!=null&&cancellation.isCancelled())throw new InterruptedIOException("SHA-256 preparation canceled");StringBuilder result=new StringBuilder(64);for(byte value:digest.digest())result.append(String.format(java.util.Locale.US,"%02x",value&255));return result.toString();}
}
