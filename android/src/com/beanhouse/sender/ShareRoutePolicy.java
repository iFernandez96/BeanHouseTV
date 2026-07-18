package com.beanhouse.sender;

/**
 * Pure share-intent routing + DIAL deep-link parsing (cycle 7 #28/#14 — Fable ruling +
 * DIAL-ASSESSMENT.md). Video shares keep riding the Cast flow; a shared http(s) URL goes to the
 * TV — DIAL deep-link for YouTube/Netflix (POST :8080/ws/app/&lt;App&gt; with a form payload),
 * TV browser + typed URL for everything else; plain text opens the Type face prefilled.
 * No android.* — host-tested.
 */
final class ShareRoutePolicy {
    static final int IGNORE=0,VIDEO_CAST=1,URL_TO_TV=2,TEXT_TO_TV=3;

    private ShareRoutePolicy(){}

    static int classify(String action,String mimeType,String extraText){
        boolean send="android.intent.action.SEND".equals(action);
        boolean sendMultiple="android.intent.action.SEND_MULTIPLE".equals(action);
        if(!send&&!sendMultiple)return IGNORE;
        if(mimeType!=null&&mimeType.startsWith("video/"))return VIDEO_CAST;
        if(sendMultiple)return VIDEO_CAST;   // multi-share is only ever the video flow
        if(mimeType==null||!mimeType.startsWith("text/"))return IGNORE;
        String text=extraText==null?null:extraText.trim();
        if(text==null||text.length()==0)return IGNORE;
        return isUrl(text)?URL_TO_TV:TEXT_TO_TV;
    }

    /** http/https only (case-insensitive), single token — ftp:/custom schemes are plain text. */
    static boolean isUrl(String text){
        if(text==null)return false;
        String trimmed=text.trim();
        if(trimmed.indexOf(' ')>=0||trimmed.indexOf('\n')>=0)return false;
        String lower=trimmed.toLowerCase(java.util.Locale.US);
        return lower.startsWith("http://")||lower.startsWith("https://");
    }

    // --- DIAL deep-link targets (#14). App names are the TV's DIAL registry names. ---

    /** DIAL app name for a shared URL ("YouTube"/"Netflix"), or null → browser fallback. */
    static String dialApp(String url){
        String id=youTubeVideoId(url);
        if(id!=null)return "YouTube";
        return netflixTitleId(url)!=null?"Netflix":null;
    }

    /** The DIAL POST form payload for a supported URL; null when the URL carries no content id. */
    static String dialPayload(String url){
        String yt=youTubeVideoId(url);
        if(yt!=null)return "v="+yt;
        String nf=netflixTitleId(url);
        return nf==null?null:"v="+nf;
    }

    /** youtube.com/watch?v=ID, youtu.be/ID, youtube.com/shorts/ID — the 11-char id charset only. */
    static String youTubeVideoId(String url){
        if(url==null)return null;
        String lower=url.toLowerCase(java.util.Locale.US);
        if(lower.indexOf("youtube.com/")<0&&lower.indexOf("youtu.be/")<0)return null;
        String id=paramValue(url,"v");
        if(id==null){
            id=pathSegmentAfter(url,"youtu.be/");
            if(id==null)id=pathSegmentAfter(url,"/shorts/");
        }
        return validToken(id,11,16)?id:null;
    }

    /** netflix.com/watch/TITLEID (digits). */
    static String netflixTitleId(String url){
        if(url==null||url.toLowerCase(java.util.Locale.US).indexOf("netflix.com/watch/")<0)return null;
        String id=pathSegmentAfter(url,"/watch/");
        if(id==null)return null;
        for(int i=0;i<id.length();i++)if(id.charAt(i)<'0'||id.charAt(i)>'9')return null;
        return id.length()>=5&&id.length()<=12?id:null;
    }

    private static String paramValue(String url,String name){
        int q=url.indexOf('?');
        if(q<0)return null;
        for(String pair:url.substring(q+1).split("&")){
            int eq=pair.indexOf('=');
            if(eq>0&&name.equals(pair.substring(0,eq)))return stripAfter(pair.substring(eq+1));
        }
        return null;
    }
    private static String pathSegmentAfter(String url,String marker){
        int at=url.indexOf(marker);
        if(at<0)return null;
        String rest=url.substring(at+marker.length());
        int end=rest.length();
        for(int i=0;i<rest.length();i++){char c=rest.charAt(i);if(c=='?'||c=='&'||c=='#'||c=='/'){end=i;break;}}
        return end==0?null:rest.substring(0,end);
    }
    private static String stripAfter(String value){
        int end=value.length();
        for(int i=0;i<value.length();i++){char c=value.charAt(i);if(c=='#'||c=='/'){end=i;break;}}
        return end==0?null:value.substring(0,end);
    }
    private static boolean validToken(String id,int min,int max){
        if(id==null||id.length()<min||id.length()>max)return false;
        for(int i=0;i<id.length();i++){
            char c=id.charAt(i);
            boolean ok=(c>='0'&&c<='9')||(c>='a'&&c<='z')||(c>='A'&&c<='Z')||c=='-'||c=='_';
            if(!ok)return false;
        }
        return true;
    }
}
