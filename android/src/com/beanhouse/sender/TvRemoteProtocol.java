package com.beanhouse.sender;

/**
 * Pure wire builders/parsers for the Samsung remote channel on wss:8002
 * (tv-control-protocol.md §3–§4): the handshake path with Base64 client name + optional token,
 * the {@code ms.remote.control} key frames, and the {@code ms.channel.connect} token extraction.
 * No android.* / org.json so every byte of the wire contract is host-tested; the transport lives
 * in {@link TvRemoteClient}. The Base64 encoder is local because android.util.Base64 does not
 * exist on the host and java.util.Base64 is API 26+ (minSdk is 23).
 */
final class TvRemoteProtocol {
    static final String CLIENT_NAME_DEFAULT="BeanHouse";
    static final int REMOTE_PORT=8002;
    static final String CHANNEL_PATH="/api/v2/channels/samsung.remote.control";
    static final String EVENT_CONNECT="ms.channel.connect";
    static final String EVENT_UNAUTHORIZED="ms.channel.unauthorized";
    private static final String B64="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    private TvRemoteProtocol(){}

    /** Handshake request path: {@code ...?name=<base64(clientName)>[&token=<token>]}. First pair omits the token. */
    static String channelPath(String clientName,String token){
        String name=clientName==null||clientName.length()==0?CLIENT_NAME_DEFAULT:clientName;
        StringBuilder b=new StringBuilder(CHANNEL_PATH).append("?name=").append(base64Utf8(name));
        if(token!=null&&token.length()>0)b.append("&token=").append(token);
        return b.toString();
    }

    /** One normal key press ({@code Cmd:"Click"}), e.g. KEY_POWER / KEY_SOURCE / KEY_UP. */
    static String clickFrame(String key){return keyFrame("Click",key);}
    /** Start of a press-and-hold; pair with {@link #releaseFrame} for the same key. */
    static String pressFrame(String key){return keyFrame("Press",key);}
    /** End of a press-and-hold started by {@link #pressFrame}. */
    static String releaseFrame(String key){return keyFrame("Release",key);}

    static String keyFrame(String cmd,String key){
        if(!isValidKey(key))throw new IllegalArgumentException("Invalid Samsung key code: "+key);
        return "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\""+cmd+"\",\"DataOfCmd\":\""+key
            +"\",\"Option\":\"false\",\"TypeOfRemote\":\"SendRemoteKey\"}}";
    }

    // --- Text input (SendInputString): types into whatever text field the TV has focused. ---

    /** Longest single send — Samsung IME buffers are small; longer strings should be chunked by the caller. */
    static final int TEXT_MAX_CHARS=250;

    /**
     * One text send ({@code TypeOfRemote:"SendInputString"}): the payload rides Base64 in {@code Cmd},
     * so arbitrary user text (quotes, emoji, newlines) can never break the JSON frame.
     */
    static String textFrame(String text){
        if(text==null||text.length()==0||text.length()>TEXT_MAX_CHARS)
            throw new IllegalArgumentException("Text must be 1.."+TEXT_MAX_CHARS+" chars");
        return "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\""+base64Utf8(text)
            +"\",\"DataOfCmd\":\"base64\",\"TypeOfRemote\":\"SendInputString\"}}";
    }

    /** Closes the TV-side IME session after {@link #textFrame} sends (the "Done" of the exchange). */
    static String inputEndFrame(){
        return "{\"method\":\"ms.remote.control\",\"params\":{\"TypeOfRemote\":\"SendInputEnd\"}}";
    }

    // --- Pointer (ProcessMouseDevice): drives the TV's on-screen cursor with relative deltas. ---

    /** One relative cursor move; deltas are clamped wire-side so a runaway gesture cannot fling the cursor. */
    static String mouseMoveFrame(int dx,int dy,long timeMs){
        int cx=clampDelta(dx),cy=clampDelta(dy);
        return "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\"Move\",\"Position\":{\"x\":"+cx
            +",\"y\":"+cy+",\"Time\":\""+Math.max(0,timeMs)+"\"},\"TypeOfRemote\":\"ProcessMouseDevice\"}}";
    }

    /** Cursor click at the current position ({@code Cmd:"LeftClick"} / {@code "RightClick"}). */
    static String mouseClickFrame(boolean left,long timeMs){
        return "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\""+(left?"LeftClick":"RightClick")
            +"\",\"Position\":{\"x\":0,\"y\":0,\"Time\":\""+Math.max(0,timeMs)+"\"},\"TypeOfRemote\":\"ProcessMouseDevice\"}}";
    }

    private static int clampDelta(int delta){return delta<-1000?-1000:delta>1000?1000:delta;}

    /** {@code ^KEY_[A-Z0-9_]+$} — the same guard the offline audit driver enforces; blocks frame injection. */
    static boolean isValidKey(String key){
        if(key==null||key.length()<5||!key.startsWith("KEY_"))return false;
        for(int i=4;i<key.length();i++){char c=key.charAt(i);if(!((c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='_'))return false;}
        return true;
    }

    static String eventOf(String frame){return JsonField.stringValue(frame,"event");}
    static boolean isChannelConnect(String frame){return EVENT_CONNECT.equals(eventOf(frame));}
    static boolean isUnauthorized(String frame){return EVENT_UNAUTHORIZED.equals(eventOf(frame));}

    // --- TV IME focus events (#11, ImeSyncedSupport panels). Wire names per the community-documented
    // Samsung remote channel; the payload shape is defensively scanned (label/title, value possibly
    // base64) and every unknown ms.* event NAME is logged live by the client so the real firmware
    // format can be confirmed on-device. Field values are never logged.
    static final String EVENT_IME_START="ms.remote.imeStart";
    static final String EVENT_IME_UPDATE="ms.remote.imeUpdate";
    static final String EVENT_IME_END="ms.remote.imeEnd";
    static boolean isImeStart(String frame){return EVENT_IME_START.equals(eventOf(frame));}
    static boolean isImeUpdate(String frame){return EVENT_IME_UPDATE.equals(eventOf(frame));}
    static boolean isImeEnd(String frame){return EVENT_IME_END.equals(eventOf(frame));}
    static boolean isImeEvent(String frame){return isImeStart(frame)||isImeUpdate(frame)||isImeEnd(frame);}

    /** The TV field's label/title if the event carries one; null otherwise. */
    static String imeFieldLabel(String frame){
        if(frame==null)return null;
        String label=JsonField.stringValue(frame,"label");
        if(label==null||label.length()==0)label=JsonField.stringValue(frame,"title");
        return label==null||label.length()==0?null:label;
    }

    /** The TV field's current value (prefill); tries a clean base64 decode first (SendInputString symmetry). */
    static String imeFieldValue(String frame){
        if(frame==null)return null;
        String value=JsonField.stringValue(frame,"value");
        if(value==null||value.length()==0)value=JsonField.stringValue(frame,"text");
        if(value==null||value.length()==0)return null;
        String decoded=decodeBase64Utf8(value);
        return decoded!=null?decoded:value;
    }

    /** Strict RFC 4648 decode of {@link #base64Utf8} output; null when the input is not valid base64. */
    static String decodeBase64Utf8(String text){
        if(text==null||text.length()==0||text.length()%4!=0)return null;
        int pad=text.endsWith("==")?2:text.endsWith("=")?1:0;
        byte[] out=new byte[text.length()/4*3-pad];
        int at=0;
        for(int i=0;i<text.length();i+=4){
            int chunk=0,chars=0;
            for(int j=0;j<4;j++){
                char c=text.charAt(i+j);
                if(c=='='){if(i+4<text.length()||j<2)return null;chunk<<=6;continue;}
                int v=B64.indexOf(c);
                if(v<0)return null;
                chunk=(chunk<<6)|v;chars++;
            }
            for(int j=0;j<chars-1&&at<out.length;j++)out[at++]=(byte)((chunk>>(16-8*j))&255);
        }
        try{return new String(out,"UTF-8");}catch(Exception error){return null;}
    }

    /**
     * The pairing token from an {@code ms.channel.connect} frame (tv-control-protocol.md §3.1):
     * {@code data.token}, an 8-digit string (also mirrored under clients[].attributes with the
     * same value, so first-occurrence scanning is safe). Tolerates a bare-number token on odd
     * firmwares. Null when the frame carries no token (pairing not yet allowed / denied).
     */
    static String extractToken(String frame){
        if(frame==null)return null;
        String token=JsonField.scalarValue(frame,"token");
        return token==null||token.length()==0?null:token;
    }

    /** RFC 4648 Base64 (with padding, no wrap) of the UTF-8 bytes — matches android.util.Base64.NO_WRAP output. */
    static String base64Utf8(String text){
        byte[] in;
        try{in=text.getBytes("UTF-8");}catch(Exception error){throw new IllegalStateException("UTF-8 unsupported",error);}
        StringBuilder b=new StringBuilder(((in.length+2)/3)*4);
        for(int i=0;i<in.length;i+=3){
            int chunk=(in[i]&255)<<16,n=1;
            if(i+1<in.length){chunk|=(in[i+1]&255)<<8;n++;}
            if(i+2<in.length){chunk|=in[i+2]&255;n++;}
            b.append(B64.charAt((chunk>>18)&63)).append(B64.charAt((chunk>>12)&63));
            b.append(n>1?B64.charAt((chunk>>6)&63):'=').append(n>2?B64.charAt(chunk&63):'=');
        }
        return b.toString();
    }
}
