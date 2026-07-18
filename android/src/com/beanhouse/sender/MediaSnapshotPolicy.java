package com.beanhouse.sender;

/** Pure rules for proving that selected SAF media still matches the offered snapshot. */
final class MediaSnapshotPolicy {
    private MediaSnapshotPolicy(){}

    static boolean knownLengthMatches(long expected,long observed){return expected>0&&(observed<=0||observed==expected);}

    static boolean hashLengthMatches(long expected,long hashedBytes){return expected>0&&hashedBytes==expected;}

    static boolean canReuseHash(long expectedSize,long observedSize,long hashedModified,long currentModified){
        return knownLengthMatches(expectedSize,observedSize)&&hashedModified>0&&currentModified>0&&hashedModified==currentModified;
    }

    static boolean changedDuringHash(long beforeModified,long afterModified){
        return beforeModified>0&&afterModified>0&&beforeModified!=afterModified;
    }

    static boolean versionStillMatches(long snapshotModified,long currentModified){
        return snapshotModified<=0||currentModified<=0||snapshotModified==currentModified;
    }

    static boolean advertisedLengthMatches(long advertised,long observed){
        return advertised>=0&&(observed<0||advertised==observed);
    }
}
