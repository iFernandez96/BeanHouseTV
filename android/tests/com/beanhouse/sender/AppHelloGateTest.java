package com.beanhouse.sender;

import java.util.Arrays;
import java.util.HashSet;

public final class AppHelloGateTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    private static RemoteCapabilities caps(int version,int min,boolean audioPreset,boolean subtitleSize){
        return new RemoteCapabilities("BeanHouseTV","0.6.1","beanhouse-app-remote",version,min,
            true,true,true,true,true,true,true,true,true,true,subtitleSize,audioPreset,
            new HashSet<String>(Arrays.asList("now-playing","screen","av-state","queue","health")));
    }

    public static void main(String[] args){
        AppHelloGate g=new AppHelloGate();
        check(!g.isEnabled(),"app-remote is disabled before any hello");

        // TV peer ready but no hello within 2s -> legacy/disabled.
        g.onPeerReady(0);
        check(!g.isEnabled(),"peer-ready alone does not enable the app-remote");
        check(!g.legacyTimedOut(1999),"the legacy deadline has not elapsed before 2s");
        check(g.legacyTimedOut(2000),"no hello within 2s marks the TV app legacy");

        // A valid modern hello enables it and gates per-capability.
        check(g.onHello(caps(1,1,false,false)),"a valid protocol-1 hello is accepted");
        check(g.isEnabled(),"a valid hello enables the app-remote");
        check(!g.legacyTimedOut(999999),"a hello clears the legacy deadline");
        check(g.capable("dpad")&&g.capable("transport"),"advertised capabilities gate their controls on");
        check(!g.capable("audioPreset")&&!g.capable("subtitleSize"),"unadvertised capabilities stay gated off");
        check(g.effectiveProtocol()==1,"effective protocol is the negotiated minimum");

        // Forward-compat: a future protocol-2 hello clamps to the panel protocol.
        AppHelloGate f=new AppHelloGate();
        check(f.onHello(caps(2,1,true,true)),"a newer TV hello is accepted");
        check(f.effectiveProtocol()==1,"panel clamps down to its own protocol");
        check(f.capable("audioPreset")&&f.capable("subtitleSize"),"future capabilities light up when advertised");

        // A hello whose min exceeds the panel protocol is refused.
        AppHelloGate old=new AppHelloGate();
        check(!old.onHello(caps(2,2,true,true)),"a hello requiring a newer panel is refused");
        check(!old.isEnabled(),"a refused hello leaves the app-remote disabled");

        // peer-left ends the session and closes the gate.
        g.onPeerLeft();
        check(!g.isEnabled()&&g.capabilities()==null,"peer-left resets the gate for a fresh session");

        // Cycle-7 logging spec §3: legacy-timeout diagnosis + late-hello-after-timeout narrative.
        check("legacy_app_telemetry_without_hello".equals(AppHelloGate.helloTimeoutDiagnosis(3)),"telemetry seen while gated means a legacy widget");
        check("tv_app_dead_or_hello_lost".equals(AppHelloGate.helloTimeoutDiagnosis(0)),"zero telemetry frames means the TV app is dead or the hello was lost");
        AppHelloGate late=new AppHelloGate();
        check(late.peerReadyAt()==-1,"no deadline armed before peer-ready");
        late.onPeerReady(1000);
        check(late.peerReadyAt()==1000,"peer-ready arms the waited-ms baseline");
        check(late.legacyTimedOut(1000+AppHelloGate.HELLO_TIMEOUT_MS),"the deadline fires without a hello");
        check(late.onHello(caps(1,1,false,false)),"a late hello is still accepted after the timeout");
        check(late.isEnabled()&&!late.legacyTimedOut(999999),"a late hello re-enables the gate and clears the deadline");

        System.out.println("AppHelloGateTest passed: "+assertions+" assertions");
    }
}
