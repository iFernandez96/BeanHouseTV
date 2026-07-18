package com.beanhouse.sender;

/**
 * Sender-plane signaling client: the phone ⇄ BeanHouse room WebSocket at {@code ws://host:8787/ws}.
 * All RFC6455 transport now lives in {@link WebSocketConnection}; this subclass only pins the
 * sender handshake (path {@code /ws}, plain socket, {@code "signal"} log component). Its public
 * surface — {@link #start()}, {@link #stop()}, {@link #send(String)}, {@link #activeHost()} — is
 * unchanged, so the existing transfer flow behaves byte-for-byte as before the extraction.
 */
final class SignalClient extends WebSocketConnection {
    /** Kept as a distinct type so existing {@code implements SignalClient.Listener} call sites are unaffected. */
    interface Listener extends WebSocketConnection.Listener {}

    SignalClient(String host,int port,Listener listener){super(new String[]{host},port,"/ws","signal","BeamSignal",listener);}
    SignalClient(String[] hosts,int port,Listener listener){super(hosts,port,"/ws","signal","BeamSignal",listener);}
}
