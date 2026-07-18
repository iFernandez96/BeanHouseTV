package com.beanhouse.sender;

/** Host tests for {@link ImeCuePolicy} — the #11 auto-keyboard offer. */
public final class ImeCuePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Glyph heat requires focus + capability + pairing.
        check(ImeCuePolicy.glyphHot(true,true,true),"focused capable paired is hot");
        check(!ImeCuePolicy.glyphHot(false,true,true),"no focus is cold");
        check(!ImeCuePolicy.glyphHot(true,false,true),"no ImeSyncedSupport is cold");
        check(!ImeCuePolicy.glyphHot(true,true,false),"unpaired is cold");

        // Cue chip: Remote tab only, never atop the Type face itself.
        check(ImeCuePolicy.showCue(true,true,true,true,false),"cue shows on the pad faces");
        check(!ImeCuePolicy.showCue(true,true,true,true,true),"no cue over the Type face");
        check(!ImeCuePolicy.showCue(true,true,true,false,false),"no cue off the Remote tab");
        check(!ImeCuePolicy.showCue(false,true,true,true,false),"no cue without focus");

        // Blur revert: only an untouched auto-surfaced face snaps back (offer, never yank).
        check(ImeCuePolicy.revertOnBlur(true,false),"untouched auto-surface reverts");
        check(!ImeCuePolicy.revertOnBlur(true,true),"typed text pins the face");
        check(!ImeCuePolicy.revertOnBlur(false,false),"manually chosen face never reverts");

        // Label fallback.
        check("Search".equals(ImeCuePolicy.cueLabel(" Search ")),"TV label trimmed and used");
        check("Type on the TV".equals(ImeCuePolicy.cueLabel(null)),"null label falls back");
        check("Type on the TV".equals(ImeCuePolicy.cueLabel("   ")),"blank label falls back");

        System.out.println("ImeCuePolicyTest passed: "+assertions+" assertions");
    }
}
