package com.beanhouse.sender;

/**
 * Immutable connection state for the two planes (android-architecture.md §2.3), reduced to what
 * Phase 0/1 needs: the sender WebSocket link and whether the TV peer is present in the room.
 * The TV (Samsung) plane lands in Phase 3. Pure value type.
 */
final class ConnectionState {
    static final ConnectionState DISCONNECTED=new ConnectionState(false,false,null);
    final boolean senderConnected;   // sender room WS is open (ws://host:8787/ws)
    final boolean tvPeerReady;       // a TV peer is registered in the room
    final String activeHost;
    ConnectionState(boolean senderConnected,boolean tvPeerReady,String activeHost){this.senderConnected=senderConnected;this.tvPeerReady=tvPeerReady;this.activeHost=activeHost;}
    ConnectionState withTvPeerReady(boolean ready){return new ConnectionState(senderConnected,ready,activeHost);}
    ConnectionState withSenderConnected(boolean connected,String host){return new ConnectionState(connected,tvPeerReady,host);}
}
