package com.beanhouse.sender;

/**
 * The immutable payload delivered to {@link TransferService.Listener#onRemoteState}
 * (app-control-protocol.md §10). Bundles everything a section needs to render the app-remote:
 * the enable gate + capabilities from {@code app-hello}, the live now-playing mirror, the
 * confirmed av-state (audio preset / subtitles), and the queue's next-up name. Pure value type.
 * The screen channel mirror is Phase 3.
 */
final class TelemetrySnapshot {
    final boolean appRemoteEnabled,tvPeerReady;
    final RemoteCapabilities capabilities;
    final NowPlaying nowPlaying;
    final Health health;
    final AvState avState;
    final String queueNextName;
    /** The TRUE absolute master level mirrored from the {@code volume} telemetry channel (revision §3). */
    final VolumeState volume;
    /** TV-plane (Samsung control) health — reachable/paired/appVisible — funneled from {@link TvController}. */
    final TvPlaneState tvPlane;
    /** The signal WebSocket is actually OPEN (socket truth, not "client exists") — offline UX (#20). */
    final boolean serverConnected;
    /** The signal host being dialled (active or first configured) — shown when unreachable (#20). */
    final String serverHost;
    TelemetrySnapshot(boolean appRemoteEnabled,boolean tvPeerReady,RemoteCapabilities capabilities,NowPlaying nowPlaying,Health health,AvState avState,String queueNextName,VolumeState volume,TvPlaneState tvPlane,boolean serverConnected,String serverHost){
        this.appRemoteEnabled=appRemoteEnabled;this.tvPeerReady=tvPeerReady;this.capabilities=capabilities;
        this.nowPlaying=nowPlaying==null?NowPlaying.IDLE:nowPlaying;this.health=health;
        this.avState=avState==null?AvState.UNKNOWN:avState;this.queueNextName=queueNextName;
        this.volume=volume==null?VolumeState.UNKNOWN:volume;this.tvPlane=tvPlane==null?TvPlaneState.INITIAL:tvPlane;
        this.serverConnected=serverConnected;this.serverHost=serverHost;
    }
    static TelemetrySnapshot from(AppState s){return new TelemetrySnapshot(s.appRemoteEnabled,s.conn.tvPeerReady,s.capabilities,s.nowPlaying,s.health,AvState.UNKNOWN,null,VolumeState.UNKNOWN,s.tvPlane,s.conn.senderConnected,s.conn.activeHost);}
}
