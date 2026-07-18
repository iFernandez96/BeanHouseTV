package com.beanhouse.sender;

/**
 * The BeanHouse-tab auto-surface decision (ux-interaction.md §1.2, design-revision §5.4):
 * when playback starts on the TV the tab <b>offers</b> itself — it never yanks. Pure,
 * host-testable; the caller supplies interaction context and applies the returned action.
 *
 * <ul>
 *   <li>{@link Action#SURFACE} — switch to the BeanHouse tab (user idle / cold launch).</li>
 *   <li>{@link Action#NOTIFY} — stay put; light the tab + a one-line hint instead.</li>
 *   <li>{@link Action#NONE} — already on the tab; nothing to do.</li>
 * </ul>
 */
final class AutoSurfacePolicy {
    private AutoSurfacePolicy(){}

    /** No touch in this many ms counts as idle (ux §1.2). */
    static final long IDLE_THRESHOLD_MS=8000;

    enum Action { NONE, SURFACE, NOTIFY }

    /** True exactly on the idle/paused→playing transition that arms the policy. */
    static boolean playbackStarted(boolean wasPlaying,boolean isPlaying){return isPlaying&&!wasPlaying;}

    /**
     * Decide what to do when playback starts.
     *
     * @param onBeanHouseTab      the BeanHouse tab is already visible
     * @param userNavigatedThisSession the user has manually picked any tab since launch
     *                            (false = cold launch / passive user → surface directly, ux §1.2)
     * @param pinnedElsewhere     the user deliberately navigated to another tab while media was
     *                            already playing this session ("pinned"; never yank them off it)
     * @param msSinceLastTouch    wall-ms since the last user touch anywhere in the panel
     */
    static Action onPlaybackStarted(boolean onBeanHouseTab,boolean userNavigatedThisSession,boolean pinnedElsewhere,long msSinceLastTouch){
        if(onBeanHouseTab)return Action.NONE;
        if(!userNavigatedThisSession)return Action.SURFACE;
        if(pinnedElsewhere)return Action.NOTIFY;
        return msSinceLastTouch>=IDLE_THRESHOLD_MS?Action.SURFACE:Action.NOTIFY;
    }
}
