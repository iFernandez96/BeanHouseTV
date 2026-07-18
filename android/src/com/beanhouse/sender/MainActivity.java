package com.beanhouse.sender;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

/**
 * The control-panel shell (android-architecture.md §1). Reduced from the old single-screen
 * activity to: build the bottom-nav frame, own the {@link ServiceConnection} + service lifecycle,
 * and route nav taps / activity results / share intents / the {@link TransferService.Listener}
 * callbacks to the active {@link Section}. The former Cast UI now lives verbatim in
 * {@link CastSection}; Remote/Now Playing/Settings are the new tabs.
 */
public class MainActivity extends Activity implements TransferService.Listener {
    private static final int POST_NOTIFICATIONS_REQUEST=4110;
    private static final String POST_NOTIFICATIONS_PERMISSION="android.permission.POST_NOTIFICATIONS";
    private static final int STATUS_BAR=Palette.SURFACE1;
    private static final int NAV_BAR=Palette.SURFACE1;
    private static final int NAV_ACTIVE=Palette.GOLD;
    private static final int NAV_IDLE=Palette.FAINT;
    private TransferService service;
    private boolean bound,bindingRequested,serviceStartSucceeded,activityResumed;
    private int serviceStartAttempts;
    private FrameLayout sectionContainer;
    private Section[] sections;
    private View[] sectionViews;
    private android.widget.Button[] navButtons;
    private CastSection castSection;
    private RemoteSection remoteSection;
    private NowPlayingSection nowPlayingSection;
    private SettingsSection settingsSection;
    private int currentIndex=-1;
    // BeanHouse-tab auto-surface context (ux §1.2 via AutoSurfacePolicy): offer, never yank.
    private boolean wasPlaying,userNavigatedThisSession,pinnedElsewhere;
    private long lastTouchMs=-1;
    // The status/cast dock (APP-REDESIGN.md §2e): one chip above the tab bar serving both
    // "what's playing" (tap → BeanHouse) and "what's sending" (tap → send sheet). All state
    // decisions live in CastChipPolicy.
    private LinearLayout miniBar;
    private android.widget.TextView miniTitle;
    private android.widget.Button miniPlayPause;
    private View miniProgressFill,miniProgressRest;
    private int dockState=CastChipPolicy.HIDDEN;
    private boolean doneFlash,failedFlash,wasTransferActive;
    private final Runnable clearDoneFlash=new Runnable(){public void run(){doneFlash=false;updateDock();}};
    // Modal send sheet (APP-REDESIGN.md §2d) — hosts CastSection's send flow.
    private FrameLayout sheetOverlay;
    private LinearLayout sheetPanel;
    private boolean sheetOpen;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);LogStore.init(this);LogStore.i("ui","activity_create",null,"BeanHouse control panel opened");
        getWindow().setStatusBarColor(STATUS_BAR);getWindow().setNavigationBarColor(NAV_BAR);

        remoteSection=new RemoteSection(this);nowPlayingSection=new NowPlayingSection(this);castSection=new CastSection(this);settingsSection=new SettingsSection(this);
        // Stage 5: Cast is dissolved (APP-REDESIGN.md §1). Re-adding castSection here restores the tab.
        sections=new Section[]{remoteSection,nowPlayingSection,settingsSection};
        String[] labels={"Remote","BeanHouse","Settings"};

        FrameLayout appRoot=new FrameLayout(this);appRoot.setBackgroundColor(Color.BLACK);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.BLACK);
        if(Build.VERSION.SDK_INT>=35)appRoot.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener(){public android.view.WindowInsets onApplyWindowInsets(View view,android.view.WindowInsets insets){view.setPadding(0,insets.getSystemWindowInsetTop(),0,insets.getSystemWindowInsetBottom());return insets;}});
        sectionContainer=new FrameLayout(this);
        root.addView(sectionContainer,new LinearLayout.LayoutParams(-1,0,1));

        sectionViews=new View[sections.length];
        for(int i=0;i<sections.length;i++){View v=sections[i].onCreateView();sectionViews[i]=v;v.setVisibility(View.GONE);sectionContainer.addView(v,new FrameLayout.LayoutParams(-1,-1));}

        LinearLayout nav=new LinearLayout(this);nav.setOrientation(LinearLayout.HORIZONTAL);nav.setBackgroundColor(NAV_BAR);nav.setPadding(0,dp(6),0,dp(6));
        navButtons=new android.widget.Button[sections.length];
        for(int i=0;i<sections.length;i++){
            final int index=i;
            android.widget.Button tab=new android.widget.Button(this);tab.setText(labels[i]);tab.setAllCaps(false);tab.setTextSize(12);tab.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));tab.setBackgroundColor(Color.TRANSPARENT);tab.setTextColor(NAV_IDLE);tab.setMinHeight(dp(56));tab.setContentDescription(labels[i]+" tab");
            tab.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
                userNavigatedThisSession=true;
                pinnedElsewhere=wasPlaying&&index!=indexOf("nowplaying"); // a deliberate move off the mirror while playing pins the chosen tab (ux §1.2)
                showSection(index);
            }});
            navButtons[i]=tab;nav.addView(tab,new LinearLayout.LayoutParams(0,-2,1));
        }
        buildMiniBar();
        root.addView(miniBar,new LinearLayout.LayoutParams(-1,dp(56)));
        root.addView(nav,new LinearLayout.LayoutParams(-1,-2));
        appRoot.addView(root,new FrameLayout.LayoutParams(-1,-1));
        buildSendSheet(appRoot);
        setContentView(appRoot);

        int route=shareRoute(getIntent());
        if(route!=ShareRoutePolicy.IGNORE){userNavigatedThisSession=true;pinnedElsewhere=true;} // a share flow owns its tab; playback start only hints
        showSection(indexOf("remote"));
        if(route==ShareRoutePolicy.VIDEO_CAST)showSendSheet();   // the send flow is a sheet over wherever you are, never a tab switch (§2d)
        consumeShare(route,getIntent());
    }

    // ---- Share routing (#28): videos cast, URLs go to the TV (DIAL/browser), text prefills Type. ----
    private String pendingSharedUrl,pendingSharedText;
    private int shareRoute(Intent intent){
        if(intent==null)return ShareRoutePolicy.IGNORE;
        return ShareRoutePolicy.classify(intent.getAction(),intent.getType(),intent.getStringExtra(Intent.EXTRA_TEXT));
    }
    private void consumeShare(int route,Intent intent){
        if(route==ShareRoutePolicy.VIDEO_CAST){castSection.consumeShareIntent(intent);return;}
        if(route==ShareRoutePolicy.URL_TO_TV)pendingSharedUrl=intent.getStringExtra(Intent.EXTRA_TEXT).trim();
        else if(route==ShareRoutePolicy.TEXT_TO_TV)pendingSharedText=intent.getStringExtra(Intent.EXTRA_TEXT).trim();
        if(route!=ShareRoutePolicy.IGNORE)LogStore.i("ui","share_route",null,"route="+route+" mime="+intent.getType());   // never the content
        dispatchPendingShare();
    }
    private void dispatchPendingShare(){
        if(!bound||service==null)return;
        if(pendingSharedUrl!=null){String url=pendingSharedUrl;pendingSharedUrl=null;if(service.tv()!=null)service.tv().openSharedUrl(url);}
        if(pendingSharedText!=null){String text=pendingSharedText;pendingSharedText=null;if(remoteSection!=null)remoteSection.prefillTypeFace(text);}
    }

    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private int indexOf(String navId){for(int i=0;i<sections.length;i++)if(sections[i].navId().equals(navId))return i;return 0;}

    /** The BeanHouse tab hosts CastSection's Up next/Recent block (redesign stage 4). */
    View castQueueBlock(android.widget.ScrollView hostScroll){return castSection.createQueueBlock(hostScroll);}

    /** In-app navigation for sections (e.g. the offline UX's "Change computer address" link, #20). */
    void showTab(String navId){userNavigatedThisSession=true;showSection(indexOf(navId));}
    private boolean isShareIntent(Intent intent){return intent!=null&&(Intent.ACTION_SEND.equals(intent.getAction())||Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()));}

    private void showSection(int index){
        if(index<0||index>=sections.length||index==currentIndex)return;
        if(currentIndex>=0){sections[currentIndex].onHidden();sectionViews[currentIndex].setVisibility(View.GONE);navButtons[currentIndex].setTextColor(NAV_IDLE);navButtons[currentIndex].setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));}
        currentIndex=index;
        sectionViews[index].setVisibility(View.VISIBLE);
        sectionViews[index].setAlpha(0f);sectionViews[index].animate().alpha(1f).setDuration(150);   // §3: tab switches cross-fade
        navButtons[index].setTextColor(NAV_ACTIVE);navButtons[index].setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        sections[index].onShown();
        if("nowplaying".equals(sections[index].navId()))pinnedElsewhere=false;
        updateDock();
        LogStore.i("ui","section_shown",null,"navId="+sections[index].navId());
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent ev){lastTouchMs=android.os.SystemClock.elapsedRealtime();return super.dispatchTouchEvent(ev);}

    /** Hardware rocker drives TV volume while the panel is foreground (ux §2.4 — the "real remote" win). */
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event){
        int code=event.getKeyCode();
        if((code==android.view.KeyEvent.KEYCODE_VOLUME_UP||code==android.view.KeyEvent.KEYCODE_VOLUME_DOWN)
            &&remoteSection!=null&&bound&&service!=null
            &&remoteSection.onHardwareVolumeKey(code==android.view.KeyEvent.KEYCODE_VOLUME_UP,event.getAction()))return true;
        return super.dispatchKeyEvent(event);
    }

    // ---- Send sheet (APP-REDESIGN.md §2d): SURFACE1, 24dp top radius, drag handle; slides up 200 ms. ----
    private void buildSendSheet(FrameLayout appRoot){
        sheetOverlay=new FrameLayout(this);sheetOverlay.setBackgroundColor(Color.argb(150,0,0,0));sheetOverlay.setVisibility(View.GONE);
        sheetOverlay.setOnClickListener(new View.OnClickListener(){public void onClick(View v){hideSendSheet();}});
        sheetPanel=new LinearLayout(this);sheetPanel.setOrientation(LinearLayout.VERTICAL);sheetPanel.setClickable(true);
        android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();
        bg.setColor(Palette.SURFACE1);float r=dp(24);bg.setCornerRadii(new float[]{r,r,r,r,0,0,0,0});
        sheetPanel.setBackground(bg);
        View handle=new View(this);android.graphics.drawable.GradientDrawable hb=new android.graphics.drawable.GradientDrawable();hb.setColor(Palette.FAINT);hb.setCornerRadius(dp(2));handle.setBackground(hb);
        LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(dp(44),dp(4));hp.gravity=android.view.Gravity.CENTER_HORIZONTAL;hp.setMargins(0,dp(10),0,dp(2));
        sheetPanel.addView(handle,hp);
        android.widget.ScrollView sheetScroll=new android.widget.ScrollView(this);sheetScroll.setFillViewport(false);
        sheetScroll.addView(castSection.createSendView(),new android.widget.ScrollView.LayoutParams(-1,-2));
        sheetPanel.addView(sheetScroll,new LinearLayout.LayoutParams(-1,-2));
        FrameLayout.LayoutParams pp=new FrameLayout.LayoutParams(-1,-2,android.view.Gravity.BOTTOM);
        sheetOverlay.addView(sheetPanel,pp);
        appRoot.addView(sheetOverlay,new FrameLayout.LayoutParams(-1,-1));
    }
    void showSendSheet(){
        if(sheetOverlay==null||sheetOpen)return;
        sheetOpen=true;
        sheetOverlay.setVisibility(View.VISIBLE);sheetOverlay.setAlpha(0f);
        sheetOverlay.animate().alpha(1f).setDuration(150);
        sheetPanel.setTranslationY(dp(380));
        sheetPanel.animate().translationY(0f).setDuration(200);
        updateDock();
        LogStore.i("ui","send_sheet_shown",null,"Send sheet opened");
    }
    void hideSendSheet(){
        if(sheetOverlay==null||!sheetOpen)return;
        sheetOpen=false;
        sheetPanel.animate().translationY(dp(380)).setDuration(180);
        sheetOverlay.animate().alpha(0f).setDuration(180).withEndAction(new Runnable(){public void run(){if(!sheetOpen)sheetOverlay.setVisibility(View.GONE);}});
        updateDock();
        LogStore.i("ui","send_sheet_hidden",null,"Send sheet dismissed; progress continues in the dock and notification");
    }
    @Override public void onBackPressed(){if(sheetOpen){hideSendSheet();return;}super.onBackPressed();}

    // ---- Status/cast dock ----
    private void buildMiniBar(){
        miniBar=new LinearLayout(this);miniBar.setOrientation(LinearLayout.VERTICAL);miniBar.setBackgroundColor(Palette.SURFACE2);miniBar.setVisibility(View.GONE);
        LinearLayout progress=new LinearLayout(this);progress.setOrientation(LinearLayout.HORIZONTAL);
        miniProgressFill=new View(this);miniProgressFill.setBackgroundColor(Palette.GOLD);
        miniProgressRest=new View(this);miniProgressRest.setBackgroundColor(Color.argb(40,255,255,255));
        progress.addView(miniProgressFill,new LinearLayout.LayoutParams(0,dp(2),0));
        progress.addView(miniProgressRest,new LinearLayout.LayoutParams(0,dp(2),1000));
        miniBar.addView(progress,new LinearLayout.LayoutParams(-1,dp(2)));
        LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(android.view.Gravity.CENTER_VERTICAL);row.setPadding(dp(14),0,dp(6),0);
        miniTitle=new android.widget.TextView(this);miniTitle.setTextSize(14);miniTitle.setTextColor(Palette.TEXT);miniTitle.setSingleLine(true);miniTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(miniTitle,new LinearLayout.LayoutParams(0,-2,1));
        miniPlayPause=new android.widget.Button(this);miniPlayPause.setText("⏯");miniPlayPause.setAllCaps(false);miniPlayPause.setTextSize(18);miniPlayPause.setTextColor(Palette.TEXT);miniPlayPause.setBackgroundColor(Color.TRANSPARENT);miniPlayPause.setMinWidth(dp(56));miniPlayPause.setMinHeight(dp(48));miniPlayPause.setContentDescription("Play or pause");
        miniPlayPause.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(bound&&service!=null&&service.isAppRemoteEnabled())service.sendAppCommand("transport","{\"action\":\"toggle\"}");}});
        row.addView(miniPlayPause,new LinearLayout.LayoutParams(-2,-2));
        miniBar.addView(row,new LinearLayout.LayoutParams(-1,dp(54)));
        miniBar.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            userNavigatedThisSession=true;
            if(dockState==CastChipPolicy.FAILED){failedFlash=false;showSection(indexOf("nowplaying"));updateDock();return;}   // tap → Recent (BeanHouse)
            if(CastChipPolicy.transferCostume(dockState)){showSendSheet();return;}
            showSection(indexOf("nowplaying"));
        }});
    }
    private void updateDock(){
        if(miniBar==null)return;
        NowPlaying np=bound&&service!=null?service.getRemoteSnapshot().nowPlaying:NowPlaying.IDLE;
        TransferService.Status st=bound&&service!=null?service.getStatus():null;
        boolean active=st!=null&&st.active;
        boolean onCast=false;   // the Cast tab is gone; the sheet is the only cast surface
        boolean onBeanHouse=currentIndex>=0&&"nowplaying".equals(sections[currentIndex].navId());
        dockState=CastChipPolicy.state(sheetOpen,onCast,onBeanHouse,active,
            bound&&service!=null&&service.isPreparing(),bound&&service!=null&&service.isPaused(),
            doneFlash,failedFlash,np.hasItem());
        boolean appearing=dockState!=CastChipPolicy.HIDDEN&&miniBar.getVisibility()!=View.VISIBLE;
        miniBar.setVisibility(dockState==CastChipPolicy.HIDDEN?View.GONE:View.VISIBLE);
        if(appearing){miniBar.setAlpha(0f);miniBar.animate().alpha(1f).setDuration(250);}   // the chip breathes in (§3 transitions)
        if(dockState==CastChipPolicy.HIDDEN)return;
        if(CastChipPolicy.transferCostume(dockState)){
            TransferService.Job job=bound&&service!=null?service.getJob():null;
            int percent=st==null||st.total<=0?0:(int)Math.min(100,st.received*100/st.total);
            String label=CastChipPolicy.label(dockState,job==null?null:job.name,percent,st==null?0:st.etaSeconds);
            miniTitle.setText(label);
            miniTitle.setTextColor(dockState==CastChipPolicy.DONE?Palette.GREEN:dockState==CastChipPolicy.FAILED?Palette.RED:Palette.GOLD);
            miniPlayPause.setVisibility(View.GONE);
            int fill=dockState==CastChipPolicy.DONE?1000:st==null?0:CastChipPolicy.progressPermille(st.received,st.total);
            miniProgressFill.setBackgroundColor(dockState==CastChipPolicy.DONE?Palette.GREEN:dockState==CastChipPolicy.FAILED?Palette.RED:Palette.EMBER);
            ((LinearLayout.LayoutParams)miniProgressFill.getLayoutParams()).weight=fill;
            ((LinearLayout.LayoutParams)miniProgressRest.getLayoutParams()).weight=1000-fill;
            miniProgressFill.requestLayout();
            miniBar.setContentDescription(label+". Tap to open the send sheet");
            return;
        }
        miniTitle.setText(np.name);
        miniTitle.setTextColor(Palette.TEXT);
        miniPlayPause.setVisibility(View.VISIBLE);
        miniPlayPause.setText(np.isPlaying()?"⏸":"▶");
        miniProgressFill.setBackgroundColor(Palette.GOLD);
        int fill=ScrubberMath.progressFor(np.positionMs,np.durationMs,1000);
        ((LinearLayout.LayoutParams)miniProgressFill.getLayoutParams()).weight=fill;
        ((LinearLayout.LayoutParams)miniProgressRest.getLayoutParams()).weight=1000-fill;
        miniProgressFill.requestLayout();
        miniBar.setContentDescription("Now playing: "+np.name+". Tap to open BeanHouse");
    }

    /** Playback-start auto-surface (AutoSurfacePolicy): switch when the user is idle, hint when active. */
    private void maybeAutoSurface(NowPlaying np){
        boolean isPlaying=np.isPlaying();
        boolean started=AutoSurfacePolicy.playbackStarted(wasPlaying,isPlaying);
        if(wasPlaying&&!isPlaying){
            pinnedElsewhere=false; // playback ended; the pin and the tab hint expire with it
            int bh=indexOf("nowplaying");
            if(navButtons!=null&&bh!=currentIndex&&bh<navButtons.length)navButtons[bh].setTextColor(NAV_IDLE);
        }
        wasPlaying=isPlaying;
        if(!started)return;
        int bhIndex=indexOf("nowplaying");
        long sinceTouch=lastTouchMs<0?Long.MAX_VALUE:android.os.SystemClock.elapsedRealtime()-lastTouchMs;
        AutoSurfacePolicy.Action action=AutoSurfacePolicy.onPlaybackStarted(currentIndex==bhIndex,userNavigatedThisSession,pinnedElsewhere,sinceTouch);
        LogStore.i("ui","auto_surface_decision",null,"action="+action+" pinned="+pinnedElsewhere+" navigated="+userNavigatedThisSession+" sinceTouchMs="+sinceTouch);
        if(action==AutoSurfacePolicy.Action.SURFACE)showSection(bhIndex);
        else if(action==AutoSurfacePolicy.Action.NOTIFY&&navButtons!=null&&bhIndex<navButtons.length){
            navButtons[bhIndex].setTextColor(NAV_ACTIVE); // live-tab hint (equalizer micro-animation lands with polish)
            android.widget.Toast.makeText(this,"Playing: "+(np.name==null?"media":np.name)+". Tap BeanHouse to control.",android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    @Override protected void onResume(){super.onResume();activityResumed=true;LogStore.structured("INFO","ui","activity_resumed",null,"Control panel resumed",null,LogStore.fields("service_started",serviceStartSucceeded,"bound",bound));if(!serviceStartSucceeded)ensureTransferService();if(bound&&service!=null)service.notifyAppForegrounded();requestNotificationPermissionIfNeeded();}
    @Override protected void onPause(){activityResumed=false;if(bound&&service!=null)service.notifyAppBackgrounded();LogStore.structured("INFO","ui","activity_paused",null,"Control panel paused",null,LogStore.fields("bound",bound,"transfer_active",service!=null&&service.getStatus().active));super.onPause();}
    private void requestNotificationPermissionIfNeeded(){if(Build.VERSION.SDK_INT<33||checkSelfPermission(POST_NOTIFICATIONS_PERMISSION)==PackageManager.PERMISSION_GRANTED)return;LogStore.i("notification","permission_requested",null,"Requesting permission to keep transfer and library status visible");requestPermissions(new String[]{POST_NOTIFICATIONS_PERMISSION},POST_NOTIFICATIONS_REQUEST);}
    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){super.onRequestPermissionsResult(requestCode,permissions,grantResults);
        if(requestCode==RemoteSection.MIC_PERMISSION_REQUEST){if(remoteSection!=null)remoteSection.onMicPermissionResult(grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED);return;}
        if(requestCode!=POST_NOTIFICATIONS_REQUEST)return;boolean granted=grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED;LogStore.structured(granted?"INFO":"WARN","notification","permission_result",null,granted?"Transfer notifications are enabled":"Transfer notifications are disabled; foreground work remains visible in system task management",null,LogStore.fields("granted",granted));}

    private void ensureTransferService(){Intent serviceIntent=new Intent(this,TransferService.class);if(!bindingRequested)try{bindingRequested=bindService(serviceIntent,connectionBinding,Context.BIND_AUTO_CREATE);LogStore.i("service","activity_bind_requested",null,"accepted="+bindingRequested);}catch(RuntimeException error){bindingRequested=false;LogStore.e("service","activity_bind_failed",null,"Could not bind House Courier service",error);}if(serviceStartSucceeded||serviceStartAttempts>=2)return;serviceStartAttempts++;ServiceStartupPolicy.Mode mode=ServiceStartupPolicy.modeForApi(android.os.Build.VERSION.SDK_INT);try{startService(serviceIntent);serviceStartSucceeded=true;LogStore.i("service","activity_start_requested",null,"mode="+mode+" attempt="+serviceStartAttempts);}catch(Throwable error){Throwable cause=error instanceof java.lang.reflect.InvocationTargetException&&error.getCause()!=null?error.getCause():error;final boolean bindingFallback=ServiceStartupPolicy.bindingCanRecover(bindingRequested);LogStore.w("service","activity_start_deferred",null,"mode="+mode+" attempt="+serviceStartAttempts+" bindingFallback="+bindingFallback+" error="+cause.getClass().getSimpleName()+": "+String.valueOf(cause.getMessage()));if(bindingFallback&&serviceStartAttempts<2)getWindow().getDecorView().postDelayed(new Runnable(){public void run(){if(activityResumed&&!serviceStartSucceeded)ensureTransferService();}},250);}}
    private final ServiceConnection connectionBinding=new ServiceConnection(){
        public void onServiceConnected(ComponentName n,IBinder binder){
            service=((TransferService.LocalBinder)binder).getService();bound=true;
            for(Section section:sections)section.onServiceBound(service);
            castSection.onServiceBound(service);   // headless: drives the sheet, queue block and share intake
            service.setListener(MainActivity.this);
            if(activityResumed)service.notifyAppForegrounded();
            dispatchPendingShare();
        }
        public void onServiceDisconnected(ComponentName n){bound=false;service=null;for(Section section:sections)section.onServiceUnbound();castSection.onServiceUnbound();}
    };

    @Override protected void onDestroy(){
        if(bound&&service!=null)service.setListener(null);
        if(sections!=null)for(Section section:sections)section.onDestroy();
        if(castSection!=null)castSection.onDestroy();
        if(bindingRequested)try{unbindService(connectionBinding);}catch(IllegalArgumentException error){LogStore.w("service","activity_unbind_skipped",null,String.valueOf(error));}
        bindingRequested=false;bound=false;service=null;super.onDestroy();
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){super.onActivityResult(requestCode,resultCode,data);if(castSection!=null&&castSection.handlesRequest(requestCode))castSection.onActivityResult(requestCode,resultCode,data);else if(settingsSection!=null&&settingsSection.handlesRequest(requestCode))settingsSection.onActivityResult(requestCode,resultCode,data);}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);int route=shareRoute(intent);if(route==ShareRoutePolicy.IGNORE)return;if(route==ShareRoutePolicy.VIDEO_CAST)showSendSheet();else showSection(indexOf("remote"));consumeShare(route,intent);}

    // TransferService.Listener — forwarded to the sections that render this state.
    @Override public void onConnection(boolean connected){if(castSection!=null)castSection.onConnection(connected);if(settingsSection!=null)settingsSection.onConnection(connected);}
    @Override public void onStatus(TransferService.Status status){
        if(castSection!=null)castSection.onStatus(status);
        final boolean nowActive=status!=null&&status.active;
        int terminal=CastChipPolicy.terminal(wasTransferActive,nowActive,status==null?null:status.message);
        if(nowActive){doneFlash=false;failedFlash=false;}
        if(terminal==CastChipPolicy.TERMINAL_DONE){doneFlash=true;failedFlash=false;if(miniBar!=null){miniBar.removeCallbacks(clearDoneFlash);miniBar.postDelayed(clearDoneFlash,CastChipPolicy.DONE_FLASH_MS);}}
        else if(terminal==CastChipPolicy.TERMINAL_FAILED){failedFlash=true;doneFlash=false;}
        wasTransferActive=nowActive;
        runOnUiThread(new Runnable(){public void run(){updateDock();}});
    }
    @Override public void onQueueChanged(){if(castSection!=null)castSection.onQueueChanged();}
    @Override public void onRemoteState(TelemetrySnapshot snapshot){
        if(remoteSection!=null)remoteSection.onRemoteState(snapshot);
        if(nowPlayingSection!=null)nowPlayingSection.onRemoteState(snapshot);
        maybeAutoSurface(snapshot.nowPlaying);
        updateDock();
    }
    @Override public void onRemoteAck(String cid,String phase,String code){
        if(remoteSection!=null)remoteSection.onRemoteAck(cid,phase,code);
        if(nowPlayingSection!=null)nowPlayingSection.onRemoteAck(cid,phase,code);
    }
}

