package com.beanhouse.sender;

public final class NowPlayingInterpolatorTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        NowPlayingInterpolator i=new NowPlayingInterpolator();
        check(!i.isPrimed()&&i.positionAt(1000)==0,"unprimed interpolator reports zero");

        // Playing: advances by wall-clock delta at 1x.
        i.sample(1000,10000,true,1,0);
        check(i.isPrimed(),"a sample primes the interpolator");
        check(i.positionAt(0)==1000,"position at the sample instant is the sampled position");
        check(i.positionAt(500)==1500,"position advances 1:1 with wall clock at speed 1");
        check(i.positionAt(20000)==10000,"position clamps to duration");

        // Paused holds the last authoritative position regardless of wall clock.
        i.sample(2000,10000,false,1,1000);
        check(i.positionAt(9999)==2000,"paused holds the sampled position");

        // Speed 2x doubles the advance.
        i.sample(0,100000,true,2,0);
        check(i.positionAt(1000)==2000,"speed 2 doubles the interpolated advance");

        // Never goes negative if wall clock runs backwards.
        i.sample(500,10000,true,1,1000);
        check(i.positionAt(0)==500,"a backwards wall clock does not rewind before the sample");

        System.out.println("NowPlayingInterpolatorTest passed: "+assertions+" assertions");
    }
}
