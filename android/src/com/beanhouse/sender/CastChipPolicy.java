package com.beanhouse.sender;

/**
 * Pure decision logic for the universal status/cast dock (APP-REDESIGN.md §2e/§3): the one
 * compact chip above the bottom nav that serves both "what's playing" and "what's sending".
 * The renderer (MainActivity's dock) holds no policy; every choice is host-tested here.
 *
 * <p>Precedence: an open send sheet hides the dock (the sheet IS the progress surface) ·
 * terminal flashes (done/failed) outrank live states · an active transfer outranks the
 * now-playing mirror · the transfer costume never shows on the Cast surface (it has the full
 * in-place progress region) · the now-playing costume never shows on the BeanHouse tab
 * (the mirror is the tab).
 */
final class CastChipPolicy {
    static final int HIDDEN=0,NOW_PLAYING=1,PREPARING=2,DELIVERING=3,PAUSED=4,DONE=5,FAILED=6;
    static final int TERMINAL_NONE=0,TERMINAL_DONE=1,TERMINAL_FAILED=2;
    /** GREEN done-flash dwell before the dock dismisses itself. */
    static final long DONE_FLASH_MS=2000;

    private CastChipPolicy(){}

    static int state(boolean sheetOpen,boolean onCastSurface,boolean onNowPlayingTab,
                     boolean transferActive,boolean preparing,boolean paused,
                     boolean doneFlash,boolean failedFlash,boolean hasNowPlaying){
        if(sheetOpen)return HIDDEN;
        if(!onCastSurface){
            if(doneFlash)return DONE;
            if(failedFlash)return FAILED;
            if(transferActive)return paused?PAUSED:preparing?PREPARING:DELIVERING;
        }
        if(hasNowPlaying&&!onNowPlayingTab)return NOW_PLAYING;
        return HIDDEN;
    }

    /** True for every costume drawn as the transfer chip (label + ember underline, no transport). */
    static boolean transferCostume(int state){return state==PREPARING||state==DELIVERING||state==PAUSED||state==DONE||state==FAILED;}

    /** Classify an active→inactive status transition. Cancellations flash nothing — the user did it. */
    static int terminal(boolean wasActive,boolean nowActive,String message){
        if(!wasActive||nowActive||message==null)return TERMINAL_NONE;
        String lower=message.toLowerCase(java.util.Locale.US);
        if(lower.startsWith("delivered"))return TERMINAL_DONE;
        if(lower.contains("canceled"))return TERMINAL_NONE;
        if(lower.contains("tap retry")||lower.contains("could not")||lower.contains("failed"))return TERMINAL_FAILED;
        return TERMINAL_NONE;
    }

    static String label(int state,String name,int percent,long etaSeconds){
        String title=name==null||name.trim().length()==0?"Delivery":name.trim();
        switch(state){
            case PREPARING:return "↑ "+title+" · preparing…";
            case DELIVERING:{String eta=etaLabel(etaSeconds);return "↑ "+title+" · "+clampPercent(percent)+"%"+(eta.length()>0?" · "+eta:"");}
            case PAUSED:return "↑ "+title+" · paused";
            case DONE:return "✓ Delivered · "+title;
            case FAILED:return "✕ "+title+" failed · tap for details";
            default:return "";
        }
    }

    static int clampPercent(int percent){return Math.max(0,Math.min(100,percent));}

    static String etaLabel(long etaSeconds){
        if(etaSeconds<=0)return "";
        if(etaSeconds<60)return etaSeconds+" s";
        long minutes=(etaSeconds+59)/60;
        if(minutes<60)return minutes+" min";
        return (minutes/60)+" h "+(minutes%60==0?"":(minutes%60)+" min");
    }

    static int progressPermille(long received,long total){
        if(total<=0)return 0;
        long value=received*1000/total;
        return (int)Math.max(0,Math.min(1000,value));
    }
}
