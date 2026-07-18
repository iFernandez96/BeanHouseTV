package com.beanhouse.sender;

/**
 * Immutable TV-app health heartbeat (app-control-protocol.md §4.5). Pure value type.
 */
final class Health {
    static final Health UNKNOWN=new Health(false,null,0,null,-1);
    final boolean tvConnected;
    final String appVersion,avplayState;
    final int protocol;
    final long uptimeMs;
    Health(boolean tvConnected,String appVersion,int protocol,String avplayState,long uptimeMs){this.tvConnected=tvConnected;this.appVersion=appVersion;this.protocol=protocol;this.avplayState=avplayState;this.uptimeMs=uptimeMs;}
}
