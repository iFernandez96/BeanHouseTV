package com.beanhouse.sender;

/** Typed startForeground is legal only when both platform and application target support it. */
final class ForegroundServiceTypePolicy {
    private ForegroundServiceTypePolicy(){}
    static boolean useTypedOverload(int osSdk,int targetSdk){return osSdk>=34&&targetSdk>=34;}
}
