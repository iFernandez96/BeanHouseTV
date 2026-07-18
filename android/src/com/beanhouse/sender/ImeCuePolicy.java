package com.beanhouse.sender;

/**
 * Pure decisions for the auto-keyboard cue (cycle 7 #11 — Fable ruling: offer, never yank).
 * A TV IME-focus event lights the keyboard mode glyph and raises a small cue chip atop the pad
 * region; one tap opens the Type face prefilled. On blur the app returns to the prior face only
 * when the user reached Type via the cue AND typed nothing. No android.* — host-tested.
 */
final class ImeCuePolicy {
    private ImeCuePolicy(){}

    /** The keyboard glyph lights active-ember while a TV field holds focus (capability + pairing gated). */
    static boolean glyphHot(boolean imeFocused,boolean imeSyncedCapability,boolean paired){
        return imeFocused&&imeSyncedCapability&&paired;
    }

    /** The 40dp cue chip shows only on the Remote tab, outside the Type face, while a field holds focus. */
    static boolean showCue(boolean imeFocused,boolean imeSyncedCapability,boolean paired,boolean onRemoteTab,boolean onTypeFace){
        return glyphHot(imeFocused,imeSyncedCapability,paired)&&onRemoteTab&&!onTypeFace;
    }

    /** On TV-field blur: return to the prior face only for an untouched auto-surfaced Type face. */
    static boolean revertOnBlur(boolean reachedViaCue,boolean typedAnything){
        return reachedViaCue&&!typedAnything;
    }

    /** Chip label: the TV field's label when provided, else the standing offer. */
    static String cueLabel(String tvFieldLabel){
        if(tvFieldLabel==null)return "Type on the TV";
        String trimmed=tvFieldLabel.trim();
        return trimmed.length()==0?"Type on the TV":trimmed;
    }
}
