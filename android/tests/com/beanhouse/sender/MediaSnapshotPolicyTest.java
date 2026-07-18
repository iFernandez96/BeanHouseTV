package com.beanhouse.sender;

public final class MediaSnapshotPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        check(MediaSnapshotPolicy.knownLengthMatches(100,100),"matching provider length is accepted");
        check(MediaSnapshotPolicy.knownLengthMatches(100,-1),"unknown provider length defers to streamed-byte validation");
        check(!MediaSnapshotPolicy.knownLengthMatches(100,99),"changed known length is rejected");
        check(MediaSnapshotPolicy.hashLengthMatches(100,100),"full hash proves exact byte length");
        check(!MediaSnapshotPolicy.hashLengthMatches(100,99),"short hash input is rejected");
        check(MediaSnapshotPolicy.canReuseHash(100,100,20,20),"stable size and modification time can reuse a hash");
        check(MediaSnapshotPolicy.canReuseHash(100,-1,20,20),"stable modification time can cover an unknown descriptor length");
        check(!MediaSnapshotPolicy.canReuseHash(100,100,-1,-1),"unknown modification time requires rehashing");
        check(!MediaSnapshotPolicy.canReuseHash(100,99,20,20),"changed size prevents hash reuse");
        check(!MediaSnapshotPolicy.canReuseHash(100,100,20,21),"changed modification time prevents hash reuse");
        check(MediaSnapshotPolicy.changedDuringHash(20,21),"mid-hash provider mutation is detected");
        check(!MediaSnapshotPolicy.changedDuringHash(-1,-1),"unknown timestamps do not create a false mutation claim");
        check(MediaSnapshotPolicy.versionStillMatches(20,20),"served media retains the fingerprinted version");
        check(!MediaSnapshotPolicy.versionStillMatches(20,21),"same-size mutation after fingerprinting is rejected");
        check(MediaSnapshotPolicy.versionStillMatches(-1,21),"providers without version metadata remain servable with hash verification");
        check(MediaSnapshotPolicy.advertisedLengthMatches(100,100),"source descriptor length matches catalog metadata");
        check(MediaSnapshotPolicy.advertisedLengthMatches(100,-1),"source providers may omit descriptor length");
        check(!MediaSnapshotPolicy.advertisedLengthMatches(100,99)&&!MediaSnapshotPolicy.advertisedLengthMatches(-1,99),"changed or unknown advertised source length is rejected");
        System.out.println("MediaSnapshotPolicyTest passed: "+assertions+" assertions");
    }
}
