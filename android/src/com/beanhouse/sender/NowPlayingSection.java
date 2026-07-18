package com.beanhouse.sender;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * BeanHouse tab — the live now-playing mirror of BeanHouseTV (design-revision §5.4,
 * ux-interaction.md §3). Poster/title from now-playing telemetry, an interpolated scrubber
 * ({@link NowPlayingInterpolator}: snap on each authoritative tick, advance locally between),
 * transport, and first-class audio-preset + subtitle cards riding {@code set-audio-preset} /
 * {@code set-subtitle} (app-control-protocol.md §3). Optimistic + revert-on-ack per ux §7.2.
 * Idle state carries the app-route chips; the whole surface is gated on {@code appRemoteEnabled}
 * (a valid app-hello this session) with the designed waiting state otherwise.
 *
 * <p>Functional per design; pixel-final on-device polish (dim mode, precision gears, marquee,
 * poster double-tap zones) lands in the integrating wave.
 */
final class NowPlayingSection implements Section {
    private static final int BLACK=Palette.BLACK;
    private static final int SURFACE1=Palette.SURFACE1;
    private static final int SURFACE2=Palette.SURFACE2;
    private static final int HAIRLINE=Palette.HAIRLINE;
    private static final int HAIRLINE_STRONG=Palette.HAIRLINE_STRONG;
    private static final int EMBER=Palette.EMBER;
    private static final int EMBER_DEEP=Palette.EMBER_DEEP;
    private static final int GOLD=Palette.GOLD;
    private static final int TEXT=Palette.TEXT;
    private static final int MUTED=Palette.MUTED;
    private static final int FAINT=Palette.FAINT;
    private static final int GREEN=Palette.GREEN;
    private static final int RED=Palette.RED;
    private static final int SCRUB_MAX=1000;
    private static final long TICK_MS=500;

    private final MainActivity host;
    private TransferService service;
    private View rootView;
    private TextView statusPill;
    private LinearLayout playingBlock,idleBlock;
    // Offline UX (#20): a normal, non-blocking info block — the old 88%-opaque clickable scrim
    // looked black AND ate touches. Tabs/nav stay reachable; state is shown, never veiled.
    private LinearLayout offlineBlock;
    private OfflineGlyphView offlineGlyph;
    private TextView offlineTitle,offlineBody,offlineHostLine,offlineHint;
    private Button offlineRetry;
    private TextView changeAddressLink;
    private View breathingDot;
    private boolean breathing;
    private ImageView poster;
    private TextView posterFallback,title,meta,elapsedLabel,totalLabel,nextUp;
    private SeekBar scrubber;
    private Button playPause;
    // #18 (Fable ruling): the rail lives on every tab (revision §3.1); capability gates for parity.
    private VolumeRailView rail;
    private LinearLayout transportRow,timesRow,routeChipsRow;
    private VolumeState volume=VolumeState.UNKNOWN;
    private int optimisticVolumeLevel=-1;
    private long lastVolumeSendAt;
    private int unsentVolumeLevel=-1;
    private LinearLayout audioCard,subtitleCard;
    private Button[] presetButtons;
    private Button subtitleToggle;
    private Button[] sizeButtons;

    // Mirror state.
    private boolean appRemoteEnabled,tvPeerReady,serverConnected;
    private String serverHost;
    // Connection-age watchdog (#20): "Connecting…" may stand in for "can't reach" only for the
    // grace window after the tab was shown; then the honest state escalates.
    private long shownAtMs=-1;
    private int lastLoggedGate=-1;
    private final Runnable gateWatchdog=new Runnable(){public void run(){if(shown&&rootView!=null)renderAll();}};
    private RemoteCapabilities caps;
    private NowPlaying np=NowPlaying.IDLE;
    private AvState av=AvState.UNKNOWN;
    private String queueNext;
    private final NowPlayingInterpolator interpolator=new NowPlayingInterpolator();
    private boolean shown,dragging;
    private long pendingSeekTargetMs=-1;
    private String pendingSeekCid;
    // Optimistic card state (-1 = render confirmed telemetry).
    private int optimisticPreset=-1;
    private int optimisticSubtitlesOn=-1; // -1 none, 0 off, 1 on
    private int optimisticSizeStep=-1;
    private final Map<String,Runnable> reverts=new HashMap<String,Runnable>();   // run only on failed/ignored/unsupported
    private final Map<String,Runnable> settles=new HashMap<String,Runnable>();   // run on any terminal ack (pending-look cleanup)
    // Poster loader (single in-flight, last-URL cache).
    private String loadedThumbUrl,loadingThumbUrl;
    private Bitmap loadedThumb;

    private final Runnable tick=new Runnable(){public void run(){
        if(!shown)return;
        renderPosition();
        if(rootView!=null&&np.isPlaying())rootView.postDelayed(this,TICK_MS);
    }};

    NowPlayingSection(MainActivity host){this.host=host;}
    @Override public String navId(){return "nowplaying";}
    private int dp(int v){return Math.round(v*host.getResources().getDisplayMetrics().density);}

    @Override public View onCreateView(){
        ScrollView scroll=new ScrollView(host);scroll.setBackgroundColor(BLACK);scroll.setFillViewport(true);
        // Right padding clears the edge volume rail's 40dp touch strip (#18).
        LinearLayout root=new LinearLayout(host);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(18),dp(22),dp(44),dp(28));

        // Header: wordmark + status pill (ux §1.3 — the strip integrates into this header).
        LinearLayout header=new LinearLayout(host);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(Gravity.CENTER_VERTICAL);
        TextView wordmark=new TextView(host);wordmark.setText("BeanHouse");wordmark.setTypeface(Typeface.create("serif",Typeface.BOLD));wordmark.setTextSize(22);wordmark.setTextColor(TEXT);
        TextView kicker=new TextView(host);kicker.setText("  NOW PLAYING");kicker.setTextSize(12);kicker.setTextColor(GOLD);kicker.setLetterSpacing(.14f);kicker.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        header.addView(wordmark);header.addView(kicker);
        // The + entry (APP-REDESIGN.md §2b): title left, + right (44dp, drawn plus) — opens the
        // send sheet. The status pill sits under the title so neither ever crowds the other.
        PlusView plus=new PlusView();
        plus.setBackground(rounded(SURFACE2,999,HAIRLINE_STRONG));
        plus.setContentDescription("Send a video to the TV");
        plus.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            host.showSendSheet();
        }});
        header.addView(new View(host),new LinearLayout.LayoutParams(0,0,1));
        header.addView(plus,new LinearLayout.LayoutParams(dp(44),dp(44)));
        root.addView(header);
        statusPill=new TextView(host);statusPill.setTextSize(12);statusPill.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));statusPill.setPadding(dp(12),dp(6),dp(12),dp(6));statusPill.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams pillP=new LinearLayout.LayoutParams(-2,-2);pillP.setMargins(0,dp(8),0,0);
        root.addView(statusPill,pillP);

        playingBlock=buildPlayingBlock();root.addView(playingBlock,marginTop(dp(16)));
        idleBlock=buildIdleBlock();root.addView(idleBlock,marginTop(dp(16)));
        offlineBlock=buildOfflineBlock();root.addView(offlineBlock,marginTop(dp(16)));

        // RESERVED — Photos strip slot (APP-REDESIGN.md §2b item 5, IMAGE-VIEWING.md): the
        // session strip of shared photos lands HERE, directly under Now-playing and above
        // Up next, so it reads as "what's on the TV right now". Zero IA disruption later.

        // Up next + Recent (the delivery surface) — built and driven by CastSection (stage 4).
        root.addView(host.castQueueBlock(scroll),marginTop(dp(24)));

        scroll.addView(root,new ScrollView.LayoutParams(-1,-1));

        // The rail floats on the holding-side edge over the scroll (same geometry as the Remote
        // tab). App-plane costumes only: LIVE when the mirror is live and the level is known,
        // otherwise HIDDEN — never RELATIVE/DORMANT here (those are Remote-tab affordances).
        FrameLayout outer=new FrameLayout(host);
        outer.addView(scroll,new FrameLayout.LayoutParams(-1,-1));
        rail=new VolumeRailView(host,new VolumeRailView.Host(){
            public void sendAbsoluteLevel(int level,boolean force){sendVolumeLevel(level,force);}
            public void sendRelativeStep(boolean up){}   // never RELATIVE on this tab
            public void sendMute(boolean live,boolean muted){if(live&&service!=null)service.sendAppCommand("set-mute","{\"muted\":"+muted+"}");}
            public void onDormantTap(){}                 // never DORMANT on this tab
            public int optimisticLevel(){return optimisticVolumeLevel;}
        });
        FrameLayout.LayoutParams railP=new FrameLayout.LayoutParams(dp(40),-1,Gravity.END);
        railP.setMargins(0,dp(12),dp(2),dp(12));
        outer.addView(rail,railP);

        rootView=outer;
        renderAll();
        return outer;
    }

    /** Absolute app-plane volume with the rail's send throttle (VolumeRailPolicy owns the math). */
    private void sendVolumeLevel(int level,boolean force){
        optimisticVolumeLevel=level;
        long now=SystemClock.elapsedRealtime();
        if(!force&&!VolumeRailPolicy.shouldSend(now,lastVolumeSendAt)){unsentVolumeLevel=level;return;}
        lastVolumeSendAt=now;unsentVolumeLevel=-1;
        if(service!=null)service.sendAppCommand("set-volume","{\"level\":"+VolumeRailPolicy.clamp(level)+"}");
    }

    /**
     * The offline/degraded info block (#20): centered content on the tab's own BLACK surface,
     * never an overlay — nothing is veiled and nothing eats touches. One block, four costumes
     * driven by {@link NowPlayingGatePolicy}.
     */
    private LinearLayout buildOfflineBlock(){
        LinearLayout block=new LinearLayout(host);block.setOrientation(LinearLayout.VERTICAL);block.setGravity(Gravity.CENTER_HORIZONTAL);block.setPadding(dp(24),dp(48),dp(24),dp(12));
        offlineGlyph=new OfflineGlyphView();
        block.addView(offlineGlyph,new LinearLayout.LayoutParams(dp(72),dp(72)));
        offlineTitle=new TextView(host);offlineTitle.setTextSize(17);offlineTitle.setTextColor(TEXT);offlineTitle.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));offlineTitle.setGravity(Gravity.CENTER);
        block.addView(offlineTitle,marginTop(dp(16)));
        offlineBody=new TextView(host);offlineBody.setTextSize(14);offlineBody.setTextColor(MUTED);offlineBody.setGravity(Gravity.CENTER);offlineBody.setLineSpacing(dp(3),1.15f);
        block.addView(offlineBody,marginTop(dp(8)));
        offlineHostLine=new TextView(host);offlineHostLine.setTextSize(14);offlineHostLine.setTextColor(FAINT);offlineHostLine.setTypeface(Typeface.MONOSPACE);offlineHostLine.setGravity(Gravity.CENTER);offlineHostLine.setSingleLine(true);
        block.addView(offlineHostLine,marginTop(dp(6)));
        offlineHint=new TextView(host);offlineHint.setTextSize(13);offlineHint.setTextColor(FAINT);offlineHint.setGravity(Gravity.CENTER);offlineHint.setLineSpacing(dp(3),1.15f);
        block.addView(offlineHint,marginTop(dp(8)));
        // Slow gold breathing dot (state b): the quiet "listening for the TV" heartbeat.
        breathingDot=new View(host);breathingDot.setBackground(rounded(GOLD,999,0));
        LinearLayout.LayoutParams dotP=new LinearLayout.LayoutParams(dp(8),dp(8));dotP.gravity=Gravity.CENTER_HORIZONTAL;dotP.setMargins(0,dp(18),0,0);
        block.addView(breathingDot,dotP);
        offlineRetry=new Button(host);offlineRetry.setText("Retry");offlineRetry.setAllCaps(false);offlineRetry.setTextSize(14);
        offlineRetry.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));offlineRetry.setTextColor(EMBER);
        offlineRetry.setBackground(rounded(SURFACE1,999,HAIRLINE_STRONG));offlineRetry.setMinHeight(dp(48));offlineRetry.setMinimumHeight(dp(48));offlineRetry.setMinWidth(dp(120));
        offlineRetry.setContentDescription("Retry connecting to the BeanHouse computer");
        offlineRetry.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            if(service!=null)service.reconnectSignal();
            // Re-enter the grace window so the tap visibly re-tries instead of re-alarming instantly.
            shownAtMs=SystemClock.elapsedRealtime();
            renderAll();
        }});
        LinearLayout.LayoutParams retryP=new LinearLayout.LayoutParams(-2,-2);retryP.gravity=Gravity.CENTER_HORIZONTAL;retryP.setMargins(0,dp(20),0,0);
        block.addView(offlineRetry,retryP);
        changeAddressLink=new TextView(host);changeAddressLink.setText("Change computer address");changeAddressLink.setTextSize(13);changeAddressLink.setTextColor(GOLD);
        changeAddressLink.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));changeAddressLink.setGravity(Gravity.CENTER);changeAddressLink.setPadding(dp(12),dp(12),dp(12),dp(12));
        changeAddressLink.setContentDescription("Change the BeanHouse computer address");
        changeAddressLink.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            host.showTab("settings");
        }});
        LinearLayout.LayoutParams linkP=new LinearLayout.LayoutParams(-2,-2);linkP.gravity=Gravity.CENTER_HORIZONTAL;linkP.setMargins(0,dp(6),0,0);
        block.addView(changeAddressLink,linkP);
        return block;
    }

    /** Drawn 44dp plus — no Unicode glyph (tofu risk, #21 policy). */
    private final class PlusView extends View {
        private final Paint stroke=new Paint(Paint.ANTI_ALIAS_FLAG);
        PlusView(){super(host);stroke.setColor(TEXT);stroke.setStrokeWidth(dp(2));stroke.setStrokeCap(Paint.Cap.ROUND);}
        @Override protected void onDraw(Canvas canvas){
            float cx=getWidth()/2f,cy=getHeight()/2f,arm=dp(7);
            canvas.drawLine(cx-arm,cy,cx+arm,cy,stroke);
            canvas.drawLine(cx,cy-arm,cx,cy+arm,stroke);
        }
    }

    /** Drawn state glyph: an unplugged house (slash) for "can't reach", a moon for "TV offline" — no tofu risk. */
    private final class OfflineGlyphView extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        private boolean houseSlash=true;   // false = moon
        OfflineGlyphView(){super(host);paint.setStyle(Paint.Style.STROKE);paint.setStrokeCap(Paint.Cap.ROUND);}
        void setMode(boolean unpluggedHouse){if(houseSlash!=unpluggedHouse){houseSlash=unpluggedHouse;invalidate();}}
        @Override protected void onDraw(Canvas canvas){
            float w=getWidth(),h=getHeight(),cx=w/2f,cy=h/2f;
            paint.setStrokeWidth(dp(2));
            if(houseSlash){
                paint.setColor(MUTED);
                // house: roof + walls + floor
                float half=w*0.30f,top=cy-h*0.26f,floor=cy+h*0.24f,eave=cy-h*0.04f;
                android.graphics.Path house=new android.graphics.Path();
                house.moveTo(cx-half,eave);house.lineTo(cx,top);house.lineTo(cx+half,eave);
                house.moveTo(cx-half*0.78f,eave);house.lineTo(cx-half*0.78f,floor);house.lineTo(cx+half*0.78f,floor);house.lineTo(cx+half*0.78f,eave);
                canvas.drawPath(house,paint);
                // the slash: unmistakably "not reachable"
                paint.setColor(RED);
                canvas.drawLine(cx-w*0.34f,cy+h*0.32f,cx+w*0.34f,cy-h*0.34f,paint);
            }else{
                paint.setColor(MUTED);
                // crescent moon: big circle minus offset circle, drawn as two arcs
                float r=Math.min(w,h)*0.30f;
                android.graphics.RectF outer=new android.graphics.RectF(cx-r,cy-r,cx+r,cy+r);
                canvas.drawArc(outer,-50f,250f,false,paint);
                android.graphics.RectF inner=new android.graphics.RectF(cx-r*0.55f,cy-r*1.05f,cx+r*1.25f,cy+r*0.75f);
                canvas.drawArc(inner,205f,-155f,false,paint);
            }
        }
    }

    private LinearLayout.LayoutParams marginTop(int px){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,px,0,0);return p;}

    private LinearLayout buildPlayingBlock(){
        LinearLayout block=new LinearLayout(host);block.setOrientation(LinearLayout.VERTICAL);

        // Poster + fallback glyph.
        FrameLayout posterFrame=new FrameLayout(host);
        posterFallback=new TextView(host);posterFallback.setText("▶");posterFallback.setTextSize(34);posterFallback.setTextColor(FAINT);posterFallback.setGravity(Gravity.CENTER);posterFallback.setBackground(rounded(SURFACE2,18,HAIRLINE));
        poster=new ImageView(host);poster.setScaleType(ImageView.ScaleType.CENTER_CROP);poster.setBackground(rounded(SURFACE2,18,HAIRLINE));poster.setContentDescription("Poster of the film playing on BeanHouse TV");
        posterFrame.addView(posterFallback,new FrameLayout.LayoutParams(dp(148),dp(200),Gravity.CENTER_HORIZONTAL));
        posterFrame.addView(poster,new FrameLayout.LayoutParams(dp(148),dp(200),Gravity.CENTER_HORIZONTAL));
        block.addView(posterFrame,marginTop(0));

        title=new TextView(host);title.setTextSize(19);title.setTextColor(TEXT);title.setTypeface(Typeface.create("serif",Typeface.BOLD));title.setGravity(Gravity.CENTER);title.setSingleLine(true);title.setEllipsize(TextUtils.TruncateAt.MARQUEE);title.setSelected(true);
        block.addView(title,marginTop(dp(12)));
        meta=new TextView(host);meta.setTextSize(13);meta.setTextColor(MUTED);meta.setGravity(Gravity.CENTER);
        block.addView(meta,marginTop(dp(4)));

        // Scrubber: timestamps + seek bar (ux §3.2 — commit on release, preview during drag).
        timesRow=new LinearLayout(host);timesRow.setOrientation(LinearLayout.HORIZONTAL);
        elapsedLabel=timeLabel();totalLabel=timeLabel();totalLabel.setGravity(Gravity.END);
        timesRow.addView(elapsedLabel,new LinearLayout.LayoutParams(0,-2,1));timesRow.addView(totalLabel,new LinearLayout.LayoutParams(0,-2,1));
        block.addView(timesRow,marginTop(dp(16)));
        scrubber=new SeekBar(host);scrubber.setMax(SCRUB_MAX);
        scrubber.setProgressTintList(android.content.res.ColorStateList.valueOf(GOLD));
        scrubber.setThumbTintList(android.content.res.ColorStateList.valueOf(EMBER));
        scrubber.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.argb(51,255,255,255)));
        scrubber.setContentDescription("Playback position");
        scrubber.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar b){if(!appRemoteEnabled||!np.hasItem())return;dragging=true;b.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);}
            public void onProgressChanged(SeekBar b,int progress,boolean fromUser){if(fromUser&&dragging)elapsedLabel.setText(ScrubberMath.formatTime(ScrubberMath.targetMs(progress,SCRUB_MAX,np.durationMs)));}
            public void onStopTrackingTouch(SeekBar b){
                if(!dragging)return;
                dragging=false;
                if(!appRemoteEnabled||service==null||np.durationMs<=0){renderPosition();return;}
                sendSeekTo(b,ScrubberMath.targetMs(b.getProgress(),SCRUB_MAX,np.durationMs));
            }
        });
        block.addView(scrubber,marginTop(dp(4)));

        // Transport: prev · back 10 s · play/pause · forward 10 s · next.
        transportRow=new LinearLayout(host);transportRow.setOrientation(LinearLayout.HORIZONTAL);transportRow.setGravity(Gravity.CENTER_VERTICAL);
        addTransport(transportRow,"⏮","prev","Previous in queue",false);
        addSkip(transportRow,"−10s",-10000);
        playPause=addTransport(transportRow,"⏯","toggle","Play or pause",true);
        addSkip(transportRow,"+10s",10000);
        addTransport(transportRow,"⏭","next","Next in queue",false);
        block.addView(transportRow,marginTop(dp(14)));

        audioCard=buildAudioCard();block.addView(audioCard,marginTop(dp(18)));
        subtitleCard=buildSubtitleCard();block.addView(subtitleCard,marginTop(dp(12)));

        nextUp=new TextView(host);nextUp.setTextSize(13);nextUp.setTextColor(MUTED);nextUp.setPadding(dp(4),dp(14),dp(4),0);
        block.addView(nextUp);
        return block;
    }

    private LinearLayout buildIdleBlock(){
        LinearLayout block=new LinearLayout(host);block.setOrientation(LinearLayout.VERTICAL);block.setGravity(Gravity.CENTER_HORIZONTAL);block.setPadding(0,dp(40),0,0);
        TextView glyph=new TextView(host);glyph.setText("☾");glyph.setTextSize(30);glyph.setTextColor(FAINT);glyph.setGravity(Gravity.CENTER);block.addView(glyph);
        TextView line=new TextView(host);line.setText("Nothing playing on BeanHouse TV");line.setTextSize(16);line.setTextColor(MUTED);line.setGravity(Gravity.CENTER);block.addView(line,marginTop(dp(12)));
        TextView hint=new TextView(host);hint.setText("Share a video to BeanHouse from any app, tap +, or jump into the app:");hint.setTextSize(13);hint.setTextColor(FAINT);hint.setGravity(Gravity.CENTER);block.addView(hint,marginTop(dp(6)));
        routeChipsRow=new LinearLayout(host);routeChipsRow.setOrientation(LinearLayout.HORIZONTAL);
        addRouteChip(routeChipsRow,"Home","home");addRouteChip(routeChipsRow,"Library","library");addRouteChip(routeChipsRow,"Sources","sources");addRouteChip(routeChipsRow,"Queue","queue");
        block.addView(routeChipsRow,marginTop(dp(18)));
        return block;
    }

    private LinearLayout buildAudioCard(){
        LinearLayout card=card("AUDIO PRESET");
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);
        presetButtons=new Button[AvControlArgs.PRESET_IDS.length];
        String[] shortLabels={"Off","Dialogue","Night","Normalize"};
        for(int i=0;i<presetButtons.length;i++){
            final int index=i;
            Button b=new Button(host);b.setText(shortLabels[i]);b.setAllCaps(false);b.setTextSize(12);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setMinHeight(dp(48));b.setMinWidth(0);b.setPadding(dp(2),0,dp(2),0);
            b.setContentDescription(AvControlArgs.PRESET_LABELS[i]+" audio preset");
            b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onPresetTap(v,index);}});
            presetButtons[i]=b;row.addView(b,cell());
        }
        card.addView(row,marginTop(dp(8)));
        return card;
    }

    private LinearLayout buildSubtitleCard(){
        LinearLayout card=card("SUBTITLES");
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);
        subtitleToggle=new Button(host);subtitleToggle.setAllCaps(false);subtitleToggle.setTextSize(13);subtitleToggle.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));subtitleToggle.setMinHeight(dp(48));
        subtitleToggle.setContentDescription("Subtitles on or off");
        subtitleToggle.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onSubtitleToggle(v);}});
        LinearLayout.LayoutParams tP=new LinearLayout.LayoutParams(0,-2,1.6f);tP.setMargins(0,0,dp(6),0);
        row.addView(subtitleToggle,tP);
        sizeButtons=new Button[AvControlArgs.SIZE_PCTS.length];
        int[] sizesSp={11,13,15,18};
        for(int i=0;i<sizeButtons.length;i++){
            final int index=i;
            Button b=new Button(host);b.setText("A");b.setAllCaps(false);b.setTextSize(sizesSp[i]);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setMinHeight(dp(48));b.setMinWidth(0);b.setPadding(0,0,0,0);
            b.setContentDescription(AvControlArgs.SIZE_LABELS[i]+" subtitle size");
            b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onSizeTap(v,index);}});
            sizeButtons[i]=b;
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(3),0,dp(3),0);row.addView(b,p);
        }
        card.addView(row,marginTop(dp(8)));
        return card;
    }

    private LinearLayout card(String label){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);card.setBackground(rounded(SURFACE1,18,HAIRLINE));card.setPadding(dp(14),dp(12),dp(14),dp(12));
        TextView l=new TextView(host);l.setText(label);l.setTextSize(11);l.setTextColor(GOLD);l.setLetterSpacing(.12f);l.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        card.addView(l);
        return card;
    }

    // ---- command senders (optimistic + revert-on-ack, ux §7.2) ----

    private void sendSeekTo(View v,final long targetMs){
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        pendingSeekTargetMs=targetMs;
        interpolator.sample(targetMs,np.durationMs,np.isPlaying(),np.speed,SystemClock.elapsedRealtime());
        renderPosition();
        final String cid=service.sendAppCommand("seek-to","{\"positionMs\":"+targetMs+"}");
        if(cid==null){pendingSeekTargetMs=-1;return;}
        pendingSeekCid=cid;
        reverts.put(cid,new Runnable(){public void run(){pendingSeekTargetMs=-1;pendingSeekCid=null;resampleFromTelemetry();renderPosition();}});
    }

    private void addSkip(LinearLayout parent,String label,final int deltaMs){
        Button b=new Button(host);b.setText(label);b.setAllCaps(false);b.setTextColor(TEXT);b.setTextSize(13);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setBackground(rounded(SURFACE1,16,HAIRLINE));b.setMinHeight(dp(52));b.setMinWidth(0);
        b.setContentDescription((deltaMs<0?"Back ":"Forward ")+Math.abs(deltaMs/1000)+" seconds");
        b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            if(!appRemoteEnabled||service==null||!np.hasItem())return;
            v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            long target=interpolator.positionAt(SystemClock.elapsedRealtime())+deltaMs;
            if(target<0)target=0;
            if(np.durationMs>0&&target>np.durationMs)target=np.durationMs;
            interpolator.sample(target,np.durationMs,np.isPlaying(),np.speed,SystemClock.elapsedRealtime());
            renderPosition();
            service.sendAppCommand("seek","{\"deltaMs\":"+deltaMs+"}");
        }});
        parent.addView(b,cell());
    }

    private Button addTransport(LinearLayout parent,String glyph,final String action,String desc,boolean hero){
        final Button b=new Button(host);b.setText(glyph);b.setAllCaps(false);b.setTextSize(hero?24:19);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setMinHeight(dp(hero?64:52));b.setMinWidth(0);b.setContentDescription(desc);
        b.setTextColor(TEXT);b.setBackground(rounded(hero?EMBER_DEEP:SURFACE1,hero?22:16,hero?HAIRLINE_STRONG:HAIRLINE));
        b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            if(!appRemoteEnabled||service==null)return;
            b.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            final String cid=service.sendAppCommand("transport","{\"action\":\""+action+"\"}");
            if(cid==null)return;
            final Runnable dim=new Runnable(){public void run(){if(settles.containsKey(cid))b.setAlpha(.55f);}};
            b.postDelayed(dim,AppCommandTracker.RECEIVED_TIMEOUT_MS);
            settles.put(cid,new Runnable(){public void run(){b.removeCallbacks(dim);b.setAlpha(1f);}});
        }});
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,hero?1.3f:1);p.setMargins(dp(3),0,dp(3),0);parent.addView(b,p);
        return b;
    }

    private void onPresetTap(View v,int index){
        if(!appRemoteEnabled||service==null)return;
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        final int previous=optimisticPreset;
        optimisticPreset=index;stylePresets();
        final String cid=service.sendAppCommand("set-audio-preset",AvControlArgs.presetArgs(AvControlArgs.PRESET_IDS[index]));
        if(cid==null){optimisticPreset=previous;stylePresets();return;}
        reverts.put(cid,new Runnable(){public void run(){optimisticPreset=-1;stylePresets();}});
    }

    private void onSubtitleToggle(View v){
        if(!appRemoteEnabled||service==null)return;
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        boolean currentlyOn=optimisticSubtitlesOn>=0?optimisticSubtitlesOn==1:av.subtitlesOn();
        final boolean turnOn=!currentlyOn;
        optimisticSubtitlesOn=turnOn?1:0;styleSubtitles();
        final String cid=service.sendAppCommand("set-subtitle",AvControlArgs.subtitleModeArgs(turnOn,av.subtitleMode));
        if(cid==null){optimisticSubtitlesOn=-1;styleSubtitles();return;}
        reverts.put(cid,new Runnable(){public void run(){optimisticSubtitlesOn=-1;styleSubtitles();}});
    }

    private void onSizeTap(View v,int step){
        if(!appRemoteEnabled||service==null)return;
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        optimisticSizeStep=step;styleSubtitles();
        final String cid=service.sendAppCommand("set-subtitle",AvControlArgs.subtitleSizeArgs(AvControlArgs.SIZE_PCTS[step]));
        if(cid==null){optimisticSizeStep=-1;styleSubtitles();return;}
        reverts.put(cid,new Runnable(){public void run(){optimisticSizeStep=-1;styleSubtitles();}});
    }

    private void addRouteChip(LinearLayout parent,String label,final String route){
        Button b=new Button(host);b.setText(label);b.setAllCaps(false);b.setTextColor(MUTED);b.setTextSize(13);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setBackground(rounded(SURFACE2,999,HAIRLINE));b.setMinHeight(dp(44));b.setMinWidth(0);
        b.setContentDescription("Open "+label+" on the TV");
        b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            if(!appRemoteEnabled||service==null)return;
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            service.sendAppCommand("navigate-to-screen","{\"route\":\""+route+"\"}");
        }});
        parent.addView(b,cell());
    }

    // ---- acks (MainActivity routes these here) ----
    void onRemoteAck(String cid,String phase,String code){
        if("received".equals(phase))return;
        Runnable settle=settles.remove(cid);
        Runnable revert=reverts.remove(cid);
        if(settle!=null)settle.run();
        if("applied".equals(phase)){
            // Optimistic state holds until the confirming telemetry frame re-renders it.
            if(cid.equals(pendingSeekCid))pendingSeekCid=null;
            return;
        }
        if(revert==null&&settle==null)return;
        if(revert!=null)revert.run();
        if(rootView!=null)rootView.performHapticFeedback(Build.VERSION.SDK_INT>=30?17:HapticFeedbackConstants.LONG_PRESS); // 17 = REJECT (API 30); literal keeps the android-23 dx path building
        String reason=code==null||code.length()==0?phase:code;
        android.widget.Toast.makeText(host,"TV "+("ignored".equals(phase)?"ignored that ("+reason+")":"unsupported".equals(phase)?"can't do that yet ("+reason+")":"couldn't apply that ("+reason+")"),android.widget.Toast.LENGTH_SHORT).show();
    }

    // ---- telemetry (MainActivity routes these here) ----
    void onRemoteState(TelemetrySnapshot snapshot){
        boolean sameNp=np==snapshot.nowPlaying;
        appRemoteEnabled=snapshot.appRemoteEnabled;tvPeerReady=snapshot.tvPeerReady;caps=snapshot.capabilities;
        serverConnected=snapshot.serverConnected;serverHost=snapshot.serverHost;
        volume=snapshot.volume;
        // Volume reconcile: telemetry truth wins at rest (same contract as the Remote tab's rail).
        if(volume.known()&&rail!=null&&!rail.dragging)optimisticVolumeLevel=-1;
        AvState previousAv=av;
        np=snapshot.nowPlaying;av=snapshot.avState;queueNext=snapshot.queueNextName;
        if(!sameNp){
            // Authoritative tick: release an optimistic seek once telemetry lands near its target
            // (or once its ack resolved), then re-anchor — drift-snap is inherent to re-anchoring.
            if(pendingSeekTargetMs>=0&&(pendingSeekCid==null||!ScrubberMath.driftExceeds(np.positionMs,pendingSeekTargetMs)))pendingSeekTargetMs=-1;
            if(pendingSeekTargetMs<0)resampleFromTelemetry();
        }
        if(previousAv!=av){optimisticPreset=-1;if(av.subtitleMode!=null)optimisticSubtitlesOn=-1;if(av.subtitleSizePct>=0)optimisticSizeStep=-1;}
        if(rootView!=null)renderAll();
        scheduleTick();
    }

    private void resampleFromTelemetry(){interpolator.sample(np.positionMs,np.durationMs,np.isPlaying(),np.speed,SystemClock.elapsedRealtime());}

    private void scheduleTick(){
        if(rootView==null)return;
        rootView.removeCallbacks(tick);
        if(shown&&np.isPlaying())rootView.postDelayed(tick,TICK_MS);
    }

    // ---- rendering ----
    private void renderAll(){
        long sinceShown=shownAtMs<0?Long.MAX_VALUE:SystemClock.elapsedRealtime()-shownAtMs;
        int gate=NowPlayingGatePolicy.state(serverConnected,tvPeerReady,appRemoteEnabled,sinceShown);
        if(gate!=lastLoggedGate){
            lastLoggedGate=gate;
            LogStore.i("nowplaying","nowplaying_state",null,"state="+NowPlayingGatePolicy.logName(gate)+" host="+serverHost+" serverConnected="+serverConnected+" tvPeerReady="+tvPeerReady+" appRemoteEnabled="+appRemoteEnabled);
        }
        // Watchdog: while a grace-window "Connecting…" stands in for the honest state, schedule the escalation check.
        if(rootView!=null){
            rootView.removeCallbacks(gateWatchdog);
            if(NowPlayingGatePolicy.watchdogPending(gate))rootView.postDelayed(gateWatchdog,Math.max(250,NowPlayingGatePolicy.CONNECT_GRACE_MS-sinceShown+50));
        }
        boolean live=!NowPlayingGatePolicy.showsInfoBlock(gate);
        boolean hasItem=live&&np.hasItem();
        playingBlock.setVisibility(hasItem?View.VISIBLE:View.GONE);
        idleBlock.setVisibility(live&&!hasItem?View.VISIBLE:View.GONE);
        offlineBlock.setVisibility(live?View.GONE:View.VISIBLE);
        if(routeChipsRow!=null)routeChipsRow.setVisibility(caps!=null&&caps.navigate?View.VISIBLE:View.GONE);
        if(!live)renderOffline(gate);
        else setBreathing(false);

        statusPill.setText(gate==NowPlayingGatePolicy.LIVE?("playing".equals(np.state)?"● Playing":"paused".equals(np.state)?"● Paused":"buffering".equals(np.state)?"◐ Buffering…":"● On BeanHouse")
            :gate==NowPlayingGatePolicy.WAITING_APP||gate==NowPlayingGatePolicy.CONNECTING?"◐ Connecting…"
            :gate==NowPlayingGatePolicy.TV_OFFLINE?"○ TV offline":"○ No connection");
        statusPill.setTextColor(gate==NowPlayingGatePolicy.LIVE?GREEN:gate==NowPlayingGatePolicy.WAITING_APP||gate==NowPlayingGatePolicy.CONNECTING?GOLD:RED);
        statusPill.setBackground(rounded(gate==NowPlayingGatePolicy.LIVE?Color.argb(40,73,89,57):SURFACE1,999,HAIRLINE));

        // The rail on this tab is app-plane only: LIVE with a known level, else HIDDEN (#18).
        if(rail!=null)rail.apply(appRemoteEnabled&&volume.known()?VolumeRailPolicy.LIVE:VolumeRailPolicy.HIDDEN,volume.level,volume.muted);

        if(hasItem){
            title.setText(np.name);
            String state="playing".equals(np.state)?"Playing":"paused".equals(np.state)?"Paused":"buffering".equals(np.state)?"Buffering…":"Idle";
            meta.setText(state+(np.durationMs>0?" · "+ScrubberMath.formatTime(np.durationMs):"")+(np.speed!=1?" · "+trimSpeed(np.speed)+"x":""));
            playPause.setText(np.isPlaying()?"⏸":"▶");
            // Capability gates (#18): only surface what THIS TV app advertised in its hello.
            boolean canTransport=caps!=null&&caps.transport,canSeek=caps!=null&&caps.seekTo;
            transportRow.setVisibility(canTransport?View.VISIBLE:View.GONE);
            timesRow.setVisibility(canSeek?View.VISIBLE:View.GONE);
            scrubber.setVisibility(canSeek?View.VISIBLE:View.GONE);
            renderPosition();
            renderPoster();
            audioCard.setVisibility(caps!=null&&caps.audioPreset?View.VISIBLE:View.GONE);
            subtitleCard.setVisibility(caps!=null&&(caps.subtitleOnOff||caps.subtitleSize)?View.VISIBLE:View.GONE);
            stylePresets();styleSubtitles();
            boolean hasNext=queueNext!=null&&queueNext.length()>0;
            nextUp.setText(hasNext?"Next up: "+queueNext:"");
            nextUp.setVisibility(hasNext?View.VISIBLE:View.GONE);
        }
    }

    private String trimSpeed(double speed){return speed==Math.floor(speed)?String.valueOf((long)speed):String.valueOf(speed);}

    private void renderPosition(){
        if(scrubber==null||dragging)return;
        long pos=pendingSeekTargetMs>=0?pendingSeekTargetMs:interpolator.positionAt(SystemClock.elapsedRealtime());
        scrubber.setProgress(ScrubberMath.progressFor(pos,np.durationMs,SCRUB_MAX));
        elapsedLabel.setText(ScrubberMath.formatTime(pos));
        totalLabel.setText(ScrubberMath.formatTime(np.durationMs));
    }

    private void renderPoster(){
        final String url=np.thumbnail;
        if(url==null||url.length()==0){poster.setImageBitmap(null);poster.setVisibility(View.INVISIBLE);posterFallback.setVisibility(View.VISIBLE);loadedThumbUrl=null;loadedThumb=null;return;}
        if(url.equals(loadedThumbUrl)&&loadedThumb!=null){poster.setImageBitmap(loadedThumb);poster.setVisibility(View.VISIBLE);posterFallback.setVisibility(View.INVISIBLE);return;}
        if(url.equals(loadingThumbUrl))return;
        loadingThumbUrl=url;
        poster.setVisibility(View.INVISIBLE);posterFallback.setVisibility(View.VISIBLE);
        new Thread(new Runnable(){public void run(){
            Bitmap fetched=null;HttpURLConnection connection=null;
            try{
                connection=(HttpURLConnection)new URL(url).openConnection();
                connection.setConnectTimeout(4000);connection.setReadTimeout(6000);
                InputStream in=connection.getInputStream();
                try{fetched=BitmapFactory.decodeStream(in);}finally{try{in.close();}catch(Exception ignored){}}
            }catch(Exception error){LogStore.w("appcontrol","poster_fetch_failed",null,error.getClass().getSimpleName()+": "+String.valueOf(error.getMessage()));}
            finally{if(connection!=null)try{connection.disconnect();}catch(Exception ignored){}}
            final Bitmap result=fetched;
            if(rootView!=null)rootView.post(new Runnable(){public void run(){
                if(!url.equals(loadingThumbUrl))return;
                loadingThumbUrl=null;
                if(result==null||!url.equals(np.thumbnail))return;
                loadedThumbUrl=url;loadedThumb=result;
                poster.setImageBitmap(result);poster.setVisibility(View.VISIBLE);posterFallback.setVisibility(View.INVISIBLE);
            }});
        }},"BeanHousePoster").start();
    }

    private void stylePresets(){
        if(presetButtons==null)return;
        int confirmed=AvControlArgs.presetIndex(av.audioPreset);
        int selected=optimisticPreset>=0?optimisticPreset:confirmed;
        boolean pending=optimisticPreset>=0&&optimisticPreset!=confirmed;
        for(int i=0;i<presetButtons.length;i++){
            boolean active=i==selected;
            presetButtons[i].setTextColor(active?TEXT:MUTED);
            presetButtons[i].setBackground(rounded(active?EMBER_DEEP:SURFACE2,14,active?HAIRLINE_STRONG:HAIRLINE));
            presetButtons[i].setAlpha(active&&pending?.75f:1f); // confirm-pulse placeholder until the polish wave
        }
    }

    private void styleSubtitles(){
        if(subtitleToggle==null)return;
        boolean on=optimisticSubtitlesOn>=0?optimisticSubtitlesOn==1:av.subtitlesOn();
        String track="external".equals(av.subtitleMode)?"External":"embedded".equals(av.subtitleMode)?"Embedded":null;
        subtitleToggle.setText(on?(track==null?"ON":"ON · "+track):"OFF");
        subtitleToggle.setTextColor(on?TEXT:MUTED);
        subtitleToggle.setBackground(rounded(on?EMBER_DEEP:SURFACE2,14,on?HAIRLINE_STRONG:HAIRLINE));
        boolean sizeCapable=caps!=null&&caps.subtitleSize;
        int step=optimisticSizeStep>=0?optimisticSizeStep:AvControlArgs.sizeStepForPct(av.subtitleSizePct);
        for(int i=0;i<sizeButtons.length;i++){
            boolean active=sizeCapable&&i==step;
            sizeButtons[i].setVisibility(sizeCapable?View.VISIBLE:View.GONE);
            sizeButtons[i].setTextColor(active?TEXT:MUTED);
            sizeButtons[i].setBackground(rounded(active?EMBER_DEEP:SURFACE2,14,active?HAIRLINE_STRONG:HAIRLINE));
        }
    }

    /** Costume the offline block for states a/b/c (#20 — copy per the Fable ruling; state shown, not narrated at length). */
    private void renderOffline(int gate){
        String host=serverHost==null||serverHost.length()==0?"(no address set)":serverHost;
        boolean unreachable=gate==NowPlayingGatePolicy.SERVER_UNREACHABLE;
        offlineGlyph.setMode(unreachable);
        offlineHostLine.setVisibility(unreachable?View.VISIBLE:View.GONE);
        offlineRetry.setVisibility(NowPlayingGatePolicy.showsRetry(gate)?View.VISIBLE:View.GONE);
        changeAddressLink.setVisibility(NowPlayingGatePolicy.showsRetry(gate)?View.VISIBLE:View.GONE);
        if(unreachable){
            offlineTitle.setText("Can't reach BeanHouse");
            offlineBody.setText("No BeanHouse computer is answering at");
            offlineHostLine.setText(host);
            offlineHint.setText("Make sure it's running on your computer, or set the address.");
            setBreathing(false);
        }else if(gate==NowPlayingGatePolicy.TV_OFFLINE){
            offlineTitle.setText("TV isn't connected");
            offlineBody.setText("BeanHouse is running here, but the television hasn't joined.");
            offlineHint.setText("Open BeanHouse on the TV and this tab becomes its live mirror.");
            setBreathing(true);
        }else{   // WAITING_APP or the grace-window CONNECTING
            offlineTitle.setText(gate==NowPlayingGatePolicy.WAITING_APP?"Waiting for the BeanHouse TV app…":"Connecting…");
            offlineBody.setText(gate==NowPlayingGatePolicy.WAITING_APP?"Update BeanHouse on the TV.":"Looking for the BeanHouse computer.");
            offlineHint.setText("");
            setBreathing(true);
        }
    }

    /** The slow gold breathing dot (state b/c): a 2.4 s alpha sine, stopped dead when hidden. */
    private void setBreathing(boolean on){
        if(breathingDot==null)return;
        if(on&&!shown)on=false;   // never animate a hidden tab (P0-1 spirit)
        breathingDot.setVisibility(on?View.VISIBLE:View.GONE);
        if(on==breathing)return;
        breathing=on;
        breathingDot.animate().cancel();
        if(on)breatheStep(true);
        else breathingDot.setAlpha(1f);
    }
    private void breatheStep(final boolean dim){
        if(!breathing||breathingDot==null)return;
        breathingDot.animate().alpha(dim?.25f:1f).setDuration(1200).withEndAction(new Runnable(){public void run(){breatheStep(!dim);}});
    }

    // ---- styling helpers ----
    private GradientDrawable rounded(int fill,int radius,int stroke){GradientDrawable g=new GradientDrawable();g.setColor(fill);g.setCornerRadius(dp(radius));if(stroke!=0)g.setStroke(dp(1),stroke);return g;}
    private TextView timeLabel(){TextView t=new TextView(host);t.setTextSize(12);t.setTextColor(MUTED);t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));return t;}
    private LinearLayout.LayoutParams cell(){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(4),0,dp(4),0);return p;}

    // ---- lifecycle ----
    @Override public void onShown(){shown=true;shownAtMs=SystemClock.elapsedRealtime();if(service!=null){TelemetrySnapshot s=service.getRemoteSnapshot();if(s!=null)onRemoteState(s);}else if(rootView!=null)renderAll();scheduleTick();}
    @Override public void onHidden(){shown=false;setBreathing(false);if(rootView!=null){rootView.removeCallbacks(tick);rootView.removeCallbacks(gateWatchdog);}}
    @Override public void onServiceBound(TransferService service){this.service=service;shownAtMs=SystemClock.elapsedRealtime();if(rootView!=null){TelemetrySnapshot s=service.getRemoteSnapshot();if(s!=null)onRemoteState(s);}}
    @Override public void onServiceUnbound(){this.service=null;appRemoteEnabled=false;tvPeerReady=false;serverConnected=false;reverts.clear();settles.clear();if(rootView!=null)renderAll();}
    @Override public void onDestroy(){if(rootView!=null){rootView.removeCallbacks(tick);rootView.removeCallbacks(gateWatchdog);}}
}
