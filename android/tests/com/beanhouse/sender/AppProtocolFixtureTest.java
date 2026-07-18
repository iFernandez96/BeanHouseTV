package com.beanhouse.sender;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Cross-repo golden-fixture contract test (app-control-protocol.md §11). Parses every fixture in
 * docs/control-panel/fixtures/, validates each frame against the §2/§3/§4/§8 schemas, round-trips
 * every app-command frame through {@link AppCommands} (parse -> serialize -> parse, deep-equal),
 * and drives the real phone-side logic ({@link AppHelloGate}, {@link TelemetrySeqTracker}) with the
 * hello + telemetry fixtures so the fixtures and the implementation cannot drift apart.
 */
public final class AppProtocolFixtureTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    private static final Set<String> PHASES=new HashSet<String>(Arrays.asList("received","applied","failed","ignored","unsupported"));
    private static final Set<String> CHANNELS=new HashSet<String>(Arrays.asList("now-playing","screen","av-state","queue","health"));
    private static final String[] EXPECTED={
        "register-tv","register-sender","hello-modern","hello-future","no-hello-legacy",
        "cmd-dpad-right","cmd-dpad-enter","cmd-dpad-back","cmd-dpad-home","cmd-transport-toggle",
        "cmd-transport-pause-not-playing","cmd-transport-next-empty-queue","cmd-seek-delta","cmd-seek-to",
        "cmd-open-remote","cmd-open-path-missing","cmd-navigate-library","cmd-navigate-while-playing",
        "cmd-set-subtitle-off","cmd-set-subtitle-external","cmd-set-subtitle-size","cmd-set-audio-preset",
        "cmd-unknown-name","cmd-bad-args","cmd-dup-cid","cmd-retransmit-after-timeout","seek-to-coalesce",
        "command-after-peer-left","tel-now-playing-playing","tel-now-playing-paused","tel-now-playing-buffering",
        "tel-now-playing-idle","tel-position-tick","tel-screen","tel-av-state","tel-queue","tel-health",
        "tel-stale-seq","route-app-command-to-tv","route-app-ack-to-sender","route-app-ack-unknown-target",
        "route-telemetry-fanout","route-appcmd-from-tv-rejected","route-old-server-drops"};

    @SuppressWarnings("unchecked")
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        File dir=new File(args[0],"docs/control-panel/fixtures");
        File[] files=dir.listFiles(new java.io.FilenameFilter(){public boolean accept(File d,String n){return n.endsWith(".json");}});
        check(files!=null&&files.length==44,"exactly 44 golden fixtures are present");

        Set<String> names=new HashSet<String>();
        for(File f:files){
            Map<String,Object> fx=(Map<String,Object>)JsonLite.parse(new String(Files.readAllBytes(f.toPath()),StandardCharsets.UTF_8));
            check(fx.containsKey("name")&&fx.containsKey("direction")&&fx.containsKey("frame")&&fx.containsKey("expect"),f.getName()+" has name/direction/frame/expect");
            names.add((String)fx.get("name"));
            Map<String,Object> frame=(Map<String,Object>)fx.get("frame");
            validateFrame(frame,f.getName());
            // Extra command frames (dup-cid / retransmit / coalesce) round-trip too.
            Object more=fx.get("frames");
            if(more instanceof List)for(Object fr:(List<Object>)more)validateFrame((Map<String,Object>)fr,f.getName()+"#frames");
        }
        for(String e:EXPECTED)check(names.contains(e),"fixture present: "+e);

        crossCheckHello(args[0]);
        crossCheckTelemetrySeq(args[0]);

        System.out.println("AppProtocolFixtureTest passed: "+assertions+" assertions");
    }

    @SuppressWarnings("unchecked")
    private static void validateFrame(Map<String,Object> frame,String where){
        String type=(String)frame.get("type");
        check(type!=null,where+": frame has a type");
        if("app-command".equals(type)){
            String cid=(String)frame.get("cid");
            check(cid!=null&&cid.length()>=8&&cid.length()<=128,where+": app-command cid is 8..128 chars");
            check(frame.get("name") instanceof String,where+": app-command has a string name");
            roundTripCommand(frame,where);
        }else if("app-ack".equals(type)){
            check(PHASES.contains(frame.get("phase")),where+": app-ack phase is in the lifecycle set");
            check(frame.containsKey("targetConnectionId"),where+": app-ack carries a routing targetConnectionId");
        }else if("app-telemetry".equals(type)){
            check(CHANNELS.contains(frame.get("channel")),where+": telemetry channel is known");
            check(frame.get("seq") instanceof Long,where+": telemetry seq is an integer");
            check(frame.get("data") instanceof Map,where+": telemetry carries a data object");
        }else if("app-hello".equals(type)){
            check(frame.get("protocol") instanceof Map,where+": hello has a protocol block");
            check(frame.get("capabilities") instanceof Map,where+": hello has capabilities");
            Map<String,Object> p=(Map<String,Object>)frame.get("protocol");
            check(p.get("version") instanceof Long&&p.get("min") instanceof Long,where+": hello protocol version/min are ints");
        }
        // register / peer-* frames need no extra structure here.
    }

    @SuppressWarnings("unchecked")
    private static void roundTripCommand(Map<String,Object> frame,String where){
        String cid=(String)frame.get("cid"),name=(String)frame.get("name");
        Object args=frame.get("args");
        long ts=((Long)frame.get("ts")).longValue();
        String argsJson=args==null?null:JsonLite.serialize(args);
        String rebuilt=AppCommands.command(cid,name,argsJson,ts);
        Map<String,Object> reparsed=(Map<String,Object>)JsonLite.parse(rebuilt);
        check(JsonLite.deepEquals(frame,reparsed),where+": AppCommands round-trips the command frame byte-faithfully");
    }

    @SuppressWarnings("unchecked")
    private static Map<String,Object> readFrame(String root,String fixture)throws Exception{
        Map<String,Object> fx=(Map<String,Object>)JsonLite.parse(new String(Files.readAllBytes(new File(root,"docs/control-panel/fixtures/"+fixture+".json").toPath()),StandardCharsets.UTF_8));
        return (Map<String,Object>)fx.get("frame");
    }
    private static boolean flag(Map<String,Object> caps,String key){Object v=caps.get(key);return v instanceof Boolean&&(Boolean)v;}

    @SuppressWarnings("unchecked")
    private static RemoteCapabilities capsFrom(Map<String,Object> hello){
        Map<String,Object> p=(Map<String,Object>)hello.get("protocol"),app=(Map<String,Object>)hello.get("app"),c=(Map<String,Object>)hello.get("capabilities");
        Set<String> tel=new HashSet<String>();Object t=c.get("telemetry");if(t instanceof List)for(Object o:(List<Object>)t)tel.add((String)o);
        return new RemoteCapabilities((String)app.get("name"),(String)app.get("version"),(String)p.get("name"),
            ((Long)p.get("version")).intValue(),((Long)p.get("min")).intValue(),
            flag(c,"dpad"),flag(c,"transport"),flag(c,"seekTo"),flag(c,"open"),flag(c,"queue"),flag(c,"navigate"),flag(c,"scroll"),
            flag(c,"audioTracks"),flag(c,"subtitleOnOff"),flag(c,"subtitleDelay"),flag(c,"subtitleSize"),flag(c,"audioPreset"),tel);
    }

    private static void crossCheckHello(String root)throws Exception{
        // hello-modern drives the gate to enabled with the exact advertised capability gating.
        AppHelloGate g=new AppHelloGate();g.onPeerReady(0);
        check(g.onHello(capsFrom(readFrame(root,"hello-modern"))),"hello-modern is accepted by the gate");
        check(g.isEnabled()&&g.capable("dpad")&&g.capable("transport"),"hello-modern enables the app-remote and its controls");
        check(!g.capable("audioPreset")&&!g.capable("subtitleSize"),"hello-modern keeps preset/size gated off");
        check(g.effectiveProtocol()==1,"hello-modern negotiates protocol 1");
        // hello-future is forward-compatible: clamps protocol, lights up future capabilities.
        AppHelloGate f=new AppHelloGate();
        check(f.onHello(capsFrom(readFrame(root,"hello-future"))),"hello-future is accepted");
        check(f.effectiveProtocol()==1&&f.capable("audioPreset")&&f.capable("subtitleSize"),"hello-future clamps protocol but exposes new capabilities");
    }

    @SuppressWarnings("unchecked")
    private static void crossCheckTelemetrySeq(String root)throws Exception{
        TelemetrySeqTracker seq=new TelemetrySeqTracker();
        Map<String,Object> fresh=readFrame(root,"tel-now-playing-playing");
        Map<String,Object> stale=readFrame(root,"tel-stale-seq");
        check(seq.accept((String)fresh.get("channel"),((Long)fresh.get("seq")).longValue()),"the fresh now-playing frame is accepted");
        check(!seq.accept((String)stale.get("channel"),((Long)stale.get("seq")).longValue()),"the stale-seq fixture is dropped");
    }
}
