package com.beanhouse.sender;

/**
 * Pure state machine for the Type-face voice mic (cycle 7 #10 — Fable ruling). Phone-side
 * on-device STT streams recognized words into the text field; only TEXT ever rides to the TV
 * (SendInputString) — never raw audio. States: idle (cream), listening (ember capsule + one
 * breathing ring), sending (final text riding the existing text path). Never gold. The mic only
 * exists when the panel advertises VoiceSupport. No android.* — host-tested.
 */
final class MicPolicy {
    static final int IDLE=0,LISTENING=1,SENDING=2;

    private MicPolicy(){}

    /** The mic affordance renders only when THIS panel advertises voice support. */
    static boolean visible(boolean voiceCapability){return voiceCapability;}

    /** A tap toggles: listening stops back to idle; anything else arms listening. */
    static int onTap(int state){return state==LISTENING?IDLE:LISTENING;}

    /** Final recognition: with text we ride the send path; empty results settle back to idle. */
    static int onFinalResult(boolean hasText){return hasText?SENDING:IDLE;}

    /** Any recognizer error settles to idle — never a stuck listening capsule. */
    static int onError(){return IDLE;}

    /** The send handed off (fire-and-forget on the text path) — back to idle. */
    static int onSendComplete(){return IDLE;}

    static String name(int state){return state==LISTENING?"listening":state==SENDING?"sending":"idle";}
}
