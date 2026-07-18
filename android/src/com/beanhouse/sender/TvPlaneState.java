package com.beanhouse.sender;

/**
 * Immutable TV-plane (Samsung control) health snapshot for the ControlStore/UI wave: can the
 * phone reach :8001, is the remote channel paired, is BeanHouseTV foregrounded, which catalog
 * app the TV is showing instead, what the TV advertises it can do, and what broke last. Distinct
 * from {@link TvState} (the power/volume/input value mirror) — this gates buttons, gates the
 * capability-dependent features (voice / auto-keyboard), feeds the diagnostics card, and drives
 * the just-in-time pairing card. Pure value type; {@link TvController} publishes it.
 */
final class TvPlaneState {
    static final TvPlaneState INITIAL=new TvPlaneState(false,TvPairingPolicy.NEEDS_PAIRING,false,null,TvCapabilities.UNKNOWN,null,false,null,null);
    final boolean reachable;     // :8001 device-info answered recently
    final int pairingState;      // TvPairingPolicy.* — NEEDS_PAIRING drives the just-in-time pairing card
    final boolean appVisible;    // BeanHouseTV confirmed foregrounded (visible:true)
    final String foregroundApp;  // catalog app label the TV is showing when it is NOT BeanHouse; null = unknown/none
    final TvCapabilities capabilities;  // what the TV advertises (voice/ime/pointer/token); UNKNOWN until first probe
    final String lastError;      // human-readable last failure, null when the last action succeeded
    final boolean imeFocused;    // a TV text field currently holds IME focus (#11; ImeSyncedSupport)
    final String imeLabel;       // that field's label/title if the TV provided one; NEVER logged
    final String imeValue;       // that field's current value (prefill); NEVER logged

    TvPlaneState(boolean reachable,int pairingState,boolean appVisible,String foregroundApp,TvCapabilities capabilities,String lastError,boolean imeFocused,String imeLabel,String imeValue){
        this.reachable=reachable;this.pairingState=pairingState;this.appVisible=appVisible;this.foregroundApp=foregroundApp;
        this.capabilities=capabilities==null?TvCapabilities.UNKNOWN:capabilities;this.lastError=lastError;
        this.imeFocused=imeFocused;this.imeLabel=imeLabel;this.imeValue=imeValue;
    }

    boolean paired(){return TvPairingPolicy.canSendKeys(pairingState);}

    TvPlaneState withReachable(boolean nowReachable){return new TvPlaneState(nowReachable,pairingState,appVisible,foregroundApp,capabilities,lastError,imeFocused,imeLabel,imeValue);}
    TvPlaneState withPairingState(int nowPairing){return new TvPlaneState(reachable,nowPairing,appVisible,foregroundApp,capabilities,lastError,imeFocused,imeLabel,imeValue);}
    TvPlaneState withAppVisible(boolean nowVisible){return new TvPlaneState(reachable,pairingState,nowVisible,foregroundApp,capabilities,lastError,imeFocused,imeLabel,imeValue);}
    TvPlaneState withForegroundApp(String nowForeground){return new TvPlaneState(reachable,pairingState,appVisible,nowForeground,capabilities,lastError,imeFocused,imeLabel,imeValue);}
    TvPlaneState withCapabilities(TvCapabilities caps){return new TvPlaneState(reachable,pairingState,appVisible,foregroundApp,caps,lastError,imeFocused,imeLabel,imeValue);}
    TvPlaneState withError(String error){return new TvPlaneState(reachable,pairingState,appVisible,foregroundApp,capabilities,error,imeFocused,imeLabel,imeValue);}
    TvPlaneState withIme(boolean focused,String label,String value){return new TvPlaneState(reachable,pairingState,appVisible,foregroundApp,capabilities,lastError,focused,label,value);}
}
