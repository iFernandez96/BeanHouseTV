package com.beanhouse.sender;

public final class TvCapabilitiesTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    // Mirrors the real GET :8001/api/v2/ body from the ExampleTV (flags live in both the
    // device object and the escaped isSupport map).
    private static final String EXAMPLE_MAC="02"+":"+"00"+":"+"00"+":"+"00"+":"+"00"+":"+"01";
    private static final String BODY=
        "{\"device\":{\"modelName\":\"ExampleTV\",\"name\":\"Living Room TV\",\"OS\":\"Tizen\","
        +"\"wifiMac\":\""+EXAMPLE_MAC+"\",\"PowerState\":\"on\",\"TokenAuthSupport\":\"true\","
        +"\"VoiceSupport\":\"true\",\"GamePadSupport\":\"true\",\"ImeSyncedSupport\":\"true\"},"
        +"\"isSupport\":\"{\\\"DMP_available\\\":\\\"true\\\",\\\"FrameTVSupport\\\":\\\"false\\\","
        +"\\\"ImeSyncedSupport\\\":\\\"true\\\",\\\"remote_available\\\":\\\"true\\\","
        +"\\\"remote_touchPad\\\":\\\"true\\\",\\\"remote_voiceControl\\\":\\\"true\\\"}\","
        +"\"remote\":\"1.0\",\"type\":\"Samsung SmartTV\"}";

    public static void main(String[] args){
        TvCapabilities c=TvCapabilities.parse(BODY);
        check("ExampleTV".equals(c.model),"model parsed");
        check("Living Room TV".equals(c.name),"name parsed");
        check("on".equals(c.powerState),"power state parsed");
        check(EXAMPLE_MAC.equals(c.wifiMac),"mac parsed");
        check(c.tokenAuth,"TokenAuthSupport true");
        check(c.voice,"VoiceSupport true");
        check(c.imeSynced,"ImeSyncedSupport true");
        check(c.touchPad,"remote_touchPad true (from the escaped isSupport map)");
        check(c.gamePad,"GamePadSupport true");
        check(c.remoteAvailable,"remote_available true");

        // A false flag stays false; voice also honors the remote_voiceControl alias.
        TvCapabilities noVoice=TvCapabilities.parse(BODY.replace("\\\"remote_voiceControl\\\":\\\"true\\\"","\\\"remote_voiceControl\\\":\\\"false\\\"").replace("\"VoiceSupport\":\"true\"","\"VoiceSupport\":\"false\""));
        check(!noVoice.voice,"voice false when both voice flags are false");
        check(TvCapabilities.parse(BODY.replace("\"FrameTVSupport\\\":\\\"false","x")).imeSynced,"unrelated edits don't disturb ime flag");

        // Robust to junk / empty.
        check(TvCapabilities.parse(null)==TvCapabilities.UNKNOWN,"null body -> UNKNOWN");
        check(TvCapabilities.parse("")==TvCapabilities.UNKNOWN,"empty body -> UNKNOWN");
        TvCapabilities empty=TvCapabilities.parse("{\"device\":{}}");
        check(empty.model==null&&!empty.voice,"missing fields -> null/false, no crash");

        System.out.println("TvCapabilitiesTest passed: "+assertions+" assertions");
    }
}
