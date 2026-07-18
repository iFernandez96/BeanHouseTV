package com.beanhouse.sender;

public final class TvRemoteProtocolTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    // ms.channel.connect golden fixture, shape from tv-control-protocol.md §3.1 (live-probed set).
    private static final String CONNECT_WITH_TOKEN=
        "{\"event\":\"ms.channel.connect\",\"data\":{\"clients\":[{\"id\":\"7e1a\",\"connectTime\":1752686400123,"
        +"\"deviceName\":\"QmVhbkhvdXNl\",\"attributes\":{\"name\":\"QmVhbkhvdXNl\",\"token\":\"12345678\"}}],"
        +"\"id\":\"7e1a\",\"token\":\"12345678\"}}";
    private static final String CONNECT_NO_TOKEN=
        "{\"event\":\"ms.channel.connect\",\"data\":{\"clients\":[{\"id\":\"7e1a\",\"connectTime\":1752686400123,"
        +"\"deviceName\":\"QmVhbkhvdXNl\",\"attributes\":{\"name\":\"QmVhbkhvdXNl\"}}],\"id\":\"7e1a\"}}";
    private static final String UNAUTHORIZED="{\"event\":\"ms.channel.unauthorized\"}";

    public static void main(String[] args){
        // Base64 client name (matches android.util.Base64 NO_WRAP output).
        check(TvRemoteProtocol.base64Utf8("BeanHouse").equals("QmVhbkhvdXNl"),"BeanHouse encodes to QmVhbkhvdXNl");
        check(TvRemoteProtocol.base64Utf8("a").equals("YQ=="),"1-byte padding");
        check(TvRemoteProtocol.base64Utf8("ab").equals("YWI="),"2-byte padding");

        // Handshake path (tv-control-protocol.md §3.1): token-less first pair, token'd reconnect.
        check(TvRemoteProtocol.channelPath("BeanHouse",null)
            .equals("/api/v2/channels/samsung.remote.control?name=QmVhbkhvdXNl"),"first-pair path has no token param");
        check(TvRemoteProtocol.channelPath("BeanHouse","12345678")
            .equals("/api/v2/channels/samsung.remote.control?name=QmVhbkhvdXNl&token=12345678"),"paired path appends the token");
        check(TvRemoteProtocol.channelPath(null,null).contains("name=QmVhbkhvdXNl"),"null client name falls back to BeanHouse");
        check(TvRemoteProtocol.channelPath("BeanHouse","").indexOf("token")<0,"empty token is treated as unpaired");

        // sendKey frame builder — byte-exact against the spec §4 example.
        check(TvRemoteProtocol.clickFrame("KEY_VOLUP").equals(
            "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\"Click\",\"DataOfCmd\":\"KEY_VOLUP\","
            +"\"Option\":\"false\",\"TypeOfRemote\":\"SendRemoteKey\"}}"),"click frame is byte-exact per spec §4");
        check(TvRemoteProtocol.pressFrame("KEY_POWER").contains("\"Cmd\":\"Press\""),"press frame uses Cmd Press");
        check(TvRemoteProtocol.releaseFrame("KEY_POWER").contains("\"Cmd\":\"Release\""),"release frame uses Cmd Release");
        check(TvRemoteProtocol.pressFrame("KEY_POWER").contains("\"DataOfCmd\":\"KEY_POWER\""),"hold frames carry the key");

        // Key validation blocks injection and typos.
        check(TvRemoteProtocol.isValidKey("KEY_SOURCE"),"KEY_SOURCE is valid");
        check(TvRemoteProtocol.isValidKey("KEY_HDMI"),"KEY_HDMI is valid");
        check(!TvRemoteProtocol.isValidKey("KEY_"),"bare KEY_ prefix is invalid");
        check(!TvRemoteProtocol.isValidKey("key_volup"),"lowercase is invalid");
        check(!TvRemoteProtocol.isValidKey("KEY_A\"B"),"quote injection is invalid");
        check(!TvRemoteProtocol.isValidKey(null),"null key is invalid");
        boolean threw=false;
        try{TvRemoteProtocol.clickFrame("VOLUP");}catch(IllegalArgumentException expected){threw=true;}
        check(threw,"frame builder rejects a non-KEY_ code");

        // Text input frames (SendInputString/SendInputEnd): payload rides Base64 so arbitrary
        // user text (quotes, emoji) can never break the JSON frame.
        check(TvRemoteProtocol.textFrame("abc").equals(
            "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\"YWJj\","
            +"\"DataOfCmd\":\"base64\",\"TypeOfRemote\":\"SendInputString\"}}"),"text frame is byte-exact");
        check(TvRemoteProtocol.textFrame("say \"hi\"").contains("\"Cmd\":\""+TvRemoteProtocol.base64Utf8("say \"hi\"")+"\""),
            "quotes ride base64, never raw JSON");
        check(TvRemoteProtocol.inputEndFrame().equals(
            "{\"method\":\"ms.remote.control\",\"params\":{\"TypeOfRemote\":\"SendInputEnd\"}}"),"input-end frame is byte-exact");
        boolean textThrew=false;
        try{TvRemoteProtocol.textFrame("");}catch(IllegalArgumentException expected){textThrew=true;}
        check(textThrew,"empty text is rejected");
        textThrew=false;
        StringBuilder oversize=new StringBuilder();for(int i=0;i<=TvRemoteProtocol.TEXT_MAX_CHARS;i++)oversize.append('x');
        try{TvRemoteProtocol.textFrame(oversize.toString());}catch(IllegalArgumentException expected){textThrew=true;}
        check(textThrew,"oversize text is rejected (callers chunk)");

        // Pointer frames (ProcessMouseDevice): relative Move deltas + clicks, deltas clamped wire-side.
        check(TvRemoteProtocol.mouseMoveFrame(10,-5,1234).equals(
            "{\"method\":\"ms.remote.control\",\"params\":{\"Cmd\":\"Move\",\"Position\":{\"x\":10,"
            +"\"y\":-5,\"Time\":\"1234\"},\"TypeOfRemote\":\"ProcessMouseDevice\"}}"),"move frame is byte-exact");
        check(TvRemoteProtocol.mouseMoveFrame(5000,-5000,0).contains("\"x\":1000,\"y\":-1000"),"runaway deltas clamp to ±1000");
        check(TvRemoteProtocol.mouseMoveFrame(0,0,-9).contains("\"Time\":\"0\""),"negative clock clamps to zero");
        check(TvRemoteProtocol.mouseClickFrame(true,7).contains("\"Cmd\":\"LeftClick\""),"left click frame");
        check(TvRemoteProtocol.mouseClickFrame(false,7).contains("\"Cmd\":\"RightClick\""),"right click frame");
        check(TvRemoteProtocol.mouseClickFrame(true,7).contains("\"TypeOfRemote\":\"ProcessMouseDevice\""),"clicks ride the mouse plane");

        // Event detection.
        check(TvRemoteProtocol.isChannelConnect(CONNECT_WITH_TOKEN),"connect frame detected");
        check(TvRemoteProtocol.isChannelConnect(CONNECT_NO_TOKEN),"token-less connect frame detected");
        check(TvRemoteProtocol.isUnauthorized(UNAUTHORIZED),"unauthorized frame detected");
        check(!TvRemoteProtocol.isChannelConnect(UNAUTHORIZED),"unauthorized is not connect");
        check(!TvRemoteProtocol.isChannelConnect("{\"method\":\"ms.remote.control\"}"),"key frame is not connect");

        // Token extraction (spec §3.1: data.token, 8-digit string).
        check("12345678".equals(TvRemoteProtocol.extractToken(CONNECT_WITH_TOKEN)),"token extracted from the connect frame");
        check(TvRemoteProtocol.extractToken(CONNECT_NO_TOKEN)==null,"no token before the on-TV Allow");
        check(TvRemoteProtocol.extractToken(null)==null,"null frame yields no token");
        check("87654321".equals(TvRemoteProtocol.extractToken("{\"event\":\"ms.channel.connect\",\"data\":{\"token\":87654321}}")),
            "bare-number token tolerated");
        check(TvRemoteProtocol.extractToken("{\"data\":{\"token\":\"\"}}")==null,"empty token treated as absent");

        // TV IME focus events (#11).
        String imeStart="{\"event\":\"ms.remote.imeStart\",\"data\":{\"label\":\"Search\",\"value\":\"aGVsbG8=\"}}";
        String imeEnd="{\"event\":\"ms.remote.imeEnd\",\"data\":{}}";
        check(TvRemoteProtocol.isImeStart(imeStart),"imeStart detected");
        check(TvRemoteProtocol.isImeEnd(imeEnd),"imeEnd detected");
        check(TvRemoteProtocol.isImeEvent(imeStart)&&TvRemoteProtocol.isImeEvent(imeEnd),"ime events classified");
        check(!TvRemoteProtocol.isImeEvent(UNAUTHORIZED),"unauthorized is not an ime event");
        check("Search".equals(TvRemoteProtocol.imeFieldLabel(imeStart)),"field label extracted");
        check(TvRemoteProtocol.imeFieldLabel(imeEnd)==null,"missing label yields null");
        check("hello".equals(TvRemoteProtocol.imeFieldValue(imeStart)),"base64 field value decoded");
        check("plain words".equals(TvRemoteProtocol.imeFieldValue("{\"event\":\"ms.remote.imeStart\",\"data\":{\"value\":\"plain words\"}}")),
            "non-base64 value passes through raw");
        check("Films".equals(TvRemoteProtocol.imeFieldLabel("{\"event\":\"ms.remote.imeStart\",\"data\":{\"title\":\"Films\"}}")),
            "title fallback for the label");
        // Base64 decode round-trips the encoder and rejects junk.
        check("hello".equals(TvRemoteProtocol.decodeBase64Utf8(TvRemoteProtocol.base64Utf8("hello"))),"decode round-trips encode");
        check("¡bæn!".equals(TvRemoteProtocol.decodeBase64Utf8(TvRemoteProtocol.base64Utf8("¡bæn!"))),"multibyte round-trips");
        check(TvRemoteProtocol.decodeBase64Utf8("not base64!")==null,"junk is not decoded");
        check(TvRemoteProtocol.decodeBase64Utf8("abc")==null,"bad length is not decoded");

        System.out.println("TvRemoteProtocolTest passed: "+assertions+" assertions");
    }
}
