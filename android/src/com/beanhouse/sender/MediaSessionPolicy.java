package com.beanhouse.sender;

/**
 * Pure decisions for the lock-screen/shade media controls (cycle 7 #27 — Fable ruling). The
 * phone is a REMOTE, not a player: the session mirrors now-playing telemetry and routes every
 * action through the app-command plane; it never requests audio focus. Active only while the
 * mirror is live AND something is on (a dead plane must never leave live-looking controls).
 * No android.* — the service maps these ints onto PlaybackState/MediaSession. Host-tested.
 */
final class MediaSessionPolicy {
    // Playback states (mapped to PlaybackState.STATE_* by the service).
    static final int S_STOPPED=0,S_PLAYING=1,S_PAUSED=2,S_BUFFERING=3;
    // Action mask bits (mapped to PlaybackState.ACTION_* by the service).
    static final int A_PLAY_PAUSE=1,A_SEEK_TO=2,A_SKIP=4;

    private MediaSessionPolicy(){}

    /** The session (and its notification) exists only while the app plane is live with an item. */
    static boolean active(boolean appRemoteEnabled,boolean hasItem){return appRemoteEnabled&&hasItem;}

    static int stateFor(String npState){
        if("playing".equals(npState))return S_PLAYING;
        if("paused".equals(npState))return S_PAUSED;
        if("buffering".equals(npState))return S_BUFFERING;
        return S_STOPPED;
    }

    /** Capability-gated action mask: play/pause always; seek and skips only when advertised. */
    static int actions(boolean transportCap,boolean seekCap){
        int mask=A_PLAY_PAUSE;
        if(seekCap)mask|=A_SEEK_TO;
        if(transportCap)mask|=A_SKIP;
        return mask;
    }

    /** Attach the remote VolumeProvider only while the true level is known — never a pretended level. */
    static boolean remoteVolume(boolean volumeKnown){return volumeKnown;}

    /** The media notification exists exactly while the session is active. */
    static boolean notificationVisible(boolean active){return active;}

    /** Ongoing (non-dismissable) only while actually playing. */
    static boolean ongoing(boolean playing){return playing;}
}
