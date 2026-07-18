package com.beanhouse.sender;

/**
 * Pure decisions for the clipboard→TV paste chip (cycle 7 #28 — Fable ruling). The chip only
 * renders when the clipboard DESCRIPTION says text (no content read, no Android 12 toast); the
 * clipboard content itself is read only on the explicit tap, trimmed and capped to the
 * SendInputString wire limit, and never logged (length is the only loggable fact).
 * No android.* — host-tested.
 */
final class ClipboardSendPolicy {
    private ClipboardSendPolicy(){}

    /** Visible only on the Type face while the clipboard advertises text. */
    static boolean chipVisible(boolean clipboardHasTextMime,boolean onTypeFace){
        return clipboardHasTextMime&&onTypeFace;
    }

    /** Trimmed + wire-capped send text; null for null/whitespace (reject, no toast). */
    static String prepare(String raw){
        if(raw==null)return null;
        String trimmed=raw.trim();
        if(trimmed.length()==0)return null;
        return trimmed.length()>TvRemoteProtocol.TEXT_MAX_CHARS?trimmed.substring(0,TvRemoteProtocol.TEXT_MAX_CHARS):trimmed;
    }

    /** True when the send had to shorten the clip — drives the quiet "shortened" caption. */
    static boolean truncated(String raw){
        return raw!=null&&raw.trim().length()>TvRemoteProtocol.TEXT_MAX_CHARS;
    }
}
