package com.beanhouse.sender;

import java.net.Socket;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Samsung remote-key client: {@code wss://<tv>:8002/api/v2/channels/samsung.remote.control}
 * (tv-control-protocol.md §3–§4). Reuses the battle-tested {@link WebSocketConnection} transport
 * (reconnect backoff, heartbeat, epoch fencing) by overriding {@link #createSocket()} with an
 * SSLSocket from a trust-all context — the TV serves a self-signed cert, and this permissive
 * TrustManager is scoped to THIS client instance / the TV host ONLY (reliability-security.md §7);
 * it must never be shared with any other network call. {@link #requestPath()} recomputes the
 * query per connect so the token minted by the on-TV Allow rides the next reconnect.
 * Wire formats and pairing transitions live in the host-tested {@link TvRemoteProtocol} /
 * {@link TvPairingPolicy}; the token itself is never logged.
 */
final class TvRemoteClient extends WebSocketConnection {
    /** Pairing-state callbacks fire on transport threads; the UI wave marshals to main. States are {@link TvPairingPolicy} constants. */
    interface PairingListener { void onPairingState(int pairingState); }
    /** TV IME focus events (#11). Fires on transport threads; label/value are field content — never log them. */
    interface ImeListener { void onImeEvent(boolean focused,String label,String value); }
    private volatile ImeListener imeListener;
    void setImeListener(ImeListener listener){imeListener=listener;}

    private final SecureTokenStore store;
    private final String host;
    private final String duid;
    private final PairingListener pairingListener;
    private volatile int pairingState;
    private volatile boolean channelOpen;
    private volatile boolean started;
    // TV browser IME focus (#11 / hack-audit F5/F7): true while a TV text field (address bar) holds
    // focus. Waiters wake on the readiness monitor so a shared-URL type can await focus, not a blind sleep.
    private volatile boolean imeFocused;
    // Channel-readiness monitor (#22 L3): waiters wake on ANY open/close/pairing transition
    // instead of sleeping out a fixed poll interval.
    private final Object readyLock=new Object();
    private volatile SSLSocketFactory tvOnlySocketFactory;

    TvRemoteClient(TvEndpoint endpoint,SecureTokenStore store,PairingListener pairingListener){this(endpoint,store,pairingListener,new Relay());}

    private TvRemoteClient(TvEndpoint endpoint,SecureTokenStore store,PairingListener pairingListener,Relay relay){
        super(new String[]{endpoint.host},TvRemoteProtocol.REMOTE_PORT,TvRemoteProtocol.CHANNEL_PATH,"tvremote","TvRemote",relay);
        this.store=store;this.host=endpoint.host;this.duid=endpoint.duid;this.pairingListener=pairingListener;
        this.pairingState=TvPairingPolicy.initial(store.isPaired());
        relay.target=new ChannelListener();
    }

    /**
     * Trust-all TLS scoped to the TV's self-signed cert on 8002 — the documented, deliberate
     * exception for the Samsung remote (LAN/tailnet only). The factory is per-instance and only
     * ever dials {@code host}; do not lift it anywhere else.
     */
    @Override protected Socket createSocket()throws Exception{
        SSLSocketFactory factory=tvOnlySocketFactory;
        if(factory==null){
            X509TrustManager trustTvSelfSigned=new X509TrustManager(){
                public void checkClientTrusted(X509Certificate[] chain,String authType){}
                public void checkServerTrusted(X509Certificate[] chain,String authType){}
                public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            };
            SSLContext context=SSLContext.getInstance("TLS");
            context.init(null,new TrustManager[]{trustTvSelfSigned},new SecureRandom());
            factory=context.getSocketFactory();
            tvOnlySocketFactory=factory;
        }
        return factory.createSocket();
    }

    /** Rebuilt per connect: first pair goes token-less (raising the on-TV Allow), later connects carry the stored token. */
    @Override protected String requestPath(){return TvRemoteProtocol.channelPath(store.clientName(),store.token());}

    @Override void start(){started=true;setPairingState(TvPairingPolicy.onConnectStarted());super.start();}
    @Override void stop(){started=false;super.stop();channelOpen=false;imeFocused=false;setPairingState(TvPairingPolicy.onSocketClosed(false,store.isPaired()));}

    /** One key click ({@code KEY_*}); true when the frame was queued on a live channel. Fire-and-forget — the TV does not ack keys. */
    boolean sendKey(String key){return send(TvRemoteProtocol.clickFrame(key));}
    /** Press half of press-and-hold; pair with {@link #releaseKey}. */
    boolean pressKey(String key){return send(TvRemoteProtocol.pressFrame(key));}
    boolean releaseKey(String key){return send(TvRemoteProtocol.releaseFrame(key));}
    /** Types into the TV's focused text field (SendInputString); fire-and-forget like keys. */
    boolean sendText(String text){return send(TvRemoteProtocol.textFrame(text));}
    /** Ends the TV-side IME session after {@link #sendText}. */
    boolean endTextInput(){return send(TvRemoteProtocol.inputEndFrame());}
    /** One relative cursor move (ProcessMouseDevice). High-rate → the quiet path, no per-frame log (P0-2). */
    boolean sendPointerMove(int dx,int dy){return sendQuiet(TvRemoteProtocol.mouseMoveFrame(dx,dy,System.currentTimeMillis()));}
    boolean sendPointerClick(boolean left){return send(TvRemoteProtocol.mouseClickFrame(left,System.currentTimeMillis()));}

    int pairingState(){return pairingState;}
    boolean isPaired(){return TvPairingPolicy.canSendKeys(pairingState);}
    /** True once stop() ran (e.g. self-stop on unauthorized) — TvController rebuilds a fresh client on the next gesture. */
    boolean isStopped(){return !started;}
    /** Socket fact: the ms.channel WebSocket is open right now (pairing is the separate fact). */
    boolean isChannelOpen(){return channelOpen;}
    /** True while a TV text field holds focus (last IME event was a focus, not a blur). */
    boolean isImeFocused(){return imeFocused;}

    /**
     * Bounded wait for a readiness transition (#22 L3): returns as soon as the channel opens,
     * closes, or the pairing state changes — or after {@code maxWaitMs}. The caller re-checks
     * facts after every wake; this is a wakeup, not a promise.
     */
    void awaitReadyChange(long maxWaitMs){
        if(maxWaitMs<=0)return;
        synchronized(readyLock){
            try{readyLock.wait(maxWaitMs);}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
        }
    }
    private void signalReadyChange(){synchronized(readyLock){readyLock.notifyAll();}}

    private void setPairingState(int next){
        if(next==pairingState)return;
        pairingState=next;
        signalReadyChange();   // wake any awaitChannel waiter the moment pairing lands (#22 L3)
        LogStore.i("tvremote","pairing_state",null,"state="+TvPairingPolicy.name(next));
        PairingListener listener=pairingListener;
        if(listener!=null){
            try{listener.onPairingState(next);}
            catch(Throwable error){LogStore.e("tvremote","pairing_listener_failed",null,"Pairing listener threw",error);}
        }
    }

    private final class ChannelListener implements Listener {
        public void onOpen(){channelOpen=true;signalReadyChange();}
        public void onMessage(String message){
            if(TvRemoteProtocol.isChannelConnect(message)){
                boolean hadStoredToken=store.isPaired();
                String token=TvRemoteProtocol.extractToken(message);
                if(token!=null&&!token.equals(store.token()))store.save(host,duid,token,store.clientName());
                setPairingState(TvPairingPolicy.onChannelConnect(token!=null,hadStoredToken));
            }else if(TvRemoteProtocol.isUnauthorized(message)){
                LogStore.w("tvremote","channel_unauthorized",null,"TV denied/revoked the remote grant; just-in-time re-pair required");
                store.clearToken();
                setPairingState(TvPairingPolicy.onUnauthorized());
                // Stop reconnecting: the eternal backoff loop would otherwise re-open a token-less
                // socket every few seconds and pop the TV's Allow dialog again and again, mid-movie,
                // without the user asking. The next explicit user gesture rebuilds a fresh client (M2).
                stop();
            }else if(TvRemoteProtocol.isImeEvent(message)){
                // TV IME focus (#11): imeStart/imeUpdate = a field holds focus; imeEnd = blur.
                boolean focused=!TvRemoteProtocol.isImeEnd(message);
                imeFocused=focused;
                signalReadyChange();   // wake a shared-URL type waiting on address-bar focus (F5/F7)
                String label=focused?TvRemoteProtocol.imeFieldLabel(message):null;
                String value=focused?TvRemoteProtocol.imeFieldValue(message):null;
                LogStore.i("tvremote","ime_event",null,"event="+TvRemoteProtocol.eventOf(message)+" focused="+focused
                    +" hasLabel="+(label!=null)+" hasValue="+(value!=null));   // presence only — NEVER the content
                ImeListener listener=imeListener;
                if(listener!=null){
                    try{listener.onImeEvent(focused,label,value);}
                    catch(Throwable error){LogStore.e("tvremote","ime_listener_failed",null,"IME listener threw",error);}
                }
            }else{
                // Live wire-format capture (#11): unknown ms.* event NAMES are logged (payloads may
                // carry typed text — names only) so the real firmware IME format can be confirmed.
                String event=TvRemoteProtocol.eventOf(message);
                if(event!=null&&event.length()>0&&!"ms.channel.clientConnect".equals(event)&&!"ms.channel.clientDisconnect".equals(event))
                    LogStore.i("tvremote","channel_event",null,"event="+event+" bytes="+message.length());
            }
        }
        public void onClosed(){channelOpen=false;imeFocused=false;signalReadyChange();setPairingState(TvPairingPolicy.onSocketClosed(started,store.isPaired()));}
    }

    /** Listener indirection: the transport wants its listener at super(...) time, before {@code this} exists. */
    private static final class Relay implements Listener {
        volatile Listener target;
        public void onOpen(){Listener t=target;if(t!=null)t.onOpen();}
        public void onMessage(String message){Listener t=target;if(t!=null)t.onMessage(message);}
        public void onClosed(){Listener t=target;if(t!=null)t.onClosed();}
    }
}
