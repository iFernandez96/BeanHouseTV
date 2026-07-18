package com.beanhouse.sender;

/** Host tests for {@link ShareRoutePolicy} — #28/#14 share routing + DIAL deep-link parsing. */
public final class ShareRoutePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        String SEND="android.intent.action.SEND",MULTI="android.intent.action.SEND_MULTIPLE";
        check(ShareRoutePolicy.classify(SEND,"video/mp4",null)==ShareRoutePolicy.VIDEO_CAST,"video share casts");
        check(ShareRoutePolicy.classify(MULTI,"video/mp4",null)==ShareRoutePolicy.VIDEO_CAST,"multi video casts");
        check(ShareRoutePolicy.classify(SEND,"text/plain","https://youtube.com/watch?v=dQw4w9WgXcQ")==ShareRoutePolicy.URL_TO_TV,"url routes to the TV");
        check(ShareRoutePolicy.classify(SEND,"text/plain","just some words")==ShareRoutePolicy.TEXT_TO_TV,"plain text prefills the Type face");
        check(ShareRoutePolicy.classify(SEND,"text/plain","ftp://x.example/file")==ShareRoutePolicy.TEXT_TO_TV,"ftp is text, not a TV url");
        check(ShareRoutePolicy.classify(SEND,"text/plain","   ")==ShareRoutePolicy.IGNORE,"whitespace-only ignored");
        check(ShareRoutePolicy.classify(SEND,"text/plain",null)==ShareRoutePolicy.IGNORE,"null text ignored");
        check(ShareRoutePolicy.classify("android.intent.action.VIEW","text/plain","x")==ShareRoutePolicy.IGNORE,"non-share actions ignored");
        check(ShareRoutePolicy.classify(SEND,null,"hello")==ShareRoutePolicy.IGNORE,"null mime ignored");

        check(ShareRoutePolicy.isUrl("HTTPS://Example.com/a"),"scheme is case-insensitive");
        check(!ShareRoutePolicy.isUrl("https://a b.com"),"spaces disqualify");

        // YouTube ids.
        check("dQw4w9WgXcQ".equals(ShareRoutePolicy.youTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")),"watch?v id");
        check("dQw4w9WgXcQ".equals(ShareRoutePolicy.youTubeVideoId("https://youtu.be/dQw4w9WgXcQ?si=abc")),"youtu.be id");
        check("dQw4w9WgXcQ".equals(ShareRoutePolicy.youTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")),"shorts id");
        check(ShareRoutePolicy.youTubeVideoId("https://www.youtube.com/")==null,"bare youtube has no id");
        check(ShareRoutePolicy.youTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ")==null,"non-youtube host rejected");

        // Netflix ids.
        check("81234567".equals(ShareRoutePolicy.netflixTitleId("https://www.netflix.com/watch/81234567?trackId=1")),"netflix watch id");
        check(ShareRoutePolicy.netflixTitleId("https://www.netflix.com/title/browse")==null,"non-watch netflix rejected");
        check(ShareRoutePolicy.netflixTitleId("https://www.netflix.com/watch/abc")==null,"non-numeric title rejected");

        // DIAL routing.
        check("YouTube".equals(ShareRoutePolicy.dialApp("https://youtu.be/dQw4w9WgXcQ")),"youtube dials");
        check("Netflix".equals(ShareRoutePolicy.dialApp("https://www.netflix.com/watch/81234567")),"netflix dials");
        check(ShareRoutePolicy.dialApp("https://example.com/page")==null,"arbitrary url falls back to the browser");
        check("v=dQw4w9WgXcQ".equals(ShareRoutePolicy.dialPayload("https://youtu.be/dQw4w9WgXcQ")),"youtube payload");
        check("v=81234567".equals(ShareRoutePolicy.dialPayload("https://www.netflix.com/watch/81234567")),"netflix payload");

        // Clipboard policy (co-tested: same task).
        check(ClipboardSendPolicy.chipVisible(true,true)&&!ClipboardSendPolicy.chipVisible(true,false)&&!ClipboardSendPolicy.chipVisible(false,true),"chip visibility");
        check(ClipboardSendPolicy.prepare("  hi  ").equals("hi"),"clip trimmed");
        check(ClipboardSendPolicy.prepare("   ")==null&&ClipboardSendPolicy.prepare(null)==null,"blank clip rejected");
        StringBuilder big=new StringBuilder();for(int i=0;i<300;i++)big.append('x');
        check(ClipboardSendPolicy.prepare(big.toString()).length()==TvRemoteProtocol.TEXT_MAX_CHARS,"clip capped at the wire limit");
        check(ClipboardSendPolicy.truncated(big.toString())&&!ClipboardSendPolicy.truncated("short"),"truncation flag");

        System.out.println("ShareRoutePolicyTest passed: "+assertions+" assertions");
    }
}
