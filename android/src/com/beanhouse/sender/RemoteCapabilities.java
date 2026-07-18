package com.beanhouse.sender;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Immutable capability + version descriptor parsed from an {@code app-hello} frame
 * (app-control-protocol.md §2.4/§6). Pure (no android, no org.json) so the capability-gating
 * logic in {@link AppHelloGate} is host-testable. Per-control UI is enabled by {@link #has}.
 */
final class RemoteCapabilities {
    final String appName,appVersion,protocolName;
    final int protocolVersion,protocolMin;
    final boolean dpad,transport,seekTo,open,queue,navigate,scroll,audioTracks,subtitleOnOff,subtitleDelay,subtitleSize,audioPreset;
    private final Set<String> telemetry;

    RemoteCapabilities(String appName,String appVersion,String protocolName,int protocolVersion,int protocolMin,
                       boolean dpad,boolean transport,boolean seekTo,boolean open,boolean queue,boolean navigate,boolean scroll,
                       boolean audioTracks,boolean subtitleOnOff,boolean subtitleDelay,boolean subtitleSize,boolean audioPreset,
                       Set<String> telemetry){
        this.appName=appName;this.appVersion=appVersion;this.protocolName=protocolName;this.protocolVersion=protocolVersion;this.protocolMin=protocolMin;
        this.dpad=dpad;this.transport=transport;this.seekTo=seekTo;this.open=open;this.queue=queue;this.navigate=navigate;this.scroll=scroll;
        this.audioTracks=audioTracks;this.subtitleOnOff=subtitleOnOff;this.subtitleDelay=subtitleDelay;this.subtitleSize=subtitleSize;this.audioPreset=audioPreset;
        this.telemetry=telemetry==null?Collections.<String>emptySet():new HashSet<String>(telemetry);
    }

    /** True if the named capability flag is advertised. Unknown names return false. */
    boolean has(String feature){
        if(feature==null)return false;
        if("dpad".equals(feature))return dpad;
        if("transport".equals(feature))return transport;
        if("seekTo".equals(feature)||"seek-to".equals(feature))return seekTo;
        if("open".equals(feature))return open;
        if("queue".equals(feature))return queue;
        if("navigate".equals(feature)||"navigate-to-screen".equals(feature))return navigate;
        if("scroll".equals(feature))return scroll;
        if("audioTracks".equals(feature))return audioTracks;
        if("subtitleOnOff".equals(feature))return subtitleOnOff;
        if("subtitleDelay".equals(feature))return subtitleDelay;
        if("subtitleSize".equals(feature))return subtitleSize;
        if("audioPreset".equals(feature))return audioPreset;
        return false;
    }
    boolean emitsTelemetry(String channel){return telemetry.contains(channel);}
}
