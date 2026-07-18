package com.beanhouse.sender;

/**
 * Pure icon-asset policy for the remote surfaces (cycle 7 #21). The S24 Ultra renders U+23FB
 * (the power glyph) as a tofu box, and the whole Miscellaneous Technical block (U+2300–U+23FF)
 * has spotty device font coverage — so every glyph the app used from that block is replaced by a
 * bundled open-licence PNG (Feather/Tabler, MIT; Material Symbols, Apache-2.0) rasterized into
 * {@code res/drawable/ic_*.png} and tinted at runtime. Glyphs OUTSIDE the risk block that were
 * verified on-device stay as text ({@link #SAFE_TEXT_GLYPHS}). No android.* — host-tested.
 */
final class IconAssets {
    // Drawable resource names (res/drawable/<name>.png), tinted per state with SRC_IN.
    static final String POWER="ic_power";           // Feather power    — replaces U+23FB ⏻ (confirmed tofu)
    static final String HOME="ic_home";             // Feather home     — replaces U+2302 ⌂
    static final String PLAY_PAUSE="ic_playpause";  // Material play_pause — replaces U+23EF ⏯
    static final String ENTER="ic_enter";           // Feather corner-down-left — replaces U+23CE ⏎
    static final String KEYBOARD="ic_keyboard";     // Tabler keyboard  — replaces U+2328 ⌨
    static final String POINTER="ic_pointer";       // Feather mouse-pointer — replaces ↖ in the mode strip
    static final String TRACKPAD="ic_trackpad";     // Feather square   — replaces ⊡
    static final String DPAD="ic_dpad";             // Feather grid     — replaces ⊞
    static final String KEYS="ic_keys";             // Tabler dialpad   — replaces ⑫
    static final String MIC="ic_mic";               // Feather mic      — voice entry (#10)
    static final String CLIPBOARD="ic_clipboard";   // Feather clipboard — paste chip (#28)

    /**
     * Text glyphs the remote deliberately keeps: audited on the live S24 Ultra (2026-07-17
     * screenshots), all render correctly and none live in the risk block.
     */
    static final String SAFE_TEXT_GLYPHS="‹▲◀▶▼∧∨●◐○↻☾■×▶✓";

    /**
     * Risk-block glyphs that were individually screenshot-verified on this device and are kept as
     * text for now (BeanHouse-tab transport: ⏮ ⏭ ⏸). Candidates for asset replacement later; any
     * NEW use of a risk-block glyph must ship an asset instead.
     */
    static final String VERIFIED_RISK_GLYPHS="⏮⏭⏸";

    private IconAssets(){}

    /** True for code points in the Miscellaneous Technical block — device font coverage is unreliable there. */
    static boolean tofuRisk(int codePoint){return codePoint>=0x2300&&codePoint<=0x23FF;}

    /** The bundled asset that replaces a risk-block glyph; null when no replacement is mandated. */
    static String assetFor(int codePoint){
        switch(codePoint){
            case 0x23FB:return POWER;
            case 0x2302:return HOME;
            case 0x23EF:return PLAY_PAUSE;
            case 0x23CE:return ENTER;
            case 0x2328:return KEYBOARD;
            default:return null;
        }
    }
}
