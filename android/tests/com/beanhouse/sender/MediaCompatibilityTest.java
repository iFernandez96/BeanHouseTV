package com.beanhouse.sender;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public final class MediaCompatibilityTest {
    private static int assertions;
    public static void main(String[] args){
        List<Case> cases=Arrays.asList(
            c("MP4 H.264/AAC","MP4",true,tracks(avc(1920,1080,30,12000000),aac(2)),MediaCompatibility.Outcome.DIRECT_PLAY),
            c("MKV HEVC Main10/EAC3","MKV",true,tracks(MediaCompatibility.Track.video("video/hevc",2,16384,3840,2160,60,50000000),MediaCompatibility.Track.audio("audio/eac3",-1,640000,6,48000)),MediaCompatibility.Outcome.DIRECT_PLAY),
            c("WebM VP9/Opus","WebM",true,tracks(MediaCompatibility.Track.video("video/x-vnd.on2.vp9",-1,-1,1920,1080,30,8000000),MediaCompatibility.Track.audio("audio/opus",-1,192000,2,48000)),MediaCompatibility.Outcome.DIRECT_PLAY),
            c("MOV supported tracks","MOV",true,tracks(avc(1920,1080,24,8000000),aac(2)),MediaCompatibility.Outcome.REMUX_NEEDED),
            c("multiple video tracks","MKV",true,tracks(avc(1920,1080,24,8000000),avc(1280,720,24,4000000),aac(2)),MediaCompatibility.Outcome.REMUX_NEEDED),
            c("AV1 conversion","MP4",true,tracks(MediaCompatibility.Track.video("video/av01",-1,-1,1920,1080,24,8000000),aac(2)),MediaCompatibility.Outcome.CONVERSION_NEEDED),
            c("H.264 High10 conversion","MP4",true,tracks(MediaCompatibility.Track.video("video/avc",16,4096,1920,1080,24,8000000),aac(2)),MediaCompatibility.Outcome.CONVERSION_NEEDED),
            c("8K conversion","MKV",true,tracks(MediaCompatibility.Track.video("video/hevc",2,65536,7680,4320,30,70000000),aac(2)),MediaCompatibility.Outcome.CONVERSION_NEEDED),
            c("DTS conversion","MKV",true,tracks(avc(1920,1080,24,8000000),MediaCompatibility.Track.audio("audio/vnd.dts",-1,1500000,6,48000)),MediaCompatibility.Outcome.CONVERSION_NEEDED),
            c("unknown codec","MKV",true,tracks(MediaCompatibility.Track.video(null,-1,-1,1920,1080,24,8000000)),MediaCompatibility.Outcome.UNKNOWN),
            c("unknown container","AVI",true,tracks(avc(1920,1080,24,8000000),aac(2)),MediaCompatibility.Outcome.UNKNOWN),
            c("inspection failure","MP4",false,Collections.<MediaCompatibility.Track>emptyList(),MediaCompatibility.Outcome.UNKNOWN),
            c("audio-only","MP4",true,tracks(aac(2)),MediaCompatibility.Outcome.UNSUPPORTED),
            c("missing optional metrics","MP4",true,tracks(MediaCompatibility.Track.video("video/avc",-1,-1,-1,-1,-1,-1)),MediaCompatibility.Outcome.DIRECT_PLAY)
        );
        for(Case value:cases){MediaCompatibility.Result result=MediaCompatibility.evaluate(value.container,value.complete,value.tracks);check(result.outcome==value.expected,value.name+": expected "+value.expected+" got "+result.outcome);check(result.reasons.size()>0,value.name+": reason required");}
        check(MediaCompatibility.Track.video("video/avc",8,4096,1920,1080,29.97,12000000).technicalDescription().contains("High L4.1"),"technical video vocabulary");
        check(MediaCompatibility.Track.audio("audio/mp4a-latm",2,192000,2,48000).technicalDescription().contains("AAC LC"),"technical audio vocabulary");
        System.out.println("MediaCompatibilityTest passed: "+assertions+" assertions");
    }
    private static MediaCompatibility.Track avc(int w,int h,double fps,long bitrate){return MediaCompatibility.Track.video("video/avc",8,4096,w,h,fps,bitrate);}
    private static MediaCompatibility.Track aac(int channels){return MediaCompatibility.Track.audio("audio/mp4a-latm",2,192000,channels,48000);}
    private static List<MediaCompatibility.Track> tracks(MediaCompatibility.Track... tracks){return Arrays.asList(tracks);}
    private static Case c(String name,String container,boolean complete,List<MediaCompatibility.Track> tracks,MediaCompatibility.Outcome expected){return new Case(name,container,complete,tracks,expected);}
    private static void check(boolean condition,String message){assertions++;if(!condition)throw new AssertionError(message);}
    private static final class Case {final String name,container;final boolean complete;final List<MediaCompatibility.Track> tracks;final MediaCompatibility.Outcome expected;Case(String name,String container,boolean complete,List<MediaCompatibility.Track> tracks,MediaCompatibility.Outcome expected){this.name=name;this.container=container;this.complete=complete;this.tracks=tracks;this.expected=expected;}}
}
