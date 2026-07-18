package com.beanhouse.sender;

public final class AvControlArgsTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Preset option → set-audio-preset args (the TV's preset alias).
        check("{\"preset\":\"off\"}".equals(AvControlArgs.presetArgs("off")),"off preset args");
        check("{\"preset\":\"dialogue\"}".equals(AvControlArgs.presetArgs("dialogue")),"dialogue preset args");
        check("{\"preset\":\"night\"}".equals(AvControlArgs.presetArgs("night")),"night preset args");
        check("{\"preset\":\"normalize\"}".equals(AvControlArgs.presetArgs("normalize")),"normalize preset args");
        check("{\"preset\":\"off\"}".equals(AvControlArgs.presetArgs("bass-boost")),"unknown preset falls back to off");
        check("{\"preset\":\"off\"}".equals(AvControlArgs.presetArgs(null)),"null preset falls back to off");

        // Preset id ↔ segment index round-trips for every card segment.
        check(AvControlArgs.PRESET_IDS.length==4&&AvControlArgs.PRESET_LABELS.length==4,"four preset segments");
        for(int i=0;i<AvControlArgs.PRESET_IDS.length;i++)
            check(AvControlArgs.presetIndex(AvControlArgs.PRESET_IDS[i])==i,"preset index round-trip "+i);
        check(AvControlArgs.presetIndex("eq")==-1&&AvControlArgs.presetIndex(null)==-1,"unknown preset ids have no index");

        // Subtitle toggle → set-subtitle mode args.
        check("{\"mode\":\"off\"}".equals(AvControlArgs.subtitleModeArgs(false,"external")),"off ignores the remembered mode");
        check("{\"mode\":\"external\"}".equals(AvControlArgs.subtitleModeArgs(true,"external")),"on restores the confirmed external mode");
        check("{\"mode\":\"embedded\"}".equals(AvControlArgs.subtitleModeArgs(true,"embedded")),"on restores the confirmed embedded mode");
        check("{\"mode\":\"embedded\"}".equals(AvControlArgs.subtitleModeArgs(true,null)),"on defaults to embedded when never reported");
        check("{\"mode\":\"embedded\"}".equals(AvControlArgs.subtitleModeArgs(true,"off")),"on never re-sends off as the active mode");

        // Subtitle size steps → set-subtitle sizePct args, snapped to the step scale.
        check(AvControlArgs.SIZE_PCTS.length==4&&AvControlArgs.SIZE_LABELS.length==4,"four size steps");
        check("{\"sizePct\":80}".equals(AvControlArgs.subtitleSizeArgs(80)),"small size args");
        check("{\"sizePct\":160}".equals(AvControlArgs.subtitleSizeArgs(160)),"huge size args");
        check("{\"sizePct\":100}".equals(AvControlArgs.subtitleSizeArgs(97)),"off-scale pct snaps to the nearest step");
        check(AvControlArgs.sizeStepForPct(-1)==1,"unknown size renders as Medium");
        check(AvControlArgs.sizeStepForPct(80)==0&&AvControlArgs.sizeStepForPct(100)==1&&AvControlArgs.sizeStepForPct(130)==2&&AvControlArgs.sizeStepForPct(160)==3,"exact pcts map to their steps");
        check(AvControlArgs.sizeStepForPct(1000)==3,"oversize pct clamps to the largest step");

        // The mapped args round-trip through the golden command builder unchanged.
        String frame=AppCommands.command("phone-test-0000001","set-audio-preset",AvControlArgs.presetArgs("night"),1752686400123L);
        check(frame.contains("\"args\":{\"preset\":\"night\"}"),"preset args embed verbatim in the app-command frame");

        System.out.println("AvControlArgsTest passed: "+assertions+" assertions");
    }
}
