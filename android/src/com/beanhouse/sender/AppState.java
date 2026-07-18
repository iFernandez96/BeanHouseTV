package com.beanhouse.sender;

/**
 * The single immutable aggregate snapshot the control panel observes (android-architecture.md §3).
 * Mutations build a new AppState and swap it in {@link ControlStore}; observers always receive a
 * whole, consistent snapshot. Pure value type. App-plane health ({@link #conn} +
 * {@link #appRemoteEnabled}) and TV-plane health ({@link #tvPlane}) are distinct members on
 * purpose — "half up" is a first-class, honestly-rendered condition (reliability-security.md §3).
 */
final class AppState {
    static final AppState INITIAL=new AppState(ConnectionState.DISCONNECTED,NowPlaying.IDLE,TvState.UNKNOWN,Health.UNKNOWN,false,null,TvPlaneState.INITIAL);
    final ConnectionState conn;
    final NowPlaying nowPlaying;
    final TvState tv;
    final Health health;
    /** Enabled iff a valid app-hello was received this session (app-control-protocol.md §6). */
    final boolean appRemoteEnabled;
    final RemoteCapabilities capabilities;
    /** Samsung-plane health funneled from {@link TvController} (reachable / pairing / appVisible). */
    final TvPlaneState tvPlane;

    AppState(ConnectionState conn,NowPlaying nowPlaying,TvState tv,Health health,boolean appRemoteEnabled,RemoteCapabilities capabilities,TvPlaneState tvPlane){
        this.conn=conn;this.nowPlaying=nowPlaying;this.tv=tv;this.health=health;this.appRemoteEnabled=appRemoteEnabled;this.capabilities=capabilities;
        this.tvPlane=tvPlane==null?TvPlaneState.INITIAL:tvPlane;
    }
    AppState withConn(ConnectionState value){return new AppState(value,nowPlaying,tv,health,appRemoteEnabled,capabilities,tvPlane);}
    AppState withNowPlaying(NowPlaying value){return new AppState(conn,value,tv,health,appRemoteEnabled,capabilities,tvPlane);}
    AppState withHealth(Health value){return new AppState(conn,nowPlaying,tv,value,appRemoteEnabled,capabilities,tvPlane);}
    AppState withAppRemote(boolean enabled,RemoteCapabilities caps){return new AppState(conn,nowPlaying,tv,health,enabled,caps,tvPlane);}
    AppState withTvPlane(TvPlaneState value){return new AppState(conn,nowPlaying,tv,health,appRemoteEnabled,capabilities,value);}
}
