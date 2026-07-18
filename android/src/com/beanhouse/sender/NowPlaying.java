package com.beanhouse.sender;

/**
 * Immutable snapshot of the TV app's now-playing channel (app-control-protocol.md §4.1).
 * Pure value type. {@code state} ∈ {playing, paused, buffering, idle}.
 */
final class NowPlaying {
    static final NowPlaying IDLE=new NowPlaying("idle",null,null,null,0,0,1,"off");
    final String state,name,mediaKey,thumbnail,repeatMode;
    final long positionMs,durationMs;
    final double speed;
    NowPlaying(String state,String name,String mediaKey,String thumbnail,long positionMs,long durationMs,double speed,String repeatMode){
        this.state=state==null?"idle":state;this.name=name;this.mediaKey=mediaKey;this.thumbnail=thumbnail;
        this.positionMs=positionMs;this.durationMs=durationMs;this.speed=speed<=0?1:speed;this.repeatMode=repeatMode==null?"off":repeatMode;
    }
    boolean isPlaying(){return "playing".equals(state);}
    boolean hasItem(){return name!=null&&name.length()>0;}
}
