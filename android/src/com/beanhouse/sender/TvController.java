package com.beanhouse.sender;

import android.content.Context;
import android.os.SystemClock;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * TV-plane orchestration facade (Phase 3 backend; android-architecture.md §2.2). The UI wave
 * calls these methods from anywhere — every action hops onto the single "TvControl" worker so
 * nothing here ever blocks main — and observes {@link TvPlaneState} via the listener (callbacks
 * fire on worker/transport threads; the ControlStore marshals to main). Volume/mute are
 * deliberately ABSENT: they ride the app plane (design-revision-all-features.md §3). Token-gated
 * keys (power-off / source / generic remote) surface NEEDS_PAIRING instead of failing, so the UI
 * can raise the just-in-time wordless pairing card while the token-less socket has the TV showing
 * its Allow dialog.
 */
final class TvController {
    interface Listener { void onTvPlaneState(TvPlaneState state); }
    interface DiscoveryListener { void onDiscovered(List<TvEndpoint> candidates); }

    /** WoL → NIC+Tizen boot window (reliability-security.md §6: TVs take ~5–10 s; 12 s deadline). */
    static final long WAKE_TIMEOUT_MS=12000;
    static final long WAKE_POLL_INTERVAL_MS=750;
    /** Cold-channel wait budgets + slices live in the host-tested {@link ChannelWaitPolicy} (#22). */
    static final long CHANNEL_WAIT_MS=ChannelWaitPolicy.FULL_WAIT_MS;
    /**
     * Foreground reachability cadence. refresh() used to run only on the foreground
     * TRANSITION, so a TV powering on/off while the Remote surface was already open never
     * updated the panel until the app was backgrounded and reopened. Fixed delay (not rate)
     * so a slow probe (2.5 s connect timeout when the TV is off) never stacks probes.
     */
    static final long REFRESH_POLL_INTERVAL_MS=7000;
    private static final int KEY_CLICK=0,KEY_HOLD_PRESS=1,KEY_HOLD_RELEASE=2;

    private final TvEndpoint endpoint;
    private final SecureTokenStore store;
    private final TvAppLauncher launcher;
    private final Listener listener;
    // Two threads: user actions (keys/text/pointer/clicks) on `worker`, and the periodic
    // reachability+catalog probe on `probeWorker`. Splitting them means a dying-TV scan (up to
    // ~12 s of stacked connect timeouts) can never freeze a pointer drag or key tap (H1).
    private final ExecutorService worker;
    private final ScheduledExecutorService probeWorker;
    private volatile TvPlaneState state=TvPlaneState.INITIAL;
    private volatile TvRemoteClient remote;
    private volatile boolean surfaceActive;      // false once stop()/shutdown() runs — blocks channel resurrection (H2)
    private volatile long lastPointerAt;         // elapsedRealtime of the last pointer gesture (scan-skip)
    private final AtomicInteger pollIndex=new AtomicInteger();
    private final Set<String> notInstalled=new HashSet<String>();   // catalog IDs the TV 404'd; guarded by probeWorker
    private volatile String lastForegroundApp;   // sticky between scans so the status line doesn't flicker
    // Pointer coalescing: high-rate moves accumulate here and a single drain task flushes the sum,
    // so a worker stall can't backlog 100 deltas that later replay as a cursor teleport (M3).
    private int pendingDx,pendingDy;             // guarded by pointerLock
    private boolean pointerDrainQueued;          // guarded by pointerLock
    private final Object pointerLock=new Object();
    private ScheduledFuture<?> refreshPoll;      // guarded by this

    TvController(Context context,TvEndpoint endpoint,Listener listener){
        this.endpoint=endpoint;this.listener=listener;
        this.store=new SecureTokenStore(context);
        this.launcher=new TvAppLauncher(endpoint.host,TvEndpoint.DEFAULT_APP_ID);
        this.worker=Executors.newSingleThreadExecutor(new ThreadFactory(){
            public Thread newThread(Runnable task){Thread thread=new Thread(task,"TvControl");thread.setDaemon(true);return thread;}
        });
        this.probeWorker=Executors.newSingleThreadScheduledExecutor(new ThreadFactory(){
            public Thread newThread(Runnable task){Thread thread=new Thread(task,"TvProbe");thread.setDaemon(true);return thread;}
        });
    }

    /** Foreground-scoped warm-up: reflect the stored pairing fact and pre-open the key channel if already paired. */
    void start(){
        surfaceActive=true;
        execute("start",new Runnable(){public void run(){
            setPairing(TvPairingPolicy.initial(store.isPaired()));
            if(store.isPaired())ensureRemoteStarted();
        }});
        startRefreshPoll();
    }

    /** Panel backgrounded: drop the key channel (it reconnects in well under a second on LAN). */
    void stop(){surfaceActive=false;stopRefreshPoll();execute("stop",new Runnable(){public void run(){stopRemote();}});}

    /** Full teardown (service destroy). */
    void shutdown(){surfaceActive=false;stopRefreshPoll();stopRemote();worker.shutdownNow();probeWorker.shutdownNow();}

    /** Foreground-scoped: keep {reachable, appVisible} live while the surface is open. */
    private synchronized void startRefreshPoll(){
        if(refreshPoll!=null&&!refreshPoll.isCancelled())return;
        try{
            refreshPoll=probeWorker.scheduleWithFixedDelay(new Runnable(){public void run(){
                // A RuntimeException here would silently cancel the whole periodic poll and freeze
                // the tab forever — the exact bug the poll exists to prevent (M1). Swallow + log.
                try{refreshBlocking();}catch(Throwable unexpected){LogStore.e("tvctl","refresh_poll_error",null,"poll body threw",unexpected);}
            }},REFRESH_POLL_INTERVAL_MS,REFRESH_POLL_INTERVAL_MS,TimeUnit.MILLISECONDS);
        }catch(RejectedExecutionException afterShutdown){LogStore.w("tvctl","action_after_shutdown",null,"action=refreshPoll");}
    }

    private synchronized void stopRefreshPoll(){
        ScheduledFuture<?> poll=refreshPoll;
        refreshPoll=null;
        if(poll!=null)poll.cancel(false);
    }

    /**
     * Passive foreground refresh: probe :8001 and mirror {reachable, appVisible} with no side
     * effects (no WoL, no launch, no key channel), so the Remote surface opens truthful instead
     * of waiting for the first action to discover the TV's state.
     */
    void refresh(){execute("refresh",new Runnable(){public void run(){refreshBlocking();}});}

    private void refreshBlocking(){
        int poll=pollIndex.incrementAndGet();
        try{
            String info=launcher.deviceInfo();
            boolean wasReachable=state.reachable;
            setReachable(true);
            setCapabilities(TvCapabilities.parse(info));   // what this panel advertises (voice/ime/pointer)
            // M2: the unreachable→reachable edge IS the TV waking — reconnect the key channel in
            // this same tick (warmKeyChannel nudges), not on some later poll.
            if(!wasReachable)LogStore.i("tvctl","tv_wake_detected",null,"unreachable->reachable; warming the key channel this tick");
            warmKeyChannel();   // proactive wss:8002 reconnect while foregrounded (#19): keys are instant, not a 6 s awaitChannel
            boolean beanVisible=false;
            try{beanVisible=launcher.status().visible;setAppVisible(beanVisible);}
            catch(IOException statusBlip){/* the device answered; app status is a nicety here */}
            if(beanVisible){lastForegroundApp=null;setForegroundApp(null);return;}
            // Catalog scan is throttled (not every 7 s) and skipped near pointer gestures (H1/P0-3);
            // between scans the last-known label sticks so the status line doesn't flicker.
            if(TvRefreshPolicy.shouldScanCatalog(poll,true,false,lastPointerAt,SystemClock.elapsedRealtime()))
                lastForegroundApp=detectForegroundApp();
            setForegroundApp(lastForegroundApp);
        }catch(IOException asleepOrOffLan){
            setReachable(false);
            setAppVisible(false);
            lastForegroundApp=null;
            setForegroundApp(null);
            notInstalled.clear();   // a rebooted TV may have new apps; rescan fresh when it returns
        }
    }

    /**
     * Keep the paired key channel warm while the surface is foregrounded (#19): the 7 s poll just
     * proved the TV reachable, so if the wss:8002 channel dropped (Wi-Fi blip, doze, TV nap) we
     * reconnect NOW instead of making the next key tap eat a cold-channel wait. Paired-only —
     * an unpaired token-less connect would pop the TV's Allow dialog uninvited. nudge() breaks
     * the transport's backoff sleep so the reconnect is immediate.
     */
    private void warmKeyChannel(){
        if(!surfaceActive||!store.isPaired())return;
        TvRemoteClient client=ensureRemoteStarted();
        if(client==null)return;   // surface backgrounded mid-poll
        if(client.isChannelOpen()){
            if(!client.isPaired())LogStore.i("tvctl","key_channel_warm_wait",null,"channel open, pairing handshake pending");
            return;
        }
        LogStore.i("tvctl","key_channel_warm_nudge",null,"TV reachable but wss:8002 closed; nudging reconnect while foregrounded");
        client.nudge();
    }

    /**
     * First catalog app reporting {@code visible:true}. Starts with the last-detected app (most
     * polls just confirm the same one in a single GET); memoizes not-installed IDs to skip their
     * 404 forever; bails the whole scan on a connect failure (TV vanished mid-scan — the rest
     * would each burn the connect timeout).
     */
    private String detectForegroundApp(){
        TvAppCatalog.Entry[] entries=TvAppCatalog.entries();
        String last=lastForegroundApp;
        for(int pass=0;pass<2;pass++){
            for(TvAppCatalog.Entry entry:entries){
                // Pass 0: only the previously-detected app (fast confirm). Pass 1: the rest.
                boolean isLast=entry.label.equals(last);
                if((pass==0)!=isLast)continue;
                if(notInstalled.contains(entry.appId))continue;
                try{if(new TvAppLauncher(endpoint.host,entry.appId).status().visible)return entry.label;}
                catch(TvAppLauncher.HttpStatusException notInstalledOrOff){if(notInstalledOrOff.code==404)notInstalled.add(entry.appId);}
                catch(IOException transportFailure){
                    if(TvRefreshPolicy.abortScanOnConnectFailure(true)){LogStore.i("tvctl","catalog_scan_aborted",null,"TV unreachable mid-scan");return last;}
                }
            }
        }
        return null;
    }

    TvPlaneState state(){return state;}

    /** Self-test fact (#25): the wss:8002 key channel is open AND the pairing handshake completed. */
    boolean isKeyChannelWarm(){
        TvRemoteClient client=remote;
        return client!=null&&client.isChannelOpen()&&client.isPaired();
    }

    // --- Hero + power ---------------------------------------------------------------------

    /** WoL-if-asleep → REST launch → poll visible (tv-control-protocol.md §5/§6). The hero action. */
    void openBeanHouse(){execute("openBeanHouse",new Runnable(){public void run(){openBeanHouseBlocking();}});}

    /** Cold power-ON = WoL magic packet (KEY_POWER cannot reach a sleeping panel). */
    void powerOn(){execute("powerOn",new Runnable(){public void run(){powerOnBlocking();}});}

    /** WoL-if-asleep → REST launch → poll visible, for a {@link TvAppCatalog} app (Netflix, ...). Ungated like the hero. */
    void openCatalogApp(final String appId){openCatalogApp(appId,TvAppCatalog.labelFor(appId));}

    /** Same launch path for a manually-added app ID (#12): the caller supplies the display label. */
    void openCatalogApp(final String appId,final String label){
        execute("openCatalogApp",new Runnable(){public void run(){openCatalogAppBlocking(appId,label);}});
    }

    /** Power-OFF = KEY_POWER toggle on an awake panel; token-gated → may surface NEEDS_PAIRING. */
    void powerOff(){key("KEY_POWER");}

    /** Shared URL → TV (#28/#14): DIAL deep-link for YouTube/Netflix, browser + typed URL otherwise. */
    void openSharedUrl(final String url){execute("openSharedUrl",new Runnable(){public void run(){openSharedUrlBlocking(url);}});}

    private static final String BROWSER_APP_ID="3202010022079";   // Internet Browser (verified catalog id)

    private void openSharedUrlBlocking(String url){
        try{
            if(!ensureAwake())return;
            String app=ShareRoutePolicy.dialApp(url);
            if(app!=null){
                DialClient dial=new DialClient(endpoint.host);
                try{
                    if(dial.isAvailable(app)){
                        boolean ok=dial.launch(app,ShareRoutePolicy.dialPayload(url));
                        LogStore.i("tvctl","dial_deeplink",null,"app="+app+" ok="+ok);   // never the URL at INFO
                        if(ok){setError(null);return;}
                    }else LogStore.i("tvctl","dial_not_registered",null,"app="+app+"; falling back to the browser");
                }catch(IOException dialDown){LogStore.w("tvctl","dial_error",null,"app="+app+" error="+dialDown.getClass().getSimpleName()+"; falling back to the browser");}
            }
            // Fallback: browser launch (:8001 REST) + typed URL. Instead of a blind settle we wait
            // event-signaled for the TV's address-bar IME focus (ms.remote.imeStart), falling back to
            // the legacy fixed settle only if no focus event arrives — older firmware that emits none
            // (hack-audit F5/F7). This removes the silent URL-loss on a slow browser cold-start.
            long launchStarted=SystemClock.elapsedRealtime();
            boolean visible=new TvAppLauncher(endpoint.host,BROWSER_APP_ID).openApp();
            if(!visible){setError("Internet Browser isn't installed on the TV");return;}
            boolean focused=false;
            TvRemoteClient focusClient=ensureRemoteStarted();
            if(focusClient!=null&&store.isPaired()&&awaitChannel(focusClient))focused=awaitImeFocus(focusClient);
            if(!focused){
                long remain=ImeWaitPolicy.fallbackSleepMs(SystemClock.elapsedRealtime()-launchStarted);
                if(remain>0){try{Thread.sleep(remain);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();return;}}
            }
            String toType=url.length()>TvRemoteProtocol.TEXT_MAX_CHARS?url.substring(0,TvRemoteProtocol.TEXT_MAX_CHARS):url;
            sendTextBlocking(toType);
            LogStore.i("tvctl","share_url_typed",null,"len="+toType.length()+" truncated="+(toType.length()<url.length())
                +" focusEvent="+focused+" sinceLaunchMs="+(SystemClock.elapsedRealtime()-launchStarted));
            if(toType.length()<url.length())setError("Link was shortened to fit the TV");
        }catch(IOException error){
            LogStore.e("tvctl","share_url_failed",null,"host="+endpoint.host,error);
            setReachable(false);
            setError("Couldn't reach the TV: "+String.valueOf(error.getMessage()));
        }catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
    }

    /** Opens the TV source list; the UI follows with D-pad + KEY_ENTER. Token-gated. */
    void input(){key("KEY_SOURCE");}

    // --- Generic remote keys (token-gated) ------------------------------------------------

    void key(final String keyCode){execute("key",new Runnable(){public void run(){sendKeyBlocking(keyCode,KEY_CLICK);}});}
    void keyPress(final String keyCode){execute("keyPress",new Runnable(){public void run(){sendKeyBlocking(keyCode,KEY_HOLD_PRESS);}});}
    void keyRelease(final String keyCode){execute("keyRelease",new Runnable(){public void run(){sendKeyBlocking(keyCode,KEY_HOLD_RELEASE);}});}

    // --- Text + pointer (token-gated like keys) ---------------------------------------------

    /** Types into the TV's focused text field, chunked to the wire limit, then ends the IME session. */
    void text(final String value){
        execute("text",new Runnable(){public void run(){sendTextBlocking(value);}});
    }

    /**
     * One relative cursor move. High-rate and coalesced: deltas accumulate and a single drain task
     * flushes their sum, so a worker stall can't backlog dozens of moves that replay as a teleport
     * (M3). Best-effort — a cold channel drops the delta rather than stalling on the channel wait.
     */
    void pointerMove(int dx,int dy){
        lastPointerAt=SystemClock.elapsedRealtime();
        boolean queue;
        synchronized(pointerLock){
            pendingDx+=dx;pendingDy+=dy;
            queue=!pointerDrainQueued;
            if(queue)pointerDrainQueued=true;
        }
        if(!queue)return;   // a drain is already scheduled; it will pick up the newly-added delta
        execute("pointerMove",new Runnable(){public void run(){
            int flushDx,flushDy;
            synchronized(pointerLock){flushDx=pendingDx;flushDy=pendingDy;pendingDx=0;pendingDy=0;pointerDrainQueued=false;}
            if(flushDx==0&&flushDy==0)return;
            TvRemoteClient client=ensureRemoteStarted();
            if(client!=null&&store.isPaired()&&client.isChannelOpen()&&client.isPaired())client.sendPointerMove(flushDx,flushDy);
        }});
    }

    /** Cursor click at the current position; waits for a warm channel like a key does. */
    void pointerClick(final boolean left){
        execute("pointerClick",new Runnable(){public void run(){
            TvRemoteClient client=ensureRemoteStarted();
            if(client==null)return;   // surface backgrounded
            if(!store.isPaired()){setPairing(TvPairingPolicy.NEEDS_PAIRING);return;}
            if(!awaitChannel(client)){setPairing(TvPairingPolicy.onConnectTimeout(store.isPaired()));setError("TV remote channel unavailable — TV asleep or off-LAN");return;}
            client.sendPointerClick(left);
        }});
    }

    // --- Pairing --------------------------------------------------------------------------

    /** Just-in-time pairing kick: opens the token-less socket so the TV raises its Allow dialog. */
    void pairNow(){execute("pairNow",new Runnable(){public void run(){ensureRemoteStarted();}});}

    /** Settings "forget this TV": drop the channel and wipe the stored grant. */
    void forgetPairing(){
        execute("forgetPairing",new Runnable(){public void run(){
            stopRemote();
            store.forget();
            setPairing(TvPairingPolicy.NEEDS_PAIRING);
        }});
    }

    /** One-shot SSDP scan (Settings); candidates only — the caller confirms/persists. */
    void discover(final int timeoutMs,final DiscoveryListener discoveryListener){
        execute("discover",new Runnable(){public void run(){discoveryListener.onDiscovered(SsdpDiscovery.discover(timeoutMs));}});
    }

    // --- Blocking bodies (TvControl worker only) --------------------------------------------

    private void openBeanHouseBlocking(){
        try{
            if(!ensureAwake())return;
            boolean visible=launcher.openApp();
            setAppVisible(visible);
            if(visible)setForegroundApp(null);
            setError(visible?null:"BeanHouseTV did not foreground within "+(TvAppLauncher.OPEN_POLL_TIMEOUT_MS/1000)+"s");
            LogStore.i("tvctl","open_app_done",null,"visible="+visible);
        }catch(IOException error){
            LogStore.e("tvctl","open_app_failed",null,"host="+endpoint.host,error);
            setReachable(false);
            setError("Couldn't reach the TV: "+String.valueOf(error.getMessage()));
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
        }
    }

    private void openCatalogAppBlocking(String appId,String label){
        if(label==null)label=TvAppCatalog.labelFor(appId);
        if(label==null||!TvAppCatalog.isValidAppId(appId)){
            LogStore.w("tvctl","open_catalog_rejected",null,"appId="+appId);
            return;
        }
        try{
            if(!ensureAwake())return;
            boolean visible=new TvAppLauncher(endpoint.host,appId).openApp();
            if(visible){setAppVisible(false);setForegroundApp(label);}
            setError(visible?null:label+" isn't installed on the TV");
            LogStore.i("tvctl","open_catalog_done",null,"app="+label+" visible="+visible);
        }catch(TvAppLauncher.HttpStatusException status){
            // The TV answered — a 404 is "not installed", not "TV gone". Never surface the raw URL.
            LogStore.w("tvctl","open_catalog_failed",null,"app="+label+" http="+status.code);
            setError(status.code==404?label+" isn't installed on the TV":label+" couldn't open");
        }catch(IOException error){
            LogStore.e("tvctl","open_catalog_failed",null,"app="+label+" host="+endpoint.host,error);
            setError("Couldn't reach the TV to open "+label);
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
        }
    }

    /** Shared hero/launch preamble: probe :8001, WoL a sleeping panel, wait out the boot window. */
    private boolean ensureAwake()throws IOException{
        if(!probeReachable()){
            if(macOrDefault()==null){setError("TV is offline and no Wake-on-LAN MAC is configured in Settings.");return false;}
            LogStore.i("tvctl","wake_before_launch",null,"TV :8001 unreachable; sending WoL host="+endpoint.host);
            setError(null);
            WolClient.wake(macOrDefault(),endpoint.broadcastAddress(),endpoint.host);
            if(!awaitReachable()){
                setError("TV did not wake within "+(WAKE_TIMEOUT_MS/1000)+"s — is Network Standby on?");
                return false;
            }
        }
        setReachable(true);
        return true;
    }

    private void powerOnBlocking(){
        try{
            setError(null);
            if(macOrDefault()==null){setError("Add the TV MAC in Settings before using Wake-on-LAN.");return;}
            WolClient.wake(macOrDefault(),endpoint.broadcastAddress(),endpoint.host);
            boolean awake=awaitReachable();
            setReachable(awake);
            setError(awake?null:"TV did not wake within "+(WAKE_TIMEOUT_MS/1000)+"s — is Network Standby on?");
            LogStore.i("tvctl","power_on_done",null,"reachable="+awake);
        }catch(IOException error){
            LogStore.e("tvctl","wol_failed",null,"mac="+macOrDefault(),error);
            setError("Wake-on-LAN send failed: "+String.valueOf(error.getMessage()));
        }
    }

    private void sendTextBlocking(String value){
        if(value==null||value.length()==0)return;
        TvRemoteClient client=ensureRemoteStarted();
        if(client==null)return;   // surface backgrounded
        if(!store.isPaired()){
            LogStore.i("tvctl","text_needs_pairing",null,"len="+value.length());
            setPairing(TvPairingPolicy.NEEDS_PAIRING);
            return;
        }
        if(!awaitChannel(client)){
            LogStore.w("tvctl","text_channel_unavailable",null,"len="+value.length());
            // Truth over guess: a mid-wait revocation cleared the token, so the honest state is
            // NEEDS_PAIRING (pairing card), not ERROR — onConnectTimeout(false) yields that (H3).
            setPairing(TvPairingPolicy.onConnectTimeout(store.isPaired()));
            setError("TV remote channel unavailable — TV asleep or off-LAN");
            return;
        }
        // One frame only: Samsung's SendInputString REPLACES the focused field, so chunking a long
        // string would type only the last chunk. The UI caps input at TEXT_MAX_CHARS (H2).
        boolean sent=client.sendText(value);
        if(sent)client.endTextInput();
        setError(sent?null:"Text send failed — remote socket dropped");
        LogStore.i("tvctl","text_sent",null,"len="+value.length()+" sent="+sent);   // never the text itself
    }

    private void sendKeyBlocking(String keyCode,int mode){
        TvRemoteClient client=ensureRemoteStarted();
        if(client==null)return;   // surface backgrounded
        if(!store.isPaired()){
            // Just-in-time pairing: the token-less socket is now connecting and the TV will show
            // its Allow dialog; the NEEDS_PAIRING state tells the UI to raise the pairing card.
            LogStore.i("tvctl","key_needs_pairing",null,"key="+keyCode);
            setPairing(TvPairingPolicy.NEEDS_PAIRING);
            return;
        }
        if(!awaitChannel(client,true)){   // interactive fail-fast budget (#22 L4); keepalive reconnects in the background
            LogStore.w("tvctl","key_channel_unavailable",null,"key="+keyCode+" waitedMs="+ChannelWaitPolicy.INTERACTIVE_WAIT_MS);
            setPairing(TvPairingPolicy.onConnectTimeout(store.isPaired()));   // NEEDS_PAIRING on revocation, not ERROR (H3)
            setError("TV remote channel unavailable — TV asleep or off-LAN");
            return;
        }
        boolean sent=mode==KEY_CLICK?client.sendKey(keyCode):mode==KEY_HOLD_PRESS?client.pressKey(keyCode):client.releaseKey(keyCode);
        if(sent)setError(null);
        else setError("Key send failed — remote socket dropped");
        LogStore.i("tvctl","key_sent",null,"key="+keyCode+" mode="+mode+" sent="+sent);
    }

    private boolean probeReachable(){
        try{launcher.deviceInfo();return true;}
        catch(IOException asleepOrOffLan){return false;}
    }

    private boolean awaitReachable(){
        long deadline=System.currentTimeMillis()+WAKE_TIMEOUT_MS;
        while(System.currentTimeMillis()<deadline){
            if(probeReachable()){setReachable(true);return true;}
            try{Thread.sleep(WAKE_POLL_INTERVAL_MS);}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();return false;}
        }
        setReachable(false);
        return false;
    }

    /** Full-budget wait (text / pointer clicks — user-composed intent worth waiting for). */
    private boolean awaitChannel(TvRemoteClient client){return awaitChannel(client,false);}

    /**
     * Event-signaled cold-channel wait (#22 L3): a fixed 150 ms poll used to add up to ~140 ms of
     * dead time after the channel became ready. The waiter now wakes on the transport's readiness
     * transitions (open/close/pairing), with a short bounded slice only to re-check the mid-wait
     * revocation bail. Interactive keys use the fail-fast budget (L4): the remote must never feel
     * frozen behind a reconnect — the keepalive (#19) is already re-opening the channel.
     */
    private boolean awaitChannel(TvRemoteClient client,boolean interactive){
        long budget=ChannelWaitPolicy.budgetMs(interactive);
        long deadline=System.currentTimeMillis()+budget;
        long waitStarted=System.currentTimeMillis();
        while(true){
            if(ChannelWaitPolicy.warm(client.isChannelOpen(),client.isPaired())){
                long waited=System.currentTimeMillis()-waitStarted;
                if(waited>5)LogStore.i("tvctl","channel_ready_after_wait",null,"waitedMs="+waited+" interactive="+interactive);
                return true;
            }
            if(!store.isPaired())return false;   // unauthorized landed mid-wait
            long slice=ChannelWaitPolicy.nextSliceMs(deadline-System.currentTimeMillis());
            if(slice<=0)return false;
            client.awaitReadyChange(slice);
            if(Thread.currentThread().isInterrupted())return false;
        }
    }

    /**
     * Event-signaled wait for the TV browser's address bar to take focus (ms.remote.imeStart),
     * replacing a blind {@code Thread.sleep(1200)} settle (hack-audit F5/F7). Wakes on the same
     * readiness monitor {@link #awaitChannel} uses; returns true as soon as a field holds focus,
     * false when the bounded budget ({@link ImeWaitPolicy#timeoutMs()}) elapses with no focus event
     * (the caller then uses the fixed fallback settle).
     */
    private boolean awaitImeFocus(TvRemoteClient client){
        long deadline=SystemClock.elapsedRealtime()+ImeWaitPolicy.timeoutMs();
        while(true){
            if(client.isImeFocused())return true;
            long slice=ImeWaitPolicy.nextSliceMs(deadline-SystemClock.elapsedRealtime());
            if(slice<=0)return false;
            client.awaitReadyChange(slice);
            if(Thread.currentThread().isInterrupted())return false;
        }
    }

    /**
     * The transport's executors do not survive stop(); each start cycle gets a fresh client.
     * Returns null when the surface is backgrounded (H2): a late action queued after stop() must
     * not resurrect the wss:8002 channel and leave a foreground-scoped socket alive in background.
     */
    private synchronized TvRemoteClient ensureRemoteStarted(){
        if(!surfaceActive)return null;
        TvRemoteClient client=remote;
        if(client!=null&&client.isStopped())client=remote=null;   // self-stopped on unauthorized; rebuild fresh (M2)
        if(client==null){
            client=new TvRemoteClient(endpoint,store,new TvRemoteClient.PairingListener(){
                public void onPairingState(int pairingState){setPairing(pairingState);}
            });
            client.setImeListener(new TvRemoteClient.ImeListener(){
                public void onImeEvent(boolean focused,String label,String value){setIme(focused,label,value);}
            });
            remote=client;
            client.start();
        }
        return client;
    }

    private synchronized void stopRemote(){
        TvRemoteClient client=remote;
        remote=null;
        if(client!=null)client.stop();
    }

    private String macOrDefault(){return endpoint.mac;}

    private void execute(String action,Runnable task){
        try{worker.execute(task);}
        catch(RejectedExecutionException afterShutdown){LogStore.w("tvctl","action_after_shutdown",null,"action="+action);}
    }

    // --- State publication (single writer per transition; listeners marshal to main upstream) ---

    private synchronized void setReachable(boolean reachable){if(state.reachable!=reachable)publishLocked(state.withReachable(reachable));}
    private synchronized void setAppVisible(boolean visible){if(state.appVisible!=visible)publishLocked(state.withAppVisible(visible));}
    private synchronized void setForegroundApp(String label){if(!equalsNullable(state.foregroundApp,label))publishLocked(state.withForegroundApp(label));}
    private synchronized void setCapabilities(TvCapabilities caps){
        if(equalsNullable(state.capabilities.model,caps.model)&&state.capabilities.voice==caps.voice&&state.capabilities.imeSynced==caps.imeSynced&&state.capabilities.touchPad==caps.touchPad)return;
        LogStore.i("tvctl","tv_capabilities",null,"model="+caps.model+" voice="+caps.voice+" pointer="+caps.touchPad+" ime="+caps.imeSynced+" token="+caps.tokenAuth+" gamepad="+caps.gamePad);
        publishLocked(state.withCapabilities(caps));
    }
    private synchronized void setPairing(int pairingState){if(state.pairingState!=pairingState)publishLocked(state.withPairingState(pairingState));}
    private synchronized void setIme(boolean focused,String label,String value){
        if(state.imeFocused==focused&&equalsNullable(state.imeLabel,label)&&equalsNullable(state.imeValue,value))return;
        publishLocked(state.withIme(focused,label,value));   // content never logged; the client logged presence already
    }
    private synchronized void setError(String error){if(!equalsNullable(state.lastError,error))publishLocked(state.withError(error));}

    private void publishLocked(TvPlaneState next){
        state=next;
        Listener target=listener;
        if(target!=null){
            try{target.onTvPlaneState(next);}
            catch(Throwable error){LogStore.e("tvctl","listener_failed",null,"TvPlaneState listener threw",error);}
        }
    }

    private static boolean equalsNullable(String left,String right){return left==null?right==null:left.equals(right);}
}
