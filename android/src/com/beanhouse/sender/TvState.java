package com.beanhouse.sender;

/**
 * Immutable TV-level (Samsung plane) state. Populated in Phase 3; a quiet default here so the
 * store and sections can already read it. Pure value type.
 */
final class TvState {
    static final TvState UNKNOWN=new TvState("unknown",-1,false,null);
    final String power,input;
    final int volume;
    final boolean muted;
    TvState(String power,int volume,boolean muted,String input){this.power=power==null?"unknown":power;this.volume=volume;this.muted=muted;this.input=input;}
}
