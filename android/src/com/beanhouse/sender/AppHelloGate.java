package com.beanhouse.sender;

/**
 * The single enable gate + per-control capability gating for the app-remote
 * (app-control-protocol.md §6). Pure, host-testable.
 *
 * <p>The panel enables the app-remote UI <b>iff</b> it received a valid {@code app-hello} for the
 * current TV session — its mere presence proves a new-enough server routed it and a new-enough TV
 * sent it. If the TV peer is ready but no hello arrives within {@link #HELLO_TIMEOUT_MS}, the TV is
 * treated as legacy (disabled + "update the TV app"). Version negotiation clamps to the TV's
 * advertised range and refuses a hello whose {@code min} exceeds the panel protocol.
 */
final class AppHelloGate {
    static final int PANEL_PROTOCOL=1;
    static final long HELLO_TIMEOUT_MS=2000;

    private boolean tvPeerReady,helloValid;
    private long peerReadyAtMs=-1;
    private RemoteCapabilities capabilities;
    private int effectiveProtocol;

    /** A TV peer joined the room. Starts the no-hello legacy deadline until a hello lands. */
    void onPeerReady(long nowMs){tvPeerReady=true;if(!helloValid)peerReadyAtMs=nowMs;}

    /** The TV peer left — the session is over; the gate closes until a fresh hello. */
    void onPeerLeft(){tvPeerReady=false;helloValid=false;capabilities=null;peerReadyAtMs=-1;effectiveProtocol=0;}

    /** Record an {@code app-hello}. Returns true if accepted (panel can speak the TV's protocol). */
    boolean onHello(RemoteCapabilities caps){
        if(caps==null)return false;
        if(PANEL_PROTOCOL<caps.protocolMin){helloValid=false;capabilities=null;effectiveProtocol=0;return false;}
        effectiveProtocol=Math.min(PANEL_PROTOCOL,caps.protocolVersion);
        capabilities=caps;
        helloValid=true;
        return true;
    }

    /**
     * Cycle-7 logging spec §3: pure diagnosis for the legacy-timeout event. Telemetry frames seen
     * while the gate was closed mean the TV app is alive but predates the hello handshake (legacy
     * widget); zero frames mean the TV app is dead or the hello was lost in transit.
     */
    static String helloTimeoutDiagnosis(int telemetryFramesSeen){
        return telemetryFramesSeen>0?"legacy_app_telemetry_without_hello":"tv_app_dead_or_hello_lost";
    }

    /** When the TV peer joined (for waited-ms diagnostics), or -1 if no deadline is armed. */
    long peerReadyAt(){return peerReadyAtMs;}

    boolean isEnabled(){return helloValid;}
    boolean isTvPeerReady(){return tvPeerReady;}
    boolean legacyTimedOut(long nowMs){return tvPeerReady&&!helloValid&&peerReadyAtMs>=0&&nowMs-peerReadyAtMs>=HELLO_TIMEOUT_MS;}
    boolean capable(String feature){return helloValid&&capabilities!=null&&capabilities.has(feature);}
    RemoteCapabilities capabilities(){return capabilities;}
    int effectiveProtocol(){return effectiveProtocol;}
}
