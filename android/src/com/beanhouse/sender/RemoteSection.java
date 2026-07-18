package com.beanhouse.sender;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.SystemClock;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.HashMap;
import java.util.Map;

/**
 * Remote tab — the TV-first primary surface (design-revision-all-features.md §5). One television
 * remote: hero activity chip + Source chip, the pad region with the unlabeled
 * trackpad/D-pad/Keys/Pointer/Type mode strip, one four-button tier, power small in the top
 * corner, and the live absolute volume
 * rail on the holding-side edge. Routing is invisible: gestures ride the app plane when BeanHouse
 * is live (green) and Samsung keys otherwise (amber, token-gated); opacity tracks the routing
 * context. Token-gated controls sit dormant at 45% — touching one IS the pairing gesture and
 * raises the wordless diorama card (§4). All decisions live in the host-tested policies
 * ({@link PadRoutePolicy}, {@link VolumeRailPolicy}, {@link PairingCardPolicy},
 * {@link HeroPillPolicy}); this class is the renderer.
 */
final class RemoteSection implements Section {
    // visual-design.md §2 tokens
    private static final int BLACK=Palette.BLACK;
    private static final int SURFACE1=Palette.SURFACE1;
    private static final int SURFACE2=Palette.SURFACE2;
    private static final int SURFACE3=Palette.SURFACE3;
    private static final int HAIRLINE=Palette.HAIRLINE;
    private static final int HAIRLINE_STRONG=Palette.HAIRLINE_STRONG;
    private static final int EMBER=Palette.EMBER;
    private static final int EMBER_DEEP=Palette.EMBER_DEEP;
    private static final int EMBER_GLOW=Palette.EMBER_GLOW;
    private static final int GOLD=Palette.GOLD;
    private static final int TEXT=Palette.TEXT;
    private static final int MUTED=Palette.MUTED;
    private static final int FAINT=Palette.FAINT;
    private static final int GREEN=Palette.GREEN;
    private static final int GREEN_DIM=Color.argb(64,73,89,57);
    private static final int RED=Palette.RED;
    private static final int ON_EMBER=Palette.ON_EMBER;
    private static final float DORMANT_ALPHA=.45f;
    private static final float UNAVAILABLE_ALPHA=.35f;
    private static final int PAD_TRACKPAD=0,PAD_DPAD=1,PAD_KEYS=2,PAD_POINTER=3,PAD_TEXT=4;

    private final MainActivity host;
    private TransferService service;
    private View rootView;
    // header + chips
    private TextView statusLine,quietError;
    private Button heroChip,sourceChip;
    private ImageButton powerBtn;   // drawn from the bundled ic_power asset — U+23FB is tofu on this device (#21)
    private View picModeBtn;   // cycles TV picture mode (the graceful stand-in for a brightness slider)
    // pad region
    private FrameLayout padArea;
    private TrackpadView trackpad;
    private PointerPadView pointerPad;
    private LinearLayout dpadCluster,keysGrid,textFace,modeStrip;
    private ScrollView keysScroll;
    private EditText textEntry;
    // Clipboard paste chip (#28): reads the clipboard ONLY on explicit tap; content never logged.
    private ImageButton pasteBtn;
    // Voice (#10): phone-side on-device STT into the text field; only text rides to the TV.
    private MicButton micBtn;
    private android.speech.SpeechRecognizer speech;
    private int micState=MicPolicy.IDLE;
    static final int MIC_PERMISSION_REQUEST=4111;
    // Customizable quick-launch rail (#12): tiles rebuild from prefs when the tab returns.
    private LinearLayout railRow;
    // Auto-keyboard cue (#11): offer, never yank. Tracks how the Type face was reached.
    private TextView imeCueChip;
    private int faceBeforeIme=-1;
    private boolean imeAutoSurfaced,imeTypedAnything,prefillingTextEntry;
    private ImageView[] modeGlyphs;   // bundled icons (tinted), not text — ⌨ is risk-block (#21)
    private int padMode=PAD_TRACKPAD;   // per-session; cold launch always restores the trackpad
    private boolean shown=true;         // gates telemetry-driven re-render while the tab is hidden (P0-1)
    // button tier + rail (home + play/pause wear bundled icons — ⌂/⏯ are risk-block glyphs, #21)
    private Button backBtn,muteBtn;
    private ImageButton homeBtn,playPauseBtn;
    private VolumeRailView rail;
    // pairing card (the wordless diorama)
    private FrameLayout cardScrim;
    private LinearLayout pairingCard;
    private DioramaView diorama;
    private TextView cardLine;
    private Button cardRetry;
    private int cardState=PairingCardPolicy.HIDDEN;
    private Runnable pendingGatedAction;
    private final Runnable cardTimeoutTask=new Runnable(){public void run(){setCardState(PairingCardPolicy.onRingExpired(cardState));}};
    private final Runnable cardDismissTask=new Runnable(){public void run(){if(cardState==PairingCardPolicy.SUCCESS)hideCard();}};
    // state mirror
    private TelemetrySnapshot snap=new TelemetrySnapshot(false,false,null,null,Health.UNKNOWN,null,null,null,null,false,null);
    private boolean heroInFlight,heroFailed;
    private final Runnable heroTimeoutTask=new Runnable(){public void run(){if(heroInFlight){heroInFlight=false;heroFailed=true;render();}}};
    private boolean ambientPlayGuess=true;   // amber play/pause alternation: no transport read-back off the app plane
    // volume optimism (VolumeRailPolicy owns the math)
    private int optimisticLevel=-1;
    private long lastVolumeSendAt;
    private int unsentLevel=-1;
    // transport pending acks (ux §7.2 rule 2)
    private final Map<String,Pending> pending=new HashMap<String,Pending>();
    private static final class Pending {
        final View button;final Runnable reveal;boolean revealed;
        Pending(View button,Runnable reveal){this.button=button;this.reveal=reveal;}
    }
    // icon_render dedupe: one remote/icon_render log line per control per state change (#21)
    private final Map<String,String> iconRenderStates=new HashMap<String,String>();

    RemoteSection(MainActivity host){this.host=host;}
    @Override public String navId(){return "remote";}
    private int dp(int v){return Math.round(v*host.getResources().getDisplayMetrics().density);}
    private float density(){return host.getResources().getDisplayMetrics().density;}

    // ------------------------------------------------------------------ bundled icons (#21)

    private int iconRes(String name){return host.getResources().getIdentifier(name,"drawable",host.getPackageName());}

    /** A bundled open-licence icon, mutated and tinted — replaces risk-block Unicode glyphs (IconAssets). */
    private Drawable icon(String name,int color){
        Drawable d=host.getResources().getDrawable(iconRes(name)).mutate();
        d.setColorFilter(color,PorterDuff.Mode.SRC_IN);
        return d;
    }

    /** One traceable render decision per control per state — remote/icon_render (#21). */
    private void logIconRender(String control,String asset,String state){
        String prev=iconRenderStates.put(control,state);
        if(!state.equals(prev))LogStore.i("remote","icon_render",null,"control="+control+" asset="+asset+" state="+state);
    }

    // ------------------------------------------------------------------ view construction

    @Override public View onCreateView(){
        FrameLayout stack=new FrameLayout(host);stack.setBackgroundColor(BLACK);

        LinearLayout column=new LinearLayout(host);column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(18),dp(14),dp(6),dp(10));
        stack.addView(column,new FrameLayout.LayoutParams(-1,-1));

        // Header: status strip (look, don't touch) + POWER small in the top corner (Apple CC position).
        LinearLayout header=new LinearLayout(host);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(Gravity.CENTER_VERTICAL);
        statusLine=new TextView(host);statusLine.setTextSize(13);statusLine.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));statusLine.setSingleLine(true);
        header.addView(statusLine,new LinearLayout.LayoutParams(0,-2,1));
        // Picture-mode cycle — the graceful stand-in for brightness (no absolute brightness API
        // exists on this plane), grouped with power as the top-corner TV-level controls.
        picModeBtn=new PicModeButton();picModeBtn.setContentDescription("Cycle TV picture mode");
        LinearLayout.LayoutParams picP=new LinearLayout.LayoutParams(dp(44),dp(44));picP.setMargins(dp(6),0,0,0);
        header.addView(picModeBtn,picP);
        // Bundled ic_power (Feather, MIT) — the U+23FB text glyph is a tofu box on this device (#21).
        powerBtn=new ImageButton(host);powerBtn.setImageResource(iconRes(IconAssets.POWER));
        powerBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);powerBtn.setColorFilter(MUTED,PorterDuff.Mode.SRC_IN);
        powerBtn.setBackground(rounded(SURFACE1,999,HAIRLINE));powerBtn.setPadding(dp(12),dp(12),dp(12),dp(12));
        powerBtn.setContentDescription("TV power");
        logIconRender("power",IconAssets.POWER,"muted");
        powerBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onPowerTap(v);}});
        LinearLayout.LayoutParams powerP=new LinearLayout.LayoutParams(dp(46),dp(46));powerP.setMargins(dp(8),0,dp(12),0);
        header.addView(powerBtn,powerP);
        column.addView(header,new LinearLayout.LayoutParams(-1,-2));

        // Quiet degraded-state caption (state shown, never narrated at length).
        quietError=new TextView(host);quietError.setTextSize(11);quietError.setTextColor(FAINT);quietError.setSingleLine(true);quietError.setVisibility(View.GONE);
        column.addView(quietError,new LinearLayout.LayoutParams(-1,-2));

        // Chip row: the BeanHouse activity chip (once-a-night macro) + the Source chip.
        LinearLayout chips=new LinearLayout(host);chips.setOrientation(LinearLayout.HORIZONTAL);
        heroChip=new Button(host);heroChip.setAllCaps(false);heroChip.setTextSize(16);heroChip.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        heroChip.setMinHeight(dp(52));heroChip.setMinimumHeight(dp(52));heroChip.setContentDescription("Watch BeanHouse");
        heroChip.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onHeroTap(v);}});
        LinearLayout.LayoutParams heroP=new LinearLayout.LayoutParams(0,-2,1);heroP.setMargins(0,dp(8),dp(8),0);
        chips.addView(heroChip,heroP);
        sourceChip=new Button(host);sourceChip.setText("Source");sourceChip.setAllCaps(false);sourceChip.setTextSize(14);sourceChip.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        sourceChip.setTextColor(MUTED);sourceChip.setBackground(rounded(SURFACE2,999,HAIRLINE));sourceChip.setMinHeight(dp(52));sourceChip.setMinimumHeight(dp(52));sourceChip.setMinWidth(dp(96));
        sourceChip.setContentDescription("TV input source");
        sourceChip.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onSourceTap(v);}});
        LinearLayout.LayoutParams srcP=new LinearLayout.LayoutParams(-2,-2);srcP.setMargins(0,dp(8),dp(12),0);
        chips.addView(sourceChip,srcP);
        column.addView(chips,new LinearLayout.LayoutParams(-1,-2));

        // App quick-launch rail (§5.6 preset-chip spec): once-a-night launches float in the upper
        // zone, single row, never wraps. Ungated like off-face power — a tap on a sleeping TV is
        // WoL-then-launch, so the chips never sit dormant.
        column.addView(buildAppRail(),new LinearLayout.LayoutParams(-1,-2));

        // Body: [pad region + button tier] beside the full-height volume rail (holding-side edge).
        LinearLayout body=new LinearLayout(host);body.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout inner=new LinearLayout(host);inner.setOrientation(LinearLayout.VERTICAL);
        body.addView(inner,new LinearLayout.LayoutParams(0,-1,1));
        rail=new VolumeRailView(host,new VolumeRailView.Host(){
            public void sendAbsoluteLevel(int level,boolean force){sendVolumeLevel(level,force);}
            public void sendRelativeStep(boolean up){tvKey(up?"KEY_VOLUP":"KEY_VOLDOWN");}
            public void sendMute(boolean live,boolean muted){
                if(live){if(service!=null)service.sendAppCommand("set-mute","{\"muted\":"+muted+"}");}
                else tvKey("KEY_MUTE");
            }
            public void onDormantTap(){pulseHero();}
            public int optimisticLevel(){return optimisticLevel;}
        });
        LinearLayout.LayoutParams railP=new LinearLayout.LayoutParams(dp(40),-1);railP.setMargins(dp(2),dp(12),0,dp(4));
        body.addView(rail,railP);
        LinearLayout.LayoutParams bodyP=new LinearLayout.LayoutParams(-1,0,1);bodyP.setMargins(0,dp(4),0,0);
        column.addView(body,bodyP);

        // Pad region: one region, three faces, mode strip top-right (§5.3).
        padArea=new FrameLayout(host);
        trackpad=new TrackpadView();
        dpadCluster=buildDpadCluster();dpadCluster.setVisibility(View.GONE);
        // The Keys face scrolls (10 rows > one viewport); the mode strip stays pinned on padArea.
        keysGrid=buildKeysGrid();
        keysScroll=new ScrollView(host);keysScroll.setVerticalScrollBarEnabled(false);
        keysScroll.addView(keysGrid,new FrameLayout.LayoutParams(-1,-2));
        keysScroll.setVisibility(View.GONE);
        pointerPad=new PointerPadView();pointerPad.setVisibility(View.GONE);
        textFace=buildTextFace();textFace.setVisibility(View.GONE);
        padArea.addView(trackpad,new FrameLayout.LayoutParams(-1,-1));
        padArea.addView(dpadCluster,new FrameLayout.LayoutParams(-1,-1));
        padArea.addView(keysScroll,new FrameLayout.LayoutParams(-1,-1));
        padArea.addView(pointerPad,new FrameLayout.LayoutParams(-1,-1));
        padArea.addView(textFace,new FrameLayout.LayoutParams(-1,-1));
        modeStrip=buildModeStrip();
        FrameLayout.LayoutParams stripP=new FrameLayout.LayoutParams(-2,-2);stripP.gravity=Gravity.TOP|Gravity.END;stripP.setMargins(0,dp(8),dp(8),0);
        padArea.addView(modeStrip,stripP);
        // The auto-keyboard cue chip (#11): 40dp pill atop the pad region; one tap = Type face + IME, prefilled.
        imeCueChip=new TextView(host);imeCueChip.setTextSize(13);imeCueChip.setTextColor(TEXT);
        imeCueChip.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));imeCueChip.setGravity(Gravity.CENTER);
        imeCueChip.setBackground(rounded(SURFACE2,999,HAIRLINE_STRONG));imeCueChip.setPadding(dp(16),0,dp(16),0);
        imeCueChip.setMinHeight(dp(40));imeCueChip.setVisibility(View.GONE);
        imeCueChip.setContentDescription("Type into the TV's text field");
        imeCueChip.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            enterTypeFromImeCue();
        }});
        FrameLayout.LayoutParams cueP=new FrameLayout.LayoutParams(-2,dp(40));cueP.gravity=Gravity.TOP|Gravity.CENTER_HORIZONTAL;cueP.setMargins(0,dp(8),0,0);
        padArea.addView(imeCueChip,cueP);
        LinearLayout.LayoutParams padP=new LinearLayout.LayoutParams(-1,0,1);padP.setMargins(0,dp(8),0,0);
        inner.addView(padArea,padP);

        // One button tier: back · home · play/pause · mute (universal glyphs, no labels needed).
        LinearLayout tier=new LinearLayout(host);tier.setOrientation(LinearLayout.HORIZONTAL);
        backBtn=tierButton("‹","Back");
        backBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){padKey(v,"back");}});
        homeBtn=iconTierButton(IconAssets.HOME,"TV home",SURFACE1,16,HAIRLINE);
        homeBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){padKey(v,"home");}});
        playPauseBtn=iconTierButton(IconAssets.PLAY_PAUSE,"Play or pause",EMBER_DEEP,18,HAIRLINE_STRONG);
        playPauseBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onPlayPauseTap(v);}});
        muteBtn=tierButton("Mute","Mute");
        muteBtn.setTextSize(14);
        muteBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onMuteTap(v);}});
        tier.addView(backBtn,tierCell());tier.addView(homeBtn,tierCell());tier.addView(playPauseBtn,tierCell());tier.addView(muteBtn,tierCell());
        LinearLayout.LayoutParams tierP=new LinearLayout.LayoutParams(-1,-2);tierP.setMargins(0,dp(10),0,0);
        inner.addView(tier,tierP);

        // The pairing card overlay: light scrim, the remote stays live behind it (volume is app-plane).
        cardScrim=new FrameLayout(host);cardScrim.setBackgroundColor(Color.argb(102,13,8,7));cardScrim.setVisibility(View.GONE);
        cardScrim.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(cardState!=PairingCardPolicy.SUCCESS)setCardState(PairingCardPolicy.onDismiss(cardState));}});
        pairingCard=buildPairingCard();
        FrameLayout.LayoutParams cardP=new FrameLayout.LayoutParams(-1,-2);cardP.gravity=Gravity.BOTTOM;
        cardScrim.addView(pairingCard,cardP);
        stack.addView(cardScrim,new FrameLayout.LayoutParams(-1,-1));

        rootView=stack;
        // One-shot glyph audit (traceable render decisions, #21): what is drawn from assets vs kept as text.
        LogStore.i("remote","icon_render",null,"audit assets=["+IconAssets.POWER+","+IconAssets.HOME+","
            +IconAssets.PLAY_PAUSE+","+IconAssets.ENTER+","+IconAssets.KEYBOARD+","+IconAssets.POINTER+","
            +IconAssets.TRACKPAD+","+IconAssets.DPAD+","+IconAssets.KEYS+"] textSafe="+IconAssets.SAFE_TEXT_GLYPHS
            +" textRiskVerified="+IconAssets.VERIFIED_RISK_GLYPHS);
        render();
        return stack;
    }

    private Button tierButton(String glyph,String desc){
        Button b=new Button(host);b.setText(glyph);b.setAllCaps(false);b.setTextColor(TEXT);b.setTextSize(16);
        b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        b.setBackground(rounded(SURFACE1,16,HAIRLINE));b.setMinHeight(dp(46));b.setMinimumHeight(dp(46));b.setPadding(0,0,0,0);
        b.setContentDescription(desc);
        return b;
    }
    /** Tier button wearing a bundled icon instead of a risk-block text glyph (#21). */
    private ImageButton iconTierButton(String asset,String desc,int fill,int radius,int stroke){
        ImageButton b=new ImageButton(host);b.setImageResource(iconRes(asset));
        b.setScaleType(ImageView.ScaleType.FIT_CENTER);b.setColorFilter(TEXT,PorterDuff.Mode.SRC_IN);
        b.setBackground(rounded(fill,radius,stroke));b.setMinimumHeight(dp(46));b.setPadding(0,dp(11),0,dp(11));
        b.setContentDescription(desc);
        logIconRender(desc,asset,"text");
        return b;
    }
    private LinearLayout.LayoutParams tierCell(){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,dp(46),1);p.setMargins(dp(4),0,dp(4),0);return p;}

    private LinearLayout buildDpadCluster(){
        LinearLayout cluster=new LinearLayout(host);cluster.setOrientation(LinearLayout.VERTICAL);cluster.setGravity(Gravity.CENTER);
        cluster.setBackground(rounded(SURFACE2,20,HAIRLINE));
        LinearLayout up=new LinearLayout(host);up.setGravity(Gravity.CENTER);up.addView(dpadKey("▲","up",76));
        LinearLayout mid=new LinearLayout(host);mid.setGravity(Gravity.CENTER);
        mid.addView(dpadKey("◀","left",76));mid.addView(dpadKey("","enter",92));mid.addView(dpadKey("▶","right",76));
        LinearLayout down=new LinearLayout(host);down.setGravity(Gravity.CENTER);down.addView(dpadKey("▼","down",76));
        cluster.addView(up);cluster.addView(mid);cluster.addView(down);
        return cluster;
    }
    private Button dpadKey(String glyph,final String key,int size){
        boolean ok="enter".equals(key);
        Button b=new Button(host);b.setText(ok?"●":glyph);b.setAllCaps(false);
        b.setTextColor(ok?EMBER:MUTED);b.setTextSize(ok?13:19);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        b.setBackground(rounded(ok?SURFACE3:SURFACE1,ok?999:16,ok?HAIRLINE_STRONG:HAIRLINE));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(dp(size),dp(size));p.setMargins(dp(5),dp(5),dp(5),dp(5));b.setLayoutParams(p);
        b.setContentDescription(ok?"Select":key);b.setPadding(0,0,0,0);
        b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){padKey(v,key);}});
        return b;
    }

    /** The Keys face: the universal remote's long tail, all TV-plane, dormant until paired (§5.3). */
    private LinearLayout buildKeysGrid(){
        LinearLayout grid=new LinearLayout(host);grid.setOrientation(LinearLayout.VERTICAL);
        // 52dp top clears the floating mode-strip pill so the first number row (1/2/3) isn't hidden
        // behind it; 16dp bottom lets the last HDMI row clear the rounded container at scroll end.
        grid.setBackground(rounded(SURFACE2,20,HAIRLINE));grid.setPadding(dp(8),dp(52),dp(8),dp(16));
        addKeyRow(grid,new String[]{"1","2","3"},new String[]{"KEY_1","KEY_2","KEY_3"},null);
        addKeyRow(grid,new String[]{"4","5","6"},new String[]{"KEY_4","KEY_5","KEY_6"},null);
        addKeyRow(grid,new String[]{"7","8","9"},new String[]{"KEY_7","KEY_8","KEY_9"},null);
        addKeyRow(grid,new String[]{"PRE-CH","0","ENTER"},new String[]{"KEY_PRECH","KEY_0","KEY_ENTER"},null);
        addKeyRow(grid,new String[]{"CH∧","CH∨","◂◂","▸▸","■"},
                       new String[]{"KEY_CHUP","KEY_CHDOWN","KEY_REWIND","KEY_FF","KEY_STOP"},null);
        addKeyRow(grid,new String[]{"A","B","C","D"},new String[]{"KEY_RED","KEY_GREEN","KEY_YELLOW","KEY_BLUE"},
                       new int[]{Color.rgb(200,96,84),Color.rgb(140,168,116),Color.rgb(222,186,110),Color.rgb(110,146,182)});
        addKeyRow(grid,new String[]{"TOOLS","INFO","GUIDE","EXIT"},new String[]{"KEY_TOOLS","KEY_INFO","KEY_GUIDE","KEY_EXIT"},null);
        // The long tail sinks below the fold (the first 7 rows are muscle memory; the face scrolls).
        addKeyRow(grid,new String[]{"MENU","AMBIENT","CH LIST","HUB"},
                       new String[]{"KEY_MENU","KEY_AMBIENT","KEY_CH_LIST","KEY_CONTENTS"},null);
        addKeyRow(grid,new String[]{"CC","PIC SIZE","SLEEP"},
                       new String[]{"KEY_CAPTION","KEY_PICTURE_SIZE","KEY_SLEEP"},null);
        addKeyRow(grid,new String[]{"HDMI","HDMI 1","HDMI 2","HDMI 3"},
                       new String[]{"KEY_HDMI","KEY_HDMI1","KEY_HDMI2","KEY_HDMI3"},null);
        return grid;
    }
    private void addKeyRow(LinearLayout grid,String[] labels,String[] codes,int[] tints){
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);
        for(int i=0;i<labels.length;i++){
            final String code=codes[i];
            Button b=new Button(host);b.setText(labels[i]);b.setAllCaps(false);b.setTextSize(labels[i].length()>2?12:16);
            b.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));b.setPadding(0,0,0,0);
            if(tints!=null){
                int tint=tints[i];
                b.setTextColor(tint);
                b.setBackground(rounded(Color.argb(40,Color.red(tint),Color.green(tint),Color.blue(tint)),14,HAIRLINE));
            }else{
                b.setTextColor(TEXT);
                b.setBackground(rounded(SURFACE1,14,HAIRLINE));
            }
            b.setMinHeight(dp(46));b.setMinimumHeight(dp(46));b.setMinWidth(0);b.setMinimumWidth(0);
            b.setContentDescription("TV key "+labels[i]);
            b.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                gate(new Runnable(){public void run(){tvKey(code);}});
            }});
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(3),dp(3),dp(3),dp(3));
            row.addView(b,p);
        }
        grid.addView(row,new LinearLayout.LayoutParams(-1,-2));
    }

    /**
     * The app-launch rail: rounded-square icon tiles (app-drawer feel), one scrolling row. Each
     * tile is a dark surface with a faint brand-accent hairline and the brand's mark in its
     * signature colour — the official logo drawable for netflix/youtube/crunchyroll, a drawn mark
     * for prime/browser. A small caption under each keeps the fallback marks legible.
     */
    private HorizontalScrollView buildAppRail(){
        HorizontalScrollView rail=new HorizontalScrollView(host);rail.setHorizontalScrollBarEnabled(false);
        railRow=new LinearLayout(host);railRow.setOrientation(LinearLayout.HORIZONTAL);railRow.setPadding(dp(2),0,dp(2),0);
        rebuildRailRow();
        rail.addView(railRow,new FrameLayout.LayoutParams(-2,-2));
        return rail;
    }

    /** The user's ordered rail picks resolved to launchable entries (catalog + manual, #12). */
    static java.util.List<TvAppCatalog.Entry> resolveRailEntries(android.content.SharedPreferences prefs){
        java.util.List<String> selected=QuickLaunchRailPolicy.parseCsv(prefs.getString("rail_apps",null));
        java.util.List<String[]> manual=QuickLaunchRailPolicy.parseManual(prefs.getString("manual_apps",null));
        if(selected.isEmpty()&&!prefs.contains("rail_apps"))selected=java.util.Arrays.asList(QuickLaunchRailPolicy.defaultSelection());
        java.util.List<TvAppCatalog.Entry> entries=new java.util.ArrayList<TvAppCatalog.Entry>();
        for(String id:selected){
            TvAppCatalog.Entry match=null;
            for(TvAppCatalog.Entry e:TvAppCatalog.entries())if(e.appId.equals(id)){match=e;break;}
            if(match==null)for(String[] m:manual)if(m[0].equals(id)){match=new TvAppCatalog.Entry(id,m[1],m[1],0xFF22170F,0xFFF4E9D4,"manual");break;}
            if(match!=null)entries.add(match);
        }
        return entries;
    }

    /** Rebuild the rail tiles from prefs (#12) — called on create and whenever the tab returns. */
    private void rebuildRailRow(){
        if(railRow==null)return;
        railRow.removeAllViews();
        int tile=dp(46),logo=dp(26);
        for(final TvAppCatalog.Entry app:resolveRailEntries(host.getSharedPreferences("beanhouse_rail",Context.MODE_PRIVATE))){
            LinearLayout cell=new LinearLayout(host);cell.setOrientation(LinearLayout.VERTICAL);cell.setGravity(Gravity.CENTER_HORIZONTAL);

            FrameLayout tileView=new FrameLayout(host);
            // Each tile wears the brand's own icon palette (bg) with a faint hairline for edge
            // definition on the dark UI (matters most for the near-black Netflix tile).
            tileView.setBackground(rounded(app.bg,12,HAIRLINE_STRONG));
            tileView.setContentDescription("Open "+app.label+" on the TV");
            int logoRes=host.getResources().getIdentifier(app.logo,"drawable",host.getPackageName());
            if(logoRes!=0){
                ImageView mark=new ImageView(host);mark.setImageResource(logoRes);mark.setScaleType(ImageView.ScaleType.FIT_CENTER);
                mark.setColorFilter(app.fg,android.graphics.PorterDuff.Mode.SRC_IN);   // tint the white silhouette to the brand fg
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(logo,logo);lp.gravity=Gravity.CENTER;
                tileView.addView(mark,lp);
            }else if("manual".equals(app.logo)){
                // Manually-added app (#12): first-letter monogram on a dark tile.
                TextView mono=new TextView(host);mono.setText(app.label.substring(0,1).toUpperCase(java.util.Locale.US));
                mono.setTextSize(16);mono.setTextColor(app.fg);mono.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));mono.setGravity(Gravity.CENTER);
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(logo,logo);lp.gravity=Gravity.CENTER;
                tileView.addView(mono,lp);
            }else{
                BrandMarkView mark=new BrandMarkView(app);   // prime / browser — drawn in the brand fg
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(logo,logo);lp.gravity=Gravity.CENTER;
                tileView.addView(mark,lp);
            }
            tileView.setOnClickListener(new View.OnClickListener(){public void onClick(View v){launchApp(app,v);}});
            // Long-press any tile opens the Settings editor (#12).
            tileView.setOnLongClickListener(new View.OnLongClickListener(){public boolean onLongClick(View v){
                v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                host.showTab("settings");
                return true;
            }});
            cell.addView(tileView,new LinearLayout.LayoutParams(tile,tile));

            TextView caption=new TextView(host);caption.setText(app.chip);caption.setTextSize(9);caption.setTextColor(MUTED);
            caption.setSingleLine(true);caption.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams cpn=new LinearLayout.LayoutParams(tile+dp(6),-2);cpn.setMargins(0,dp(4),0,0);cell.addView(caption,cpn);

            LinearLayout.LayoutParams cellP=new LinearLayout.LayoutParams(-2,-2);cellP.setMargins(0,dp(8),dp(10),0);
            railRow.addView(cell,cellP);
        }
    }

    private void launchApp(TvAppCatalog.Entry app,View tile){
        tile.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        tile.animate().scaleX(1.06f).scaleY(1.06f).setDuration(140).withEndAction(new Runnable(){public void run(){
            tile.animate().scaleX(1f).scaleY(1f).setDuration(200);
        }});
        LogStore.i("remote","app_launch_tap",null,"app="+app.label+" id="+app.appId);
        if(service!=null&&service.tv()!=null)service.tv().openCatalogApp(app.appId,app.label);
    }

    /** Drawn brand mark for catalog apps without an official logo drawable (Prime = play, Browser = globe). */
    private final class BrandMarkView extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final TvAppCatalog.Entry app;
        BrandMarkView(TvAppCatalog.Entry app){super(host);this.app=app;paint.setColor(app.fg);setContentDescription(app.label);}
        @Override protected void onDraw(Canvas canvas){
            float w=getWidth(),h=getHeight(),cx=w/2f,cy=h/2f,r=Math.min(w,h)*0.42f;
            if("prime".equals(app.logo)){
                paint.setStyle(Paint.Style.FILL);
                android.graphics.Path tri=new android.graphics.Path();
                tri.moveTo(cx-r*0.7f,cy-r);tri.lineTo(cx-r*0.7f,cy+r);tri.lineTo(cx+r,cy);tri.close();
                canvas.drawPath(tri,paint);
            }else{   // browser: a simple globe (circle + one meridian ellipse + equator)
                paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(Math.max(2f,r*0.14f));
                canvas.drawCircle(cx,cy,r,paint);
                canvas.drawLine(cx-r,cy,cx+r,cy,paint);
                RectF meridian=new RectF(cx-r*0.5f,cy-r,cx+r*0.5f,cy+r);
                canvas.drawOval(meridian,paint);
            }
        }
    }

    /** Top-corner picture-mode button: a drawn sun, gold when the TV is reachable. Tap cycles KEY_PMODE. */
    private final class PicModeButton extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        PicModeButton(){
            super(host);
            setBackground(rounded(SURFACE1,999,HAIRLINE));
            setOnClickListener(new View.OnClickListener(){public void onClick(View v){onPicModeTap(v);}});
        }
        @Override protected void onDraw(Canvas canvas){
            float cx=getWidth()/2f,cy=getHeight()/2f,r=Math.min(getWidth(),getHeight())*0.15f;
            paint.setColor(snap.tvPlane.reachable?GOLD:MUTED);
            paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(dp(1)+1f);
            canvas.drawCircle(cx,cy,r,paint);
            for(int i=0;i<8;i++){
                double a=Math.PI*i/4;
                canvas.drawLine(cx+(float)Math.cos(a)*r*1.7f,cy+(float)Math.sin(a)*r*1.7f,
                                cx+(float)Math.cos(a)*r*2.5f,cy+(float)Math.sin(a)*r*2.5f,paint);
            }
        }
    }

    /**
     * The Type face: phone keyboard in, TV text field out (SendInputString). Samsung-plane only.
     * One row — the EditText and a square ⏎ send key; the field's own hint is the only copy
     * (state shown, never narrated). Ember stays with play/pause: the send key wears SURFACE3.
     */
    private LinearLayout buildTextFace(){
        LinearLayout face=new LinearLayout(host);face.setOrientation(LinearLayout.VERTICAL);face.setGravity(Gravity.CENTER_HORIZONTAL);
        face.setBackground(rounded(SURFACE2,20,HAIRLINE));face.setPadding(dp(16),dp(48),dp(16),dp(16));
        LinearLayout entryRow=new LinearLayout(host);entryRow.setOrientation(LinearLayout.HORIZONTAL);entryRow.setGravity(Gravity.CENTER_VERTICAL);
        textEntry=new EditText(host);textEntry.setTextColor(TEXT);textEntry.setTextSize(16);textEntry.setSingleLine(true);
        // One SendInputString frame per send (it replaces, not appends), so cap the field at the
        // wire limit rather than chunk longer input into a last-chunk-wins corruption (H2).
        textEntry.setFilters(new InputFilter[]{new InputFilter.LengthFilter(TvRemoteProtocol.TEXT_MAX_CHARS)});
        textEntry.setHint("Type on the TV…");textEntry.setHintTextColor(FAINT);
        textEntry.setBackground(rounded(SURFACE1,14,HAIRLINE_STRONG));textEntry.setPadding(dp(14),dp(12),dp(14),dp(12));
        textEntry.setImeOptions(EditorInfo.IME_ACTION_SEND);
        // Auto-surface revert bookkeeping (#11): a user edit pins the auto-surfaced Type face.
        textEntry.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}
            public void afterTextChanged(android.text.Editable s){if(!prefillingTextEntry)imeTypedAnything=true;}
        });
        textEntry.setOnEditorActionListener(new TextView.OnEditorActionListener(){
            public boolean onEditorAction(TextView v,int actionId,KeyEvent event){
                if(actionId==EditorInfo.IME_ACTION_SEND){sendTypedText();return true;}
                return false;
            }
        });
        entryRow.addView(textEntry,new LinearLayout.LayoutParams(0,-2,1));
        // Clipboard paste chip (#28): visible only while the clipboard DESCRIPTION says text
        // (description checks never fire the Android 12 clipboard toast; the tap does, correctly).
        pasteBtn=new ImageButton(host);pasteBtn.setImageResource(iconRes(IconAssets.CLIPBOARD));
        pasteBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);pasteBtn.setColorFilter(TEXT,PorterDuff.Mode.SRC_IN);
        pasteBtn.setBackground(rounded(SURFACE1,14,HAIRLINE_STRONG));pasteBtn.setPadding(dp(10),dp(10),dp(10),dp(10));
        pasteBtn.setContentDescription("Paste the clipboard into the TV");
        pasteBtn.setVisibility(View.GONE);
        pasteBtn.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            onPasteTap();
        }});
        LinearLayout.LayoutParams pasteP=new LinearLayout.LayoutParams(dp(44),dp(44));pasteP.setMargins(dp(8),0,0,0);
        entryRow.addView(pasteBtn,pasteP);
        // Voice mic (#10): 44dp between the field and the send key; capability-gated (VoiceSupport).
        micBtn=new MicButton();
        LinearLayout.LayoutParams micP=new LinearLayout.LayoutParams(dp(44),dp(44));micP.setMargins(dp(8),0,0,0);
        entryRow.addView(micBtn,micP);
        // Bundled ic_enter (Feather corner-down-left) — ⏎ is a risk-block glyph (#21).
        ImageButton sendKey=new ImageButton(host);sendKey.setImageResource(iconRes(IconAssets.ENTER));
        sendKey.setScaleType(ImageView.ScaleType.FIT_CENTER);sendKey.setColorFilter(TEXT,PorterDuff.Mode.SRC_IN);
        sendKey.setBackground(rounded(SURFACE3,14,HAIRLINE_STRONG));sendKey.setPadding(dp(14),dp(14),dp(14),dp(14));
        sendKey.setContentDescription("Send typed text to the TV");
        logIconRender("send",IconAssets.ENTER,"text");
        sendKey.setOnClickListener(new View.OnClickListener(){public void onClick(View v){sendTypedText();}});
        LinearLayout.LayoutParams sendP=new LinearLayout.LayoutParams(dp(52),dp(52));sendP.setMargins(dp(8),0,0,0);
        entryRow.addView(sendKey,sendP);
        face.addView(entryRow,new LinearLayout.LayoutParams(-1,-2));
        return face;
    }

    // ------------------------------------------------------------------ clipboard + share prefill (#28)

    /** Chip visibility via the clip DESCRIPTION only (no content read, no system toast). */
    private void refreshPasteChip(){
        if(pasteBtn==null)return;
        boolean hasText=false;
        try{
            android.content.ClipboardManager cm=(android.content.ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
            android.content.ClipDescription d=cm==null?null:cm.getPrimaryClipDescription();
            hasText=d!=null&&(d.hasMimeType(android.content.ClipDescription.MIMETYPE_TEXT_PLAIN)||d.hasMimeType("text/html"));
        }catch(Exception ignored){}
        pasteBtn.setVisibility(ClipboardSendPolicy.chipVisible(hasText,padMode==PAD_TEXT)?View.VISIBLE:View.GONE);
    }

    /** Explicit tap: read → trim/cap → into the field → ride the existing gated text path. */
    private void onPasteTap(){
        String raw=null;
        try{
            android.content.ClipboardManager cm=(android.content.ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
            android.content.ClipData clip=cm==null?null:cm.getPrimaryClip();   // the system paste toast fires here — correct
            if(clip!=null&&clip.getItemCount()>0){CharSequence text=clip.getItemAt(0).coerceToText(host);raw=text==null?null:text.toString();}
        }catch(Exception ignored){}
        String prepared=ClipboardSendPolicy.prepare(raw);
        if(prepared==null){rejectHaptic(pasteBtn);refreshPasteChip();return;}
        boolean truncated=ClipboardSendPolicy.truncated(raw);
        prefillingTextEntry=true;
        textEntry.setText(prepared);textEntry.setSelection(prepared.length());
        prefillingTextEntry=false;
        LogStore.i("remote","clipboard_send",null,"len="+prepared.length()+" truncated="+truncated);   // length only, never the clip
        if(truncated&&quietError!=null){quietError.setText("Link was shortened to fit the TV");quietError.setVisibility(View.VISIBLE);}
        sendTypedText();
    }

    /** Shared plain text (#28): Type face opens prefilled; the user sends — never fired blind. */
    void prefillTypeFace(String text){
        if(textEntry==null||text==null)return;
        setPadMode(PAD_TEXT);
        String prepared=ClipboardSendPolicy.prepare(text);
        if(prepared==null)return;
        prefillingTextEntry=true;
        textEntry.setText(prepared);textEntry.setSelection(prepared.length());
        prefillingTextEntry=false;
        showTextIme();
        LogStore.i("remote","share_text_prefilled",null,"len="+prepared.length());
    }

    // ------------------------------------------------------------------ auto-keyboard cue (#11)

    /** Cue/glyph tap: Type face + phone IME + prefill with the TV field's current value. */
    private void enterTypeFromImeCue(){
        faceBeforeIme=padMode;imeAutoSurfaced=true;imeTypedAnything=false;
        setPadMode(PAD_TEXT);
        String value=snap.tvPlane.imeValue;
        if(value!=null&&textEntry!=null){
            prefillingTextEntry=true;
            textEntry.setText(value);
            textEntry.setSelection(textEntry.getText().length());
            prefillingTextEntry=false;
        }
        showTextIme();
        LogStore.i("remote","ime_cue_entered",null,"fromFace="+faceBeforeIme+" prefilled="+(value!=null));   // never the value
    }

    /** Render-time cue state: chip visibility + the keyboard glyph's ember heat (#11). */
    private void applyImeCue(){
        if(imeCueChip==null||modeGlyphs==null)return;
        TvPlaneState tp=snap.tvPlane;
        boolean hot=ImeCuePolicy.glyphHot(tp.imeFocused,tp.capabilities.imeSynced,tp.paired());
        if(padMode!=PAD_TEXT)modeGlyphs[PAD_TEXT].setColorFilter(hot?EMBER:FAINT,PorterDuff.Mode.SRC_IN);
        boolean show=ImeCuePolicy.showCue(tp.imeFocused,tp.capabilities.imeSynced,tp.paired(),shown,padMode==PAD_TEXT);
        if(show&&imeCueChip.getVisibility()!=View.VISIBLE)LogStore.i("remote","ime_cue_shown",null,"hasLabel="+(tp.imeLabel!=null));
        imeCueChip.setText(ImeCuePolicy.cueLabel(tp.imeLabel));
        imeCueChip.setVisibility(show?View.VISIBLE:View.GONE);
    }

    /** TV field blur: hide the IME, revert an untouched auto-surfaced face — offer, never yank (#11). */
    private void onTvImeBlur(){
        LogStore.i("remote","ime_blur",null,"autoSurfaced="+imeAutoSurfaced+" typed="+imeTypedAnything+" face="+padMode);
        if(padMode==PAD_TEXT){
            hideTextIme();
            if(ImeCuePolicy.revertOnBlur(imeAutoSurfaced,imeTypedAnything)&&faceBeforeIme>=0&&faceBeforeIme!=PAD_TEXT)setPadMode(faceBeforeIme);
        }
        imeAutoSurfaced=false;imeTypedAnything=false;faceBeforeIme=-1;
    }

    // ------------------------------------------------------------------ voice (#10)

    /** The 44dp mic: idle cream / listening ember capsule with one breathing ring / sending. Never gold. */
    private final class MicButton extends ImageButton {
        private final Paint ring=new Paint(Paint.ANTI_ALIAS_FLAG);
        private long ringStart;
        MicButton(){
            super(host);
            setImageResource(iconRes(IconAssets.MIC));
            setScaleType(ImageView.ScaleType.FIT_CENTER);
            setPadding(dp(10),dp(10),dp(10),dp(10));
            ring.setStyle(Paint.Style.STROKE);ring.setStrokeWidth(dp(2));
            setContentDescription("Speak a search to the TV");
            setOnClickListener(new View.OnClickListener(){public void onClick(View v){
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                onMicTap();
            }});
            applyState(MicPolicy.IDLE);
        }
        void applyState(int state){
            micState=state;
            if(state==MicPolicy.LISTENING){setBackground(rounded(EMBER_DEEP,999,0));setColorFilter(TEXT,PorterDuff.Mode.SRC_IN);ringStart=SystemClock.elapsedRealtime();}
            else if(state==MicPolicy.SENDING){setBackground(rounded(EMBER,999,0));setColorFilter(ON_EMBER,PorterDuff.Mode.SRC_IN);}
            else{setBackground(rounded(SURFACE1,999,HAIRLINE_STRONG));setColorFilter(TEXT,PorterDuff.Mode.SRC_IN);}
            logIconRender("mic",IconAssets.MIC,MicPolicy.name(state));
            invalidate();
        }
        @Override protected void onDraw(Canvas canvas){
            super.onDraw(canvas);
            if(micState!=MicPolicy.LISTENING)return;
            // One breathing ring: expands + fades on a 1.6 s cycle.
            float t=((SystemClock.elapsedRealtime()-ringStart)%1600)/1600f;
            float base=Math.min(getWidth(),getHeight())*0.34f;
            ring.setColor(Color.argb((int)(170*(1f-t)),Color.red(EMBER),Color.green(EMBER),Color.blue(EMBER)));
            canvas.drawCircle(getWidth()/2f,getHeight()/2f,base*(0.85f+0.45f*t),ring);
            postInvalidateDelayed(40);
        }
    }

    /** Mic tap: toggle listening; permission first, then the just-in-time pairing gate (Samsung text plane). */
    private void onMicTap(){
        if(micState==MicPolicy.LISTENING){stopListening("tap");if(micBtn!=null)micBtn.applyState(MicPolicy.onTap(MicPolicy.LISTENING));return;}
        if(host.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
            LogStore.i("remote","voice_permission_requested",null,"RECORD_AUDIO not yet granted");
            host.requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},MIC_PERMISSION_REQUEST);
            return;
        }
        gate(new Runnable(){public void run(){startListening();}});
    }

    /** Permission result routed from MainActivity: granted → arm listening in the same beat. */
    void onMicPermissionResult(boolean granted){
        LogStore.i("remote","voice_permission_result",null,"granted="+granted);
        if(granted)gate(new Runnable(){public void run(){startListening();}});
    }

    private void startListening(){
        if(!android.speech.SpeechRecognizer.isRecognitionAvailable(host)){
            LogStore.w("remote","voice_unavailable",null,"No on-device recognition service");
            if(quietError!=null){quietError.setText("Voice input isn't available on this phone");quietError.setVisibility(View.VISIBLE);}
            return;
        }
        if(speech==null){
            speech=android.speech.SpeechRecognizer.createSpeechRecognizer(host);
            speech.setRecognitionListener(new android.speech.RecognitionListener(){
                public void onReadyForSpeech(android.os.Bundle params){}
                public void onBeginningOfSpeech(){}
                public void onRmsChanged(float rmsdB){}
                public void onBufferReceived(byte[] buffer){}
                public void onEndOfSpeech(){}
                public void onPartialResults(android.os.Bundle partial){applyRecognition(partial,false);}
                public void onResults(android.os.Bundle results){applyRecognition(results,true);}
                public void onError(int error){
                    LogStore.w("remote","voice_error",null,"code="+error);   // codes only, never audio/text
                    if(micBtn!=null)micBtn.applyState(MicPolicy.onError());
                }
                public void onEvent(int eventType,android.os.Bundle params){}
            });
        }
        android.content.Intent intent=new android.content.Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_PARTIAL_RESULTS,true);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE,true);   // on-device STT: audio never leaves the phone
        speech.startListening(intent);
        if(micBtn!=null)micBtn.applyState(MicPolicy.LISTENING);
        LogStore.i("remote","voice_listen_start",null,"offlinePreferred=true");
    }

    /** Recognized words stream into the field; the FINAL result rides the existing text path (#10). */
    private void applyRecognition(android.os.Bundle bundle,boolean fin){
        java.util.ArrayList<String> texts=bundle==null?null:bundle.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION);
        String best=texts==null||texts.isEmpty()?null:texts.get(0);
        if(best!=null&&best.length()>0&&textEntry!=null){
            textEntry.setText(best);
            textEntry.setSelection(textEntry.getText().length());
        }
        if(!fin)return;
        boolean hasText=best!=null&&best.trim().length()>0;
        LogStore.i("remote","voice_final",null,"len="+(hasText?best.trim().length():0));   // length only, never the words
        if(micBtn!=null)micBtn.applyState(MicPolicy.onFinalResult(hasText));
        if(hasText){
            sendTypedText();
            if(micBtn!=null)micBtn.postDelayed(new Runnable(){public void run(){if(micState==MicPolicy.SENDING)micBtn.applyState(MicPolicy.onSendComplete());}},450);
        }
    }

    private void stopListening(String reason){
        if(speech!=null){
            try{speech.cancel();}catch(Exception ignored){}
            LogStore.i("remote","voice_listen_stop",null,"reason="+reason);
        }
        if(micBtn!=null&&micState==MicPolicy.LISTENING)micBtn.applyState(MicPolicy.IDLE);
    }

    private void sendTypedText(){
        final String value=textEntry==null?null:textEntry.getText().toString();
        if(value==null||value.length()==0)return;
        textEntry.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        gate(new Runnable(){public void run(){
            // Keep the text and select it instead of clearing: text() is fire-and-forget and can
            // still fail on a dropped channel, and losing user-composed text silently is worse than
            // keeping it — the next keystroke replaces the selection, a resend is one tap (M5).
            if(service!=null&&service.tv()!=null){service.tv().text(value);textEntry.selectAll();}
        }});
    }

    /** The mode strip: five faces of one region, never new places. Bundled icons, no labels (#21). */
    private LinearLayout buildModeStrip(){
        LinearLayout strip=new LinearLayout(host);strip.setOrientation(LinearLayout.HORIZONTAL);
        strip.setBackground(rounded(SURFACE3,999,HAIRLINE));strip.setPadding(dp(4),dp(2),dp(4),dp(2));
        // Bundled open-licence icons replace the old ⊡⊞⑫↖⌨ text glyphs: ⌨ lives in the tofu-risk
        // block and mixing icons with text would break the strip's uniform monochrome language.
        String[] assets={IconAssets.TRACKPAD,IconAssets.DPAD,IconAssets.KEYS,IconAssets.POINTER,IconAssets.KEYBOARD};
        String[] descs={"Trackpad mode","D-pad mode","TV keys mode","Pointer mode","Type on the TV"};
        modeGlyphs=new ImageView[assets.length];
        for(int i=0;i<assets.length;i++){
            final int mode=i;
            ImageView g=new ImageView(host);g.setImageResource(iconRes(assets[i]));
            g.setScaleType(ImageView.ScaleType.FIT_CENTER);g.setPadding(dp(8),dp(8),dp(8),dp(8));
            g.setColorFilter(FAINT,PorterDuff.Mode.SRC_IN);
            g.setContentDescription(descs[i]);
            g.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                // A hot keyboard glyph (TV field focused, #11) opens Type prefilled like the cue.
                TvPlaneState tp=snap.tvPlane;
                if(mode==PAD_TEXT&&padMode!=PAD_TEXT&&ImeCuePolicy.glyphHot(tp.imeFocused,tp.capabilities.imeSynced,tp.paired())){enterTypeFromImeCue();return;}
                setPadMode(mode);
            }});
            // Long-press the keyboard glyph → Type face with the mic armed (#10).
            if(mode==PAD_TEXT)g.setOnLongClickListener(new View.OnLongClickListener(){public boolean onLongClick(View v){
                v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                setPadMode(PAD_TEXT);
                onMicTap();
                return true;
            }});
            modeGlyphs[i]=g;strip.addView(g,new LinearLayout.LayoutParams(dp(34),dp(34)));
        }
        return strip;
    }
    private void setPadMode(int mode){
        boolean changed=padMode!=mode;
        padMode=mode;
        trackpad.setVisibility(mode==PAD_TRACKPAD?View.VISIBLE:View.GONE);
        dpadCluster.setVisibility(mode==PAD_DPAD?View.VISIBLE:View.GONE);
        keysScroll.setVisibility(mode==PAD_KEYS?View.VISIBLE:View.GONE);
        pointerPad.setVisibility(mode==PAD_POINTER?View.VISIBLE:View.GONE);
        textFace.setVisibility(mode==PAD_TEXT?View.VISIBLE:View.GONE);
        for(int i=0;i<modeGlyphs.length;i++){
            boolean active=i==mode;
            modeGlyphs[i].setColorFilter(active?EMBER:FAINT,PorterDuff.Mode.SRC_IN);
            modeGlyphs[i].setBackground(active?rounded(EMBER_GLOW,999,0):null);
        }
        logIconRender("modeStrip","strip","active="+mode);
        // The Type face's whole job is typing: keyboard up on entry, away on exit. Only on a
        // REAL mode change — render() re-calls with the same mode and must not re-pop the IME.
        if(changed){if(mode==PAD_TEXT)showTextIme();else{hideTextIme();stopListening("mode_change");}}
        refreshPasteChip();
        applyRouteChrome();
    }

    /** Raise the soft keyboard on the Type field (face entered, or tab returned while on Type). */
    private void showTextIme(){
        if(textEntry==null)return;
        textEntry.requestFocus();
        InputMethodManager imm=(InputMethodManager)host.getSystemService(Context.INPUT_METHOD_SERVICE);
        if(imm!=null)imm.showSoftInput(textEntry,0);
    }

    /** Drop the soft keyboard + focus (left the Type face, tab hidden, or backgrounded) — no dead face on return (M4). */
    private void hideTextIme(){
        if(textEntry==null)return;
        InputMethodManager imm=(InputMethodManager)host.getSystemService(Context.INPUT_METHOD_SERVICE);
        if(imm!=null)imm.hideSoftInputFromWindow(textEntry.getWindowToken(),0);
        textEntry.clearFocus();
    }

    private LinearLayout buildPairingCard(){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackground(rounded(SURFACE3,24,HAIRLINE_STRONG));card.setPadding(dp(20),dp(10),dp(20),dp(18));
        card.setClickable(true);   // eat taps so the scrim's dismiss doesn't fire through the card
        View handle=new View(host);handle.setBackground(rounded(FAINT,999,0));
        LinearLayout.LayoutParams handleP=new LinearLayout.LayoutParams(dp(36),dp(4));handleP.setMargins(0,0,0,dp(10));
        card.addView(handle,handleP);
        diorama=new DioramaView();
        card.addView(diorama,new LinearLayout.LayoutParams(dp(240),dp(150)));
        cardLine=new TextView(host);cardLine.setTextSize(17);cardLine.setTextColor(TEXT);cardLine.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));cardLine.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lineP=new LinearLayout.LayoutParams(-2,-2);lineP.setMargins(0,dp(10),0,0);
        card.addView(cardLine,lineP);
        cardRetry=new Button(host);cardRetry.setText("↻");cardRetry.setAllCaps(false);cardRetry.setTextSize(20);cardRetry.setTextColor(TEXT);
        cardRetry.setBackground(rounded(SURFACE2,999,HAIRLINE_STRONG));cardRetry.setMinWidth(dp(56));cardRetry.setMinHeight(dp(48));cardRetry.setVisibility(View.GONE);
        cardRetry.setContentDescription("Try pairing again");
        cardRetry.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            if(service!=null&&service.tv()!=null)service.tv().pairNow();
            setCardState(PairingCardPolicy.onRetry(cardState));
        }});
        LinearLayout.LayoutParams retryP=new LinearLayout.LayoutParams(-2,-2);retryP.setMargins(0,dp(8),0,0);
        card.addView(cardRetry,retryP);
        return card;
    }

    // ------------------------------------------------------------------ actions + routing

    private int currentRoute(){
        TvPlaneState tp=snap.tvPlane;
        return PadRoutePolicy.route(snap.appRemoteEnabled,PadRoutePolicy.widgetBackgrounded(tp.reachable,tp.appVisible),tp.reachable,tp.paired());
    }

    private void tvKey(String code){
        if(code!=null&&service!=null&&service.tv()!=null)service.tv().key(code);
    }

    /** One gesture, both worlds: green rides the app WS, amber rides Samsung keys (JIT-gated). */
    private void padKey(View v,final String appKey){
        int route=currentRoute();
        if(route==PadRoutePolicy.APP_PLANE){
            v.performHapticFeedback("back".equals(appKey)?HapticFeedbackConstants.LONG_PRESS:HapticFeedbackConstants.CLOCK_TICK);
            trackAppCommand(v,"dpad","{\"key\":\""+appKey+"\"}");
        }else if(route==PadRoutePolicy.TV_PLANE){
            v.performHapticFeedback("back".equals(appKey)?HapticFeedbackConstants.LONG_PRESS:HapticFeedbackConstants.CLOCK_TICK);
            tvKey(PadRoutePolicy.tvKeyFor(appKey));
        }else if(route==PadRoutePolicy.TV_PLANE_DORMANT){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            gate(new Runnable(){public void run(){tvKey(PadRoutePolicy.tvKeyFor(appKey));}});
        }else rejectHaptic(v);   // UNAVAILABLE: the hero carries the wake affordance
    }

    private void onHeroTap(View v){
        TvPlaneState tp=snap.tvPlane;
        int face=HeroPillPolicy.face(tp.reachable,tp.appVisible,snap.appRemoteEnabled,heroInFlight,heroFailed);
        if(!HeroPillPolicy.tapLaunches(face))return;   // the check chip is a chip, not a button
        v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        heroInFlight=true;heroFailed=false;
        if(rootView!=null){rootView.removeCallbacks(heroTimeoutTask);rootView.postDelayed(heroTimeoutTask,HeroPillPolicy.IN_FLIGHT_TIMEOUT_MS);}
        if(service!=null&&service.tv()!=null)service.tv().openBeanHouse();
        render();
    }

    private void onPowerTap(View v){
        TvPlaneState tp=snap.tvPlane;
        v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        if(!tp.reachable){   // TV off → wake (WoL, the unpaired half of the plane)
            if(service!=null&&service.tv()!=null)service.tv().powerOn();
            heroInFlight=true;heroFailed=false;
            if(rootView!=null){rootView.removeCallbacks(heroTimeoutTask);rootView.postDelayed(heroTimeoutTask,HeroPillPolicy.IN_FLIGHT_TIMEOUT_MS);}
            render();
            return;
        }
        gate(new Runnable(){public void run(){if(service!=null&&service.tv()!=null)service.tv().powerOff();}});
    }

    private void onSourceTap(View v){
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        gate(new Runnable(){public void run(){if(service!=null&&service.tv()!=null)service.tv().input();}});
    }

    /** No absolute-brightness API exists on this plane, so cycle the TV's picture preset (KEY_PMODE) instead. Token-gated. */
    private void onPicModeTap(View v){
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        LogStore.i("remote","pic_mode_tap",null,"key=KEY_PMODE reachable="+snap.tvPlane.reachable+" paired="+snap.tvPlane.paired());
        gate(new Runnable(){public void run(){tvKey("KEY_PMODE");}});
    }

    private void onPlayPauseTap(View v){
        int route=currentRoute();
        if(route==PadRoutePolicy.APP_PLANE){
            sendStateful(playPauseBtn,"transport","{\"action\":\"toggle\"}");
        }else if(route==PadRoutePolicy.TV_PLANE||route==PadRoutePolicy.TV_PLANE_DORMANT){
            v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            // No transport read-back off the app plane: alternate the pair, starting with pause
            // (the common mid-playback intent). Wrong guesses are no-ops on Tizen media apps.
            final String code=ambientPlayGuess?"KEY_PAUSE":"KEY_PLAY";
            ambientPlayGuess=!ambientPlayGuess;
            gate(new Runnable(){public void run(){tvKey(code);}});
        }else rejectHaptic(v);
    }

    private void onMuteTap(View v){
        int route=currentRoute();
        if(route==PadRoutePolicy.APP_PLANE&&snap.volume.known()){
            v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            if(service!=null)service.sendAppCommand("set-mute","{\"muted\":"+(!snap.volume.muted)+"}");   // absolute, un-double-fireable
        }else if(route==PadRoutePolicy.TV_PLANE||route==PadRoutePolicy.TV_PLANE_DORMANT){
            v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            gate(new Runnable(){public void run(){tvKey("KEY_MUTE");}});
        }else rejectHaptic(v);
    }

    /**
     * The just-in-time gate (§4): paired runs the action now; a sleeping TV points at the hero
     * (state E); otherwise the tap IS the pairing gesture — pairNow() puts the Allow dialog on
     * the TV and the diorama card rises in the same beat. The action completes itself on pair.
     */
    private void gate(Runnable action){
        TvPlaneState tp=snap.tvPlane;
        if(PairingCardPolicy.runsImmediately(tp.paired())){action.run();return;}
        if(PairingCardPolicy.pointsAtHero(tp.paired(),tp.reachable)){pulseHero();return;}
        pendingGatedAction=action;
        if(service!=null&&service.tv()!=null)service.tv().pairNow();
        setCardState(PairingCardPolicy.onGatedTap(tp.paired(),tp.reachable));
    }

    private void pulseHero(){
        if(heroChip==null)return;
        heroChip.animate().scaleX(1.06f).scaleY(1.06f).setDuration(140).withEndAction(new Runnable(){public void run(){
            heroChip.animate().scaleX(1f).scaleY(1f).setDuration(200);
        }});
    }

    private void rejectHaptic(View v){
        // HapticFeedbackConstants.REJECT (17) is API 30; the literal keeps the legacy android-23 build alive.
        v.performHapticFeedback(Build.VERSION.SDK_INT>=30?17:HapticFeedbackConstants.LONG_PRESS);
    }

    // ------------------------------------------------------------------ volume

    private void sendVolumeLevel(int level,boolean force){
        optimisticLevel=level;
        long now=SystemClock.elapsedRealtime();
        if(!force&&!VolumeRailPolicy.shouldSend(now,lastVolumeSendAt)){unsentLevel=level;return;}
        lastVolumeSendAt=now;unsentLevel=-1;
        if(service!=null)service.sendAppCommand("set-volume","{\"level\":"+VolumeRailPolicy.clamp(level)+"}");
    }
    private void flushVolume(){if(unsentLevel>=0)sendVolumeLevel(unsentLevel,true);}

    /** Phone rocker while foreground = TV volume (the "feels like a real remote" win). Main thread. */
    boolean onHardwareVolumeKey(boolean up,int action){
        int route=currentRoute();
        if(route==PadRoutePolicy.APP_PLANE&&snap.volume.known()){
            if(action==KeyEvent.ACTION_DOWN){
                int base=optimisticLevel>=0?optimisticLevel:snap.volume.level;
                int level=VolumeRailPolicy.clamp(base+(up?1:-1));
                sendVolumeLevel(level,true);
                if(rail!=null){rail.flashTransient(level);rail.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);}
            }
            return true;
        }
        if(route==PadRoutePolicy.TV_PLANE){   // amber (YouTube up): relative Samsung nudges, no read-back to flash
            if(action==KeyEvent.ACTION_DOWN){
                tvKey(up?"KEY_VOLUP":"KEY_VOLDOWN");
                if(rail!=null)rail.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            }
            return true;
        }
        return false;   // dormant/unavailable: the rocker stays the phone's (no JIT pairing off a volume press)
    }

    // ------------------------------------------------------------------ app-plane stateful acks

    private void sendStateful(final View button,String name,String argsJson){
        button.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        trackAppCommand(button,name,argsJson);
    }

    /** Track every app-plane control that can be terminally rejected, including D-pad. */
    private void trackAppCommand(final View button,String name,String argsJson){
        if(service==null)return;
        final String cid=service.sendAppCommand(name,argsJson);
        if(cid==null)return;
        final Runnable reveal=new Runnable(){public void run(){Pending live=pending.get(cid);if(live!=null){live.revealed=true;button.setAlpha(.55f);}}};
        pending.put(cid,new Pending(button,reveal));
        button.postDelayed(reveal,AppCommandTracker.RECEIVED_TIMEOUT_MS);
    }

    void onRemoteAck(String cid,String phase,String code){
        if("received".equals(phase))return;
        Pending p=pending.remove(cid);
        if(p==null)return;
        p.button.removeCallbacks(p.reveal);
        applyRouteChrome();   // restores the tier's routing alpha instead of a hard 1f
        if(!"applied".equals(phase)){
            rejectHaptic(p.button);
            android.widget.Toast.makeText(host,phaseMessage(phase,code),android.widget.Toast.LENGTH_SHORT).show();
        }
    }
    private String phaseMessage(String phase,String code){
        String reason=code==null||code.length()==0?phase:code;
        return "TV "+("ignored".equals(phase)?"ignored that ("+reason+")":"unsupported".equals(phase)?"can't do that yet ("+reason+")":"couldn't apply that ("+reason+")");
    }

    // ------------------------------------------------------------------ state -> render

    void onRemoteState(TelemetrySnapshot snapshot){
        TelemetrySnapshot previous=snap;
        snap=snapshot;
        TvPlaneState tp=snapshot.tvPlane;
        // Hero macro resolution (never stuck).
        if(heroInFlight&&HeroPillPolicy.resolvesInFlight(tp.reachable,tp.appVisible,snapshot.appRemoteEnabled,tp.lastError!=null)){
            heroInFlight=false;
            heroFailed=tp.lastError!=null&&!(tp.appVisible||snapshot.appRemoteEnabled);
            if(rootView!=null)rootView.removeCallbacks(heroTimeoutTask);
            if(!heroFailed&&heroChip!=null)heroChip.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        }
        // Pairing card transitions ride the pairingState feed.
        if(cardState!=PairingCardPolicy.HIDDEN)setCardState(PairingCardPolicy.onPairingState(cardState,tp.pairingState));
        // Volume reconcile: telemetry truth wins at rest; a visible snap only past the honesty threshold.
        if(snapshot.volume.known()&&rail!=null&&!rail.dragging){
            if(optimisticLevel>=0&&VolumeRailPolicy.drifted(optimisticLevel,snapshot.volume.level))rejectHaptic(rail);
            optimisticLevel=-1;
        }
        // TV field blur (#11): react even while shown-gated rendering below is skipped.
        if(previous.tvPlane.imeFocused&&!tp.imeFocused)onTvImeBlur();
        boolean pairedNow=tp.paired();
        boolean pairedBefore=previous.tvPlane.paired();
        // Telemetry arrives at ~5 Hz during playback; re-rendering the Remote tab while it's hidden
        // (behind another bottom-nav section) is pure waste. State above is kept fresh; onShown
        // re-renders from the latest snapshot when the tab returns (P0-1).
        if(!shown)return;
        render();
        if(pairedNow&&!pairedBefore&&cardState==PairingCardPolicy.HIDDEN)applyDormancy(true);   // silent re-grant: un-dim anyway
    }

    private void render(){
        if(rootView==null)return;
        TvPlaneState tp=snap.tvPlane;
        boolean green=currentRoute()==PadRoutePolicy.APP_PLANE;   // routed fact, not the raw hello: amber while YouTube holds the panel
        // Status strip: two planes, shown separately, never collapsed into one dot.
        if(green){statusLine.setText("● BeanHouse · Living Room TV");statusLine.setTextColor(GREEN);}
        else if(tp.reachable){statusLine.setText("◐ Living Room TV · "+(tp.foregroundApp!=null?tp.foregroundApp:"TV keys"));statusLine.setTextColor(GOLD);}
        else if(snap.tvPeerReady){statusLine.setText("◐ Connecting…");statusLine.setTextColor(GOLD);}
        else{statusLine.setText("○ TV asleep");statusLine.setTextColor(FAINT);}
        // Quiet failure caption: one line of state, no lecture.
        String error=tp.lastError;
        quietError.setVisibility(error==null?View.GONE:View.VISIBLE);
        if(error!=null)quietError.setText(error);
        renderHero();
        applyRouteChrome();
        renderRail();
        setPadMode(padMode);   // reapplies face visibility + strip tint on first render
        applyImeCue();         // after setPadMode so the glyph heat wins over the strip tint (#11)
    }

    private void renderHero(){
        TvPlaneState tp=snap.tvPlane;
        int face=HeroPillPolicy.face(tp.reachable,tp.appVisible,snap.appRemoteEnabled,heroInFlight,heroFailed);
        heroChip.setAlpha(1f);
        // Non-WAKE faces carry their glyph in the text; WAKE wears the bundled ic_power drawable
        // (the ⏻ text glyph is tofu on this device, #21).
        if(face!=HeroPillPolicy.WAKE)heroChip.setCompoundDrawables(null,null,null,null);
        switch(face){
            case HeroPillPolicy.WAKE:{
                heroChip.setText("BeanHouse");
                heroChip.setTextColor(GOLD);
                heroChip.setBackground(rounded(SURFACE1,999,HAIRLINE_STRONG));
                Drawable power=icon(IconAssets.POWER,GOLD);
                int s=dp(18);power.setBounds(0,0,s,s);
                heroChip.setCompoundDrawables(power,null,null,null);
                heroChip.setCompoundDrawablePadding(dp(8));
                logIconRender("hero",IconAssets.POWER,"wake");
                break;}
            case HeroPillPolicy.LAUNCH:
                heroChip.setText("▶  BeanHouse");
                heroChip.setTextColor(ON_EMBER);
                heroChip.setBackground(rounded(EMBER,999,0));
                break;
            case HeroPillPolicy.LAUNCHING:
                heroChip.setText("▶  BeanHouse");
                heroChip.setTextColor(ON_EMBER);
                heroChip.setBackground(rounded(EMBER_DEEP,999,0));
                startHeroBreath();
                break;
            case HeroPillPolicy.CONNECTED:
                heroChip.setText("✓  BeanHouse");
                heroChip.setTextColor(GREEN);
                heroChip.setBackground(rounded(GREEN_DIM,999,HAIRLINE));
                break;
            case HeroPillPolicy.FAILED:
                heroChip.setText("↻  BeanHouse");
                heroChip.setTextColor(RED);
                heroChip.setBackground(rounded(SURFACE1,999,HAIRLINE_STRONG));
                break;
        }
    }
    private void startHeroBreath(){
        if(heroChip==null)return;
        heroChip.animate().alpha(.55f).setDuration(700).withEndAction(new Runnable(){public void run(){
            TvPlaneState tp=snap.tvPlane;
            if(HeroPillPolicy.face(tp.reachable,tp.appVisible,snap.appRemoteEnabled,heroInFlight,heroFailed)!=HeroPillPolicy.LAUNCHING){heroChip.setAlpha(1f);return;}
            heroChip.animate().alpha(.9f).setDuration(700).withEndAction(new Runnable(){public void run(){startHeroBreath();}});
        }});
    }

    /** Opacity tracks routing context — dormancy IS the pairing affordance (bh.state.dormant). */
    private void applyRouteChrome(){
        if(padArea==null)return;
        TvPlaneState tp=snap.tvPlane;
        boolean paired=tp.paired();
        int route=currentRoute();
        float padAlpha=PadRoutePolicy.isLive(route)?1f:PadRoutePolicy.isDormant(route)?DORMANT_ALPHA:UNAVAILABLE_ALPHA;
        // The Keys face is Samsung-plane regardless of routing; it wears the pairing fact directly.
        float keysAlpha=!tp.reachable?UNAVAILABLE_ALPHA:paired?1f:DORMANT_ALPHA;
        trackpad.setAlpha(padAlpha);
        dpadCluster.setAlpha(padAlpha);
        keysScroll.setAlpha(keysAlpha);
        // Pointer and typing are Samsung-plane only (cursor + IME live in the TV firmware).
        pointerPad.setAlpha(keysAlpha);
        textFace.setAlpha(keysAlpha);
        // Voice is capability-gated: only when THIS panel advertises VoiceSupport (#10).
        if(micBtn!=null)micBtn.setVisibility(MicPolicy.visible(tp.capabilities.voice)?View.VISIBLE:View.GONE);
        backBtn.setAlpha(padAlpha);homeBtn.setAlpha(padAlpha);playPauseBtn.setAlpha(padAlpha);
        muteBtn.setAlpha(route==PadRoutePolicy.APP_PLANE&&snap.volume.known()?1f:keysAlpha);
        sourceChip.setAlpha(!tp.reachable?UNAVAILABLE_ALPHA:paired?1f:DORMANT_ALPHA);
        powerBtn.setAlpha(!tp.reachable?1f:paired?1f:DORMANT_ALPHA);   // off-face power is WoL (ungated)
        powerBtn.setColorFilter(!tp.reachable?GOLD:MUTED,PorterDuff.Mode.SRC_IN);
        logIconRender("power",IconAssets.POWER,!tp.reachable?"gold-wake":"muted");
        if(picModeBtn!=null){picModeBtn.setAlpha(!tp.reachable?UNAVAILABLE_ALPHA:paired?1f:DORMANT_ALPHA);picModeBtn.invalidate();}
    }

    /** The simultaneous app-wide un-dim (400 ms, no stagger) — the quiet "unlock" moment. */
    private void applyDormancy(boolean animateUnlock){
        View[] gated={trackpad,dpadCluster,keysScroll,pointerPad,textFace,backBtn,homeBtn,playPauseBtn,muteBtn,sourceChip,powerBtn,picModeBtn,rail};
        if(animateUnlock){
            for(View v:gated)if(v!=null&&v.getAlpha()<1f)v.animate().alpha(1f).setDuration(400);
        }else applyRouteChrome();
    }

    private void renderRail(){
        if(rail==null)return;
        TvPlaneState tp=snap.tvPlane;
        int costume=VolumeRailPolicy.costume(currentRoute()==PadRoutePolicy.APP_PLANE,snap.volume.known(),tp.reachable,tp.paired());
        rail.apply(costume,snap.volume.level,snap.volume.muted);
    }

    // ------------------------------------------------------------------ pairing card

    private void setCardState(int next){
        int fromState=cardState;
        if(next==fromState)return;   // repeated WAITING publishes must not re-arm the honest 30 s ring
        cardState=next;
        if(rootView!=null){rootView.removeCallbacks(cardTimeoutTask);rootView.removeCallbacks(cardDismissTask);}
        if(PairingCardPolicy.runsPendingAction(fromState,next)){
            if(pairingCard!=null)pairingCard.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            applyDormancy(true);
            Runnable action=pendingGatedAction;pendingGatedAction=null;
            if(action!=null)action.run();   // the triggering action completes itself (state C)
            if(rootView!=null)rootView.postDelayed(cardDismissTask,PairingCardPolicy.SUCCESS_DISMISS_MS);
        }
        if(next==PairingCardPolicy.HIDDEN){hideCard();return;}
        if(cardScrim!=null)cardScrim.setVisibility(View.VISIBLE);
        if(next==PairingCardPolicy.WAITING&&rootView!=null)rootView.postDelayed(cardTimeoutTask,PairingCardPolicy.ALLOW_WINDOW_MS);
        if(cardLine!=null){
            cardLine.setText(next==PairingCardPolicy.WAITING?"Allow on the TV":next==PairingCardPolicy.FAILED?"The TV didn't allow it":"");
            cardLine.setVisibility(next==PairingCardPolicy.SUCCESS?View.INVISIBLE:View.VISIBLE);
        }
        if(cardRetry!=null)cardRetry.setVisibility(next==PairingCardPolicy.FAILED?View.VISIBLE:View.GONE);
        if(diorama!=null)diorama.setState(next);
    }
    private void hideCard(){
        cardState=PairingCardPolicy.HIDDEN;
        pendingGatedAction=null;
        if(cardScrim!=null)cardScrim.setVisibility(View.GONE);
        if(rootView!=null){rootView.removeCallbacks(cardTimeoutTask);rootView.removeCallbacks(cardDismissTask);}
    }

    // ------------------------------------------------------------------ lifecycle

    @Override public void onShown(){shown=true;rebuildRailRow();refreshPasteChip();if(padMode==PAD_TEXT)showTextIme();if(service!=null){TelemetrySnapshot s=service.getRemoteSnapshot();if(s!=null)onRemoteState(s);}}
    @Override public void onHidden(){shown=false;hideTextIme();stopListening("tab_hidden");}
    @Override public void onServiceBound(TransferService service){this.service=service;if(rootView!=null){TelemetrySnapshot s=service.getRemoteSnapshot();if(s!=null)onRemoteState(s);}}
    @Override public void onServiceUnbound(){this.service=null;}
    @Override public void onDestroy(){
        if(speech!=null){try{speech.destroy();}catch(Exception ignored){}speech=null;}
    }

    // ------------------------------------------------------------------ styling

    private GradientDrawable rounded(int fill,int radius,int stroke){
        GradientDrawable g=new GradientDrawable();g.setColor(fill);g.setCornerRadius(dp(radius));
        if(stroke!=0)g.setStroke(dp(1),stroke);
        return g;
    }

    // ================================================================== custom views

    /** The trackpad face: a dot-grid touch surface; swipe = one focus move, tap = OK, two-finger = back. */
    private final class TrackpadView extends View {
        private final Paint dots=new Paint(Paint.ANTI_ALIAS_FLAG);
        private float x0,y0;private boolean multi;
        TrackpadView(){
            super(host);
            setBackground(rounded(SURFACE2,20,HAIRLINE));
            dots.setColor(HAIRLINE);
            setContentDescription("Trackpad: swipe to move, tap to select, two fingers for back");
        }
        @Override protected void onDraw(Canvas canvas){
            super.onDraw(canvas);
            int step=dp(26),r=Math.max(2,dp(1));
            for(int y=step;y<getHeight()-dp(8);y+=step)
                for(int x=step;x<getWidth()-dp(8);x+=step)
                    canvas.drawCircle(x,y,r,dots);
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            switch(e.getActionMasked()){
                case MotionEvent.ACTION_DOWN:x0=e.getX();y0=e.getY();multi=false;return true;
                case MotionEvent.ACTION_POINTER_DOWN:multi=true;return true;
                case MotionEvent.ACTION_UP:
                    if(multi){padKey(this,"back");return true;}
                    float dx=e.getX()-x0,dy=e.getY()-y0,adx=Math.abs(dx),ady=Math.abs(dy);
                    float t=dp(24);
                    if(adx<t&&ady<t){padKey(this,"enter");return true;}
                    String key=adx>ady?(dx>0?"right":"left"):(dy>0?"down":"up");   // direction-lock to the dominant axis
                    boolean fling=Math.max(adx,ady)>dp(160);
                    padKey(this,key);
                    if(fling)queueFlingRepeats(key,2);
                    return true;
            }
            return true;
        }
        private void queueFlingRepeats(final String key,final int remaining){
            if(remaining<=0)return;
            postDelayed(new Runnable(){public void run(){
                if(PadRoutePolicy.isLive(currentRoute())){padKey(TrackpadView.this,key);queueFlingRepeats(key,remaining-1);}
            }},80);
        }
    }

    /**
     * The Pointer face: a true mouse for the TV cursor (ProcessMouseDevice). Drag moves the
     * cursor continuously, a quick tap left-clicks, a two-finger tap is BACK — the same gesture
     * the trackpad face binds, because sibling faces never reassign a gesture. Samsung-plane
     * only and token-gated — the first tap on an unpaired phone raises the pairing card. All the
     * gesture math lives in the host-tested {@link PointerMath}; this view only ferries events.
     */
    private final class PointerPadView extends View {
        private final Paint watermark=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final PointerMath math=new PointerMath();
        private float lastX,lastY,travel;
        private long downAt,lastFlushAt;
        private int pendingX,pendingY;
        private boolean multi;
        PointerPadView(){
            super(host);
            setBackground(rounded(SURFACE2,20,HAIRLINE));
            watermark.setColor(FAINT);watermark.setTextSize(dp(24));watermark.setTextAlign(Paint.Align.CENTER);
            setContentDescription("Pointer: drag to move the TV cursor, tap to click, two fingers for back");
        }
        @Override protected void onDraw(Canvas canvas){
            super.onDraw(canvas);
            // The face self-describes like the trackpad's dot-grid: one faint cursor glyph, nothing else.
            canvas.drawText("↖︎",getWidth()/2f,getHeight()/2f+dp(8),watermark);
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            switch(e.getActionMasked()){
                case MotionEvent.ACTION_DOWN:
                    lastX=e.getX();lastY=e.getY();travel=0;multi=false;
                    downAt=SystemClock.elapsedRealtime();lastFlushAt=0;pendingX=0;pendingY=0;
                    math.reset();
                    return true;
                case MotionEvent.ACTION_POINTER_DOWN:multi=true;return true;
                case MotionEvent.ACTION_MOVE:{
                    float dx=e.getX()-lastX,dy=e.getY()-lastY;
                    lastX=e.getX();lastY=e.getY();
                    travel+=Math.abs(dx)+Math.abs(dy);
                    int[] units=math.consume(dx,dy,density());
                    pendingX+=units[0];pendingY+=units[1];
                    long now=SystemClock.elapsedRealtime();
                    if((pendingX!=0||pendingY!=0)&&now-lastFlushAt>=PointerMath.MOVE_FLUSH_INTERVAL_MS)flushMove(now);
                    return true;
                }
                case MotionEvent.ACTION_UP:{
                    long heldMs=SystemClock.elapsedRealtime()-downAt;
                    if(multi){padKey(this,"back");return true;}   // same gesture as the trackpad face
                    if(PointerMath.isTap(travel,heldMs,density())){
                        performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                        gate(new Runnable(){public void run(){
                            if(service!=null&&service.tv()!=null)service.tv().pointerClick(true);
                        }});
                    }else if(pendingX!=0||pendingY!=0)flushMove(SystemClock.elapsedRealtime());
                    return true;
                }
            }
            return true;
        }
        private void flushMove(long now){
            lastFlushAt=now;
            int dx=pendingX,dy=pendingY;
            pendingX=0;pendingY=0;
            // Moves ride only a warm paired channel (TvController drops them cold); no gate() here
            // so a drag on an unpaired phone stays silent — the tap is the pairing gesture.
            if(snap.tvPlane.paired()&&service!=null&&service.tv()!=null)service.tv().pointerMove(dx,dy);
        }
    }


    /**
     * The pairing diorama (bh.card.pairing): a drawn TV frame with a faithful mock of Samsung's
     * Allow dialog, its Allow button pulsing, and the honest 30 s ember ring. A picture of the
     * situation — nobody reads instructions; everybody reads the picture.
     */
    private final class DioramaView extends View {
        private final Paint frame=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint screen=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint dialog=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint pill=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint label=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ring=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint check=new Paint(Paint.ANTI_ALIAS_FLAG);
        private int state=PairingCardPolicy.WAITING;
        private long shownAt;
        DioramaView(){
            super(host);
            frame.setStyle(Paint.Style.STROKE);frame.setStrokeWidth(dp(2));frame.setColor(HAIRLINE_STRONG);
            screen.setColor(SURFACE1);
            dialog.setColor(SURFACE2);
            label.setTextAlign(Paint.Align.CENTER);label.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
            ring.setStyle(Paint.Style.STROKE);ring.setStrokeWidth(dp(3));ring.setStrokeCap(Paint.Cap.ROUND);
            check.setStyle(Paint.Style.STROKE);check.setStrokeWidth(dp(4));check.setStrokeCap(Paint.Cap.ROUND);check.setColor(GREEN);
            setContentDescription("Allow BeanHouse on the TV with its remote");
        }
        void setState(int next){state=next;shownAt=SystemClock.elapsedRealtime();invalidate();}
        @Override protected void onDraw(Canvas canvas){
            float w=getWidth(),h=getHeight();
            long elapsed=SystemClock.elapsedRealtime()-shownAt;
            boolean grey=state==PairingCardPolicy.FAILED;
            // TV frame + stand
            RectF tv=new RectF(dp(10),dp(4),w-dp(10),h-dp(34));
            canvas.drawRoundRect(tv,dp(8),dp(8),screen);
            canvas.drawRoundRect(tv,dp(8),dp(8),frame);
            canvas.drawLine(w/2f-dp(22),h-dp(30),w/2f+dp(22),h-dp(30),frame);
            // the Allow dialog mock
            float dw=tv.width()*.62f,dh=tv.height()*.52f;
            RectF box=new RectF(tv.centerX()-dw/2,tv.centerY()-dh/2,tv.centerX()+dw/2,tv.centerY()+dh/2);
            dialog.setColor(state==PairingCardPolicy.SUCCESS?GREEN_DIM:grey?SURFACE1:SURFACE2);
            canvas.drawRoundRect(box,dp(6),dp(6),dialog);
            if(state==PairingCardPolicy.SUCCESS){
                float ccx=box.centerX(),ccy=box.centerY();
                canvas.drawLine(ccx-dp(12),ccy,ccx-dp(3),ccy+dp(9),check);
                canvas.drawLine(ccx-dp(3),ccy+dp(9),ccx+dp(13),ccy-dp(9),check);
                return;
            }
            label.setColor(grey?FAINT:TEXT);label.setTextSize(dp(9));
            canvas.drawText("Allow BeanHouse",box.centerX(),box.top+dp(15),label);
            canvas.drawText("to connect?",box.centerX(),box.top+dp(26),label);
            // Deny / Allow pills — Allow pulses (the drawn thumb-press)
            float py=box.bottom-dp(14),pw=box.width()*.34f,ph=dp(13);
            RectF deny=new RectF(box.left+dp(8),py-ph/2,box.left+dp(8)+pw,py+ph/2);
            RectF allow=new RectF(box.right-dp(8)-pw,py-ph/2,box.right-dp(8),py+ph/2);
            pill.setColor(grey?SURFACE2:SURFACE3);
            canvas.drawRoundRect(deny,ph/2,ph/2,pill);
            float pulse=grey?.4f:.55f+.45f*(float)Math.abs(Math.sin(elapsed/640.0));
            pill.setColor(Color.argb((int)(255*pulse),Color.red(EMBER),Color.green(EMBER),Color.blue(EMBER)));
            canvas.drawRoundRect(allow,ph/2,ph/2,pill);
            label.setTextSize(dp(7));
            label.setColor(grey?FAINT:MUTED);canvas.drawText("Deny",deny.centerX(),deny.centerY()+dp(3),label);
            label.setColor(grey?FAINT:ON_EMBER);canvas.drawText("Allow",allow.centerX(),allow.centerY()+dp(3),label);
            // the honest 30 s ring, breathing ember
            float rr=dp(9),rcx=w/2f,rcy=h-dp(12);
            ring.setColor(Color.argb(grey?90:(int)(140+80*Math.abs(Math.sin(elapsed/900.0))),Color.red(EMBER),Color.green(EMBER),Color.blue(EMBER)));
            RectF arc=new RectF(rcx-rr,rcy-rr,rcx+rr,rcy+rr);
            if(grey)canvas.drawArc(arc,0,360,false,ring);
            else{
                float sweep=Math.min(360f,360f*elapsed/(float)PairingCardPolicy.ALLOW_WINDOW_MS);
                canvas.drawArc(arc,-90,sweep,false,ring);
                postInvalidateDelayed(50);
            }
        }
    }
}
