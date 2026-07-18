package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Pure, conservative compatibility policy for the BeanHouse TV player. */
final class MediaCompatibility {
    enum Outcome {
        DIRECT_PLAY("Direct Play"),REMUX_NEEDED("Remux needed"),CONVERSION_NEEDED("Conversion needed"),UNSUPPORTED("Unsupported"),UNKNOWN("Unknown");
        final String label;Outcome(String label){this.label=label;}
    }

    static final class Track {
        static final String VIDEO="video",AUDIO="audio";
        final String kind,mime;
        final int profile,level,width,height,channels,sampleRate;
        final double frameRate;
        final long bitrate;
        Track(String kind,String mime,int profile,int level,int width,int height,double frameRate,long bitrate,int channels,int sampleRate){this.kind=kind;this.mime=normalize(mime);this.profile=profile;this.level=level;this.width=width;this.height=height;this.frameRate=frameRate;this.bitrate=bitrate;this.channels=channels;this.sampleRate=sampleRate;}
        static Track video(String mime,int profile,int level,int width,int height,double frameRate,long bitrate){return new Track(VIDEO,mime,profile,level,width,height,frameRate,bitrate,-1,-1);}
        static Track audio(String mime,int profile,long bitrate,int channels,int sampleRate){return new Track(AUDIO,mime,profile,-1,-1,-1,-1,bitrate,channels,sampleRate);}
        String codecLabel(){return MediaCompatibility.codecLabel(mime);}
        String technicalDescription(){StringBuilder value=new StringBuilder(codecLabel());String profileName=profileLabel(mime,profile),levelName=levelLabel(mime,level);if(profileName!=null)value.append(" ").append(profileName);if(levelName!=null)value.append(" ").append(levelName);if(VIDEO.equals(kind)){if(width>0&&height>0)value.append(" • ").append(width).append("×").append(height);if(frameRate>0)value.append(" • ").append(decimal(frameRate)).append(" fps");if(bitrate>0)value.append(" • ").append(rate(bitrate));}else{if(channels>0)value.append(" • ").append(channels).append(channels==1?" channel":" channels");if(sampleRate>0)value.append(" • ").append(sampleRate/1000.0==Math.floor(sampleRate/1000.0)?Integer.toString(sampleRate/1000):decimal(sampleRate/1000.0)).append(" kHz");if(bitrate>0)value.append(" • ").append(rate(bitrate));}return value.toString();}
    }

    static final class Result {
        final Outcome outcome;
        final List<String> reasons;
        Result(Outcome outcome,List<String> reasons){this.outcome=outcome;this.reasons=Collections.unmodifiableList(new ArrayList<String>(reasons));}
        boolean isDirect(){return outcome==Outcome.DIRECT_PLAY;}
        String reasonSummary(){StringBuilder value=new StringBuilder();for(String reason:reasons){if(value.length()>0)value.append(" ");value.append(reason);}return value.toString();}
    }

    static Result evaluate(String container,boolean inspectionComplete,List<Track> tracks){
        ArrayList<String> reasons=new ArrayList<String>();String normalizedContainer=container==null?"UNKNOWN":container.trim().toUpperCase(Locale.US);int videos=0,audios=0;boolean conversion=false,unknown=false;
        if(!inspectionComplete){reasons.add("Track inspection was incomplete, so codec support could not be confirmed.");return new Result(Outcome.UNKNOWN,reasons);}
        if(tracks==null)tracks=Collections.emptyList();
        for(Track track:tracks){
            if(track==null)continue;
            if(Track.VIDEO.equals(track.kind)){videos++;String issue=videoIssue(track);if(issue!=null){reasons.add("Video "+videos+": "+issue);if(isUnknownIssue(issue))unknown=true;else conversion=true;}}
            else if(Track.AUDIO.equals(track.kind)){audios++;String issue=audioIssue(track);if(issue!=null){reasons.add("Audio "+audios+": "+issue);if(isUnknownIssue(issue))unknown=true;else conversion=true;}}
        }
        if(videos==0){reasons.add("No video track was found.");return new Result(Outcome.UNSUPPORTED,reasons);}
        if(conversion){reasons.add("A compatible copy would require transcoding one or more tracks.");return new Result(Outcome.CONVERSION_NEEDED,reasons);}
        if(unknown){reasons.add("The unrecognized track must be tested on the TV or converted first.");return new Result(Outcome.UNKNOWN,reasons);}
        boolean containerKnown=isKnownContainer(normalizedContainer),combinationDirect=containerKnown&&containerSupports(normalizedContainer,tracks);
        if(!containerKnown){reasons.add("The "+normalizedContainer+" container is not recognized well enough to predict playback.");return new Result(Outcome.UNKNOWN,reasons);}
        if(videos>1){reasons.add("The file contains "+videos+" video tracks; selecting one in a simpler container is safer.");return new Result(Outcome.REMUX_NEEDED,reasons);}
        if(!combinationDirect){reasons.add("The tracks are supported, but their "+normalizedContainer+" packaging is not a direct-play combination.");return new Result(Outcome.REMUX_NEEDED,reasons);}
        reasons.add("The "+normalizedContainer+" container and all "+videos+" video"+(audios>0?" / "+audios+" audio":"")+" tracks match the direct-play profile.");
        return new Result(Outcome.DIRECT_PLAY,reasons);
    }

    private static String videoIssue(Track track){
        if(track.mime.length()==0)return "codec is unknown.";
        if(!isDirectVideo(track.mime))return codecLabel(track.mime)+" is not in the direct-play codec set.";
        if("video/avc".equals(track.mime)&&track.profile>0&&track.profile!=1&&track.profile!=2&&track.profile!=8)return "H.264 "+safeProfile(track)+" needs conversion; direct play is limited to Baseline, Main, and High profiles.";
        if("video/avc".equals(track.mime)&&track.level>65536)return "H.264 "+safeLevel(track)+" exceeds Level 5.2.";
        if("video/hevc".equals(track.mime)&&track.profile>0&&track.profile!=1&&track.profile!=2)return "HEVC "+safeProfile(track)+" is outside Main / Main 10.";
        if("video/hevc".equals(track.mime)&&track.level>0&&!allowedHevcLevel(track.level))return "HEVC "+safeLevel(track)+" exceeds the conservative Level 5.1 profile.";
        if(track.width>3840||track.height>2160)return track.width+"×"+track.height+" exceeds the 4K direct-play limit.";
        if(track.frameRate>60.01)return decimal(track.frameRate)+" fps exceeds the 60 fps direct-play limit.";
        long limit="video/avc".equals(track.mime)?50000000L:80000000L;if(track.bitrate>limit)return rate(track.bitrate)+" exceeds the "+rate(limit)+" direct-play bitrate limit.";
        return null;
    }

    private static String audioIssue(Track track){
        if(track.mime.length()==0)return "codec is unknown.";
        if(!isDirectAudio(track.mime))return codecLabel(track.mime)+" is not in the direct-play codec set.";
        if("audio/mp4a-latm".equals(track.mime)&&track.profile>0&&track.profile!=2&&track.profile!=5&&track.profile!=29)return "AAC "+safeProfile(track)+" is outside LC / HE / HE v2.";
        int maxChannels=("audio/mpeg".equals(track.mime)||"audio/vorbis".equals(track.mime))?2:"audio/ac3".equals(track.mime)?6:8;if(track.channels>maxChannels)return track.channels+" channels exceeds the "+maxChannels+"-channel direct-play limit for "+codecLabel(track.mime)+".";
        if(track.sampleRate>192000)return track.sampleRate+" Hz exceeds the direct-play sample-rate limit.";
        return null;
    }

    private static boolean isUnknownIssue(String issue){return issue.endsWith("is unknown.");}
    private static boolean isDirectVideo(String mime){return "video/avc".equals(mime)||"video/hevc".equals(mime)||"video/x-vnd.on2.vp8".equals(mime)||"video/x-vnd.on2.vp9".equals(mime);}
    private static boolean isDirectAudio(String mime){return "audio/mp4a-latm".equals(mime)||"audio/mpeg".equals(mime)||"audio/ac3".equals(mime)||"audio/eac3".equals(mime)||"audio/opus".equals(mime)||"audio/vorbis".equals(mime);}
    private static boolean isKnownContainer(String container){return "MP4".equals(container)||"MKV".equals(container)||"WEBM".equals(container)||"MOV".equals(container)||"TS".equals(container)||"M2TS".equals(container);}
    private static boolean containerSupports(String container,List<Track> tracks){for(Track track:tracks){if(track==null)continue;if("MP4".equals(container)){if(Track.VIDEO.equals(track.kind)&&!("video/avc".equals(track.mime)||"video/hevc".equals(track.mime)))return false;if(Track.AUDIO.equals(track.kind)&&!("audio/mp4a-latm".equals(track.mime)||"audio/mpeg".equals(track.mime)||"audio/ac3".equals(track.mime)||"audio/eac3".equals(track.mime)))return false;}else if("WEBM".equals(container)){if(Track.VIDEO.equals(track.kind)&&!("video/x-vnd.on2.vp8".equals(track.mime)||"video/x-vnd.on2.vp9".equals(track.mime)))return false;if(Track.AUDIO.equals(track.kind)&&!("audio/opus".equals(track.mime)||"audio/vorbis".equals(track.mime)))return false;}else if(!"MKV".equals(container))return false;}return true;}
    private static boolean allowedHevcLevel(int level){int[] allowed={1,2,4,8,16,32,64,128,256,512,1024,2048,4096,8192,16384,32768,65536,131072};for(int value:allowed)if(value==level)return true;return false;}
    private static String safeProfile(Track track){String value=profileLabel(track.mime,track.profile);return value==null?"profile "+track.profile:value;}
    private static String safeLevel(Track track){String value=levelLabel(track.mime,track.level);return value==null?"level "+track.level:value;}
    static String codecLabel(String mime){mime=normalize(mime);if("video/avc".equals(mime))return "H.264";if("video/hevc".equals(mime))return "H.265 / HEVC";if("video/x-vnd.on2.vp8".equals(mime))return "VP8";if("video/x-vnd.on2.vp9".equals(mime))return "VP9";if("video/av01".equals(mime))return "AV1";if("video/mpeg2".equals(mime))return "MPEG-2";if("video/mp4v-es".equals(mime))return "MPEG-4 Part 2";if("audio/mp4a-latm".equals(mime))return "AAC";if("audio/mpeg".equals(mime))return "MP3";if("audio/ac3".equals(mime))return "Dolby Digital / AC-3";if("audio/eac3".equals(mime))return "Dolby Digital Plus / E-AC-3";if("audio/opus".equals(mime))return "Opus";if("audio/vorbis".equals(mime))return "Vorbis";if("audio/flac".equals(mime))return "FLAC";if(mime.contains("dts"))return "DTS";return mime.length()==0?"Unknown codec":mime;}
    static String profileLabel(String mime,int profile){if(profile<0)return null;mime=normalize(mime);if("video/avc".equals(mime)){if(profile==1)return "Baseline";if(profile==2)return "Main";if(profile==4)return "Extended";if(profile==8)return "High";if(profile==16)return "High 10";if(profile==32)return "High 4:2:2";if(profile==64)return "High 4:4:4";}if("video/hevc".equals(mime)){if(profile==1)return "Main";if(profile==2)return "Main 10";}if("audio/mp4a-latm".equals(mime)){if(profile==2)return "LC";if(profile==5)return "HE";if(profile==29)return "HE v2";}return profile>0?"profile "+profile:null;}
    static String levelLabel(String mime,int level){if(level<0)return null;mime=normalize(mime);if("video/avc".equals(mime)){int[] values={1,2,4,8,16,32,64,128,256,512,1024,2048,4096,8192,16384,32768,65536};String[] names={"L1","L1b","L1.1","L1.2","L1.3","L2","L2.1","L2.2","L3","L3.1","L3.2","L4","L4.1","L4.2","L5","L5.1","L5.2"};for(int i=0;i<values.length;i++)if(level==values[i])return names[i];}return level>0?"level "+level:null;}
    private static String normalize(String value){return value==null?"":value.trim().toLowerCase(Locale.US);}
    private static String decimal(double value){return String.format(Locale.US,value==Math.floor(value)?"%.0f":"%.2f",value);}
    private static String rate(long bits){return bits>=1000000?String.format(Locale.US,"%.1f Mbps",bits/1000000.0):String.format(Locale.US,"%.0f kbps",bits/1000.0);}
}
