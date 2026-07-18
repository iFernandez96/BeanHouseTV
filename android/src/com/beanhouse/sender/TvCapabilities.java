package com.beanhouse.sender;

/**
 * Immutable snapshot of what a Samsung TV advertises about itself, parsed from the token-less
 * {@code GET :8001/api/v2/} device-info body (the {@code device} object plus its nested
 * {@code isSupport} map). Two jobs: it feeds the diagnostics card, and it gates the capability-
 * dependent Remote features so the UI only offers what THIS panel actually supports (e.g. the
 * voice affordance appears only when {@link #voice} is true). Pure — no android.*, host-tested.
 */
final class TvCapabilities {
    static final TvCapabilities UNKNOWN=new TvCapabilities(null,null,null,null,false,false,false,false,false,false);

    final String model,name,powerState,wifiMac;
    final boolean tokenAuth;     // TokenAuthSupport — pairing/token flow supported
    final boolean voice;         // VoiceSupport / remote_voiceControl — voice search into the TV
    final boolean imeSynced;     // ImeSyncedSupport — TV emits IME-focus events (auto-keyboard)
    final boolean touchPad;      // remote_touchPad — cursor/pointer input supported
    final boolean gamePad;       // GamePadSupport
    final boolean remoteAvailable; // remote_available — the wss remote channel is offered at all

    TvCapabilities(String model,String name,String powerState,String wifiMac,boolean tokenAuth,boolean voice,
                   boolean imeSynced,boolean touchPad,boolean gamePad,boolean remoteAvailable){
        this.model=model;this.name=name;this.powerState=powerState;this.wifiMac=wifiMac;
        this.tokenAuth=tokenAuth;this.voice=voice;this.imeSynced=imeSynced;this.touchPad=touchPad;
        this.gamePad=gamePad;this.remoteAvailable=remoteAvailable;
    }

    /** Parse the device-info body. Capability flags live in the (escaped) {@code isSupport} map AND
     *  sometimes the top-level device object, so flag scanning runs over the unescaped text. */
    static TvCapabilities parse(String body){
        if(body==null||body.length()==0)return UNKNOWN;
        String flat=body.replace("\\","");   // collapse the escaped isSupport JSON so flags scan uniformly
        return new TvCapabilities(
            firstString(body,"modelName"),
            firstString(body,"name"),
            firstString(body,"PowerState"),
            firstString(body,"wifiMac"),
            flag(flat,"TokenAuthSupport"),
            flag(flat,"VoiceSupport")||flag(flat,"remote_voiceControl"),
            flag(flat,"ImeSyncedSupport"),
            flag(flat,"remote_touchPad"),
            flag(flat,"GamePadSupport"),
            flag(flat,"remote_available"));
    }

    /** A capability flag is present as {@code "<key>":"true"} (Samsung sends booleans as quoted strings). */
    private static boolean flag(String text,String key){
        return text.indexOf("\""+key+"\":\"true\"")>=0;
    }

    /** First {@code "<key>":"<value>"} string value in the body; null when absent or empty. */
    private static String firstString(String body,String key){
        String needle="\""+key+"\":\"";
        int at=body.indexOf(needle);
        if(at<0)return null;
        int start=at+needle.length(),end=body.indexOf('"',start);
        if(end<0)return null;
        String value=body.substring(start,end);
        return value.length()==0?null:value;
    }
}
