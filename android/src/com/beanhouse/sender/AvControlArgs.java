package com.beanhouse.sender;

/**
 * Pure option→wire-args mapping for the BeanHouse tab's audio-preset and subtitle cards
 * (app-control-protocol.md §3, ux-interaction.md §3.3/§3.4). The exact JSON arg bytes for
 * {@code set-audio-preset} and {@code set-subtitle} are defined once here so they are
 * host-tested and reused verbatim by {@link NowPlayingSection}. No org.json — host-testable.
 *
 * <p>The TV (0.6.3+) advertises {@code audioPreset:true} and accepts the preset alias
 * {@code {"preset":"dialogue"}}; subtitle size rides {@code {"sizePct":N}} behind
 * {@code subtitleSize:true}.
 */
final class AvControlArgs {
    private AvControlArgs(){}

    static final String[] PRESET_IDS={"off","dialogue","night","normalize"};
    static final String[] PRESET_LABELS={"Off","Dialogue Boost","Night Mode","Normalize Volume"};

    static final int[] SIZE_PCTS={80,100,130,160};
    static final String[] SIZE_LABELS={"Small","Medium","Large","Huge"};

    /** {@code set-audio-preset} args for a preset id. Unknown ids fall back to "off". */
    static String presetArgs(String presetId){
        return "{\"preset\":\""+(presetIndex(presetId)<0?"off":presetId)+"\"}";
    }

    /** Index of a preset id in {@link #PRESET_IDS}, or -1. */
    static int presetIndex(String presetId){
        if(presetId==null)return -1;
        for(int i=0;i<PRESET_IDS.length;i++)if(PRESET_IDS[i].equals(presetId))return i;
        return -1;
    }

    /**
     * {@code set-subtitle} mode args. Off is always {@code {"mode":"off"}}; on restores the last
     * confirmed non-off mode from av-state telemetry (defaulting to embedded when the TV has never
     * reported one).
     */
    static String subtitleModeArgs(boolean on,String lastActiveMode){
        if(!on)return "{\"mode\":\"off\"}";
        String mode="external".equals(lastActiveMode)||"embedded".equals(lastActiveMode)?lastActiveMode:"embedded";
        return "{\"mode\":\""+mode+"\"}";
    }

    /** {@code set-subtitle} size args. The pct is clamped onto the supported step scale. */
    static String subtitleSizeArgs(int sizePct){
        return "{\"sizePct\":"+SIZE_PCTS[sizeStepForPct(sizePct)]+"}";
    }

    /** Nearest step in {@link #SIZE_PCTS} for a pct (unknown/-1 → Medium). */
    static int sizeStepForPct(int sizePct){
        if(sizePct<0)return 1;
        int best=0;long bestDelta=Long.MAX_VALUE;
        for(int i=0;i<SIZE_PCTS.length;i++){long d=Math.abs((long)SIZE_PCTS[i]-sizePct);if(d<bestDelta){bestDelta=d;best=i;}}
        return best;
    }
}
