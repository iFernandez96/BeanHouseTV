package com.beanhouse.sender;

import android.graphics.Color;

/**
 * The ONE shared token set (docs/cycle7-fable-hardening/APP-REDESIGN.md §Tokens). Promoted from
 * RemoteSection so every surface — Remote, BeanHouse, Cast/Send, Settings, the shell — reads the
 * same ember/gold/sage vocabulary. No per-tab palettes, ever again.
 */
final class Palette {
    static final int BLACK=Color.BLACK;
    static final int SURFACE1=Color.rgb(23,16,12);
    static final int SURFACE2=Color.rgb(34,23,17);
    static final int SURFACE3=Color.rgb(46,31,23);
    static final int HAIRLINE=Color.argb(36,251,226,184);
    static final int HAIRLINE_STRONG=Color.argb(66,251,226,184);
    /** Primary action. */
    static final int EMBER=Color.rgb(230,123,71);
    static final int EMBER_DEEP=Color.rgb(142,67,44);
    static final int EMBER_GLOW=Color.argb(61,230,123,71);
    /** Accent / waiting. */
    static final int GOLD=Color.rgb(239,195,109);
    static final int TEXT=Color.rgb(244,233,212);
    static final int MUTED=Color.rgb(189,169,149);
    static final int FAINT=Color.rgb(138,120,103);
    /** Good / direct-play / connected. */
    static final int GREEN=Color.rgb(168,189,140);
    /** Error / unsupported. */
    static final int RED=Color.rgb(214,111,88);
    /** Text on an ember fill. */
    static final int ON_EMBER=Color.rgb(36,19,12);

    private Palette(){}
}
