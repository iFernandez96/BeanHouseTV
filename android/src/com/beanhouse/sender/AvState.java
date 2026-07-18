package com.beanhouse.sender;

/**
 * Immutable mirror of the TV's {@code av-state} telemetry channel (app-control-protocol.md §4.3):
 * the confirmed audio selection/preset and subtitle mode/size. Pure value type. Unknown numeric
 * fields are {@code -1}; unknown strings are {@code null} (the UI renders those as "not reported").
 */
final class AvState {
    static final AvState UNKNOWN=new AvState(null,-1,null,null,-1,0,-1);
    /** Confirmed audio preset id (off|dialogue|night|normalize) when the TV reports one. */
    final String audioPreset;
    final int audioIndex;
    final String audioLabel;
    /** off | embedded | external, or null when never reported. */
    final String subtitleMode;
    final int subtitleIndex;
    final long subtitleDelayMs;
    /** Subtitle size percent, or -1 when the TV reports null/none. */
    final int subtitleSizePct;

    AvState(String audioPreset,int audioIndex,String audioLabel,String subtitleMode,int subtitleIndex,long subtitleDelayMs,int subtitleSizePct){
        this.audioPreset=audioPreset;this.audioIndex=audioIndex;this.audioLabel=audioLabel;
        this.subtitleMode=subtitleMode;this.subtitleIndex=subtitleIndex;this.subtitleDelayMs=subtitleDelayMs;this.subtitleSizePct=subtitleSizePct;
    }
    boolean subtitlesOn(){return subtitleMode!=null&&!"off".equals(subtitleMode);}
}
