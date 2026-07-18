package com.beanhouse.sender;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;

/**
 * The live volume rail (Rail v2, revision §3) — extracted from RemoteSection for cycle 7 #18 so
 * the BeanHouse tab can wear the same rail (revision §3.1: the rail lives on every tab). At rest
 * the gold fill IS the TV's confirmed level and glides when volume changes from anywhere; drag is
 * relative, the wire is absolute. Costumes: live numbers / relative chevrons / dormant / hidden —
 * never a pretended level. All decisions live in the host-tested {@link VolumeRailPolicy}; the
 * embedding section supplies transport via {@link Host}.
 */
final class VolumeRailView extends View {
    /** The embedding section's transport + context. Callbacks run on the main thread. */
    interface Host {
        /** Absolute app-plane level (LIVE costume). force=true bypasses the send throttle. */
        void sendAbsoluteLevel(int level,boolean force);
        /** One Samsung-plane KEY_VOLUP/KEY_VOLDOWN nudge (RELATIVE costume only). */
        void sendRelativeStep(boolean up);
        /** Mute toggle: live=true rides app-plane set-mute (absolute); false is KEY_MUTE. */
        void sendMute(boolean live,boolean muted);
        /** A tap on the DORMANT costume (unpaired) — e.g. pulse the hero chip. */
        void onDormantTap();
        /** The section's optimistic level, or -1 when telemetry truth stands. */
        int optimisticLevel();
    }

    private static final int HAIRLINE=Color.argb(36,251,226,184);
    private static final int GOLD=Color.rgb(239,195,109);
    private static final int MUTED_TEXT=Color.rgb(189,169,149);
    private static final float DORMANT_ALPHA=.45f;

    private final Host host;
    private final Paint track=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint head=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glow=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text=new Paint(Paint.ANTI_ALIAS_FLAG);
    private int costume=VolumeRailPolicy.HIDDEN;
    private int confirmedLevel=-1;private boolean muted;
    private float shownLevel=-1;   // animated toward truth for the 200 ms glide
    boolean dragging;
    private int dragStartLevel;private float dragStartY;
    private long lastTapAt;private boolean moved;
    private long transientUntil;private int transientLevel;

    VolumeRailView(Context context,Host host){
        super(context);
        this.host=host;
        track.setColor(HAIRLINE);track.setStrokeWidth(dp(2));track.setStrokeCap(Paint.Cap.ROUND);
        fill.setColor(GOLD);fill.setStrokeWidth(dp(3));fill.setStrokeCap(Paint.Cap.ROUND);
        head.setColor(GOLD);
        glow.setColor(Color.argb(70,239,195,109));
        text.setColor(GOLD);text.setTextSize(dp(13));text.setTextAlign(Paint.Align.CENTER);text.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        setContentDescription("TV volume rail");
    }

    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private float density(){return getResources().getDisplayMetrics().density;}

    void apply(int newCostume,int level,boolean nowMuted){
        costume=newCostume;muted=nowMuted;
        if(level>=0){
            confirmedLevel=level;
            if(!dragging){
                if(shownLevel<0)shownLevel=level;
                else animateToward(level);
            }
        }
        setAlpha(costume==VolumeRailPolicy.DORMANT?DORMANT_ALPHA:costume==VolumeRailPolicy.HIDDEN?.15f:1f);
        invalidate();
    }
    void flashTransient(int level){transientLevel=level;transientUntil=SystemClock.elapsedRealtime()+1000;shownLevel=level;invalidate();}
    private void animateToward(final int target){
        // 200 ms glide toward truth (the remote in your hand visibly KNOWS).
        if(Math.round(shownLevel)==target)return;
        final float from=shownLevel;final long start=SystemClock.elapsedRealtime();
        post(new Runnable(){public void run(){
            float t=(SystemClock.elapsedRealtime()-start)/200f;
            if(t>=1f||dragging){if(!dragging)shownLevel=target;invalidate();return;}
            shownLevel=from+(target-from)*t;invalidate();post(this);
        }});
    }
    @Override protected void onDraw(Canvas canvas){
        if(costume==VolumeRailPolicy.HIDDEN)return;
        float cx=getWidth()/2f,top=dp(10),bottom=getHeight()-dp(10),h=bottom-top;
        if(h<=0)return;
        if(costume==VolumeRailPolicy.RELATIVE){
            canvas.drawLine(cx,top,cx,bottom,track);
            text.setColor(MUTED_TEXT);
            canvas.drawText("∧",cx,top+h*.33f,text);
            canvas.drawText("∨",cx,top+h*.67f,text);
            text.setColor(GOLD);
            return;
        }
        if(costume==VolumeRailPolicy.DORMANT||confirmedLevel<0){canvas.drawLine(cx,top,cx,bottom,track);return;}
        int level=VolumeRailPolicy.clamp(Math.round(shownLevel<0?confirmedLevel:shownLevel));
        float levelY=bottom-h*(level/100f);
        // unfilled hairline above; gold fill below (mute is a veil: desaturate, keep the level)
        canvas.drawLine(cx,top,cx,levelY,track);
        fill.setColor(muted?Color.argb(90,239,195,109):GOLD);
        canvas.drawLine(cx,levelY,cx,bottom,fill);
        canvas.drawCircle(cx,levelY,dp(dragging?9:6),glow);
        if(muted){
            head.setStyle(Paint.Style.STROKE);head.setStrokeWidth(dp(2));
            canvas.drawCircle(cx,levelY,dp(dragging?6:4),head);
            head.setStyle(Paint.Style.FILL);
        }else canvas.drawCircle(cx,levelY,dp(dragging?6:4),head);
        boolean transientNow=SystemClock.elapsedRealtime()<transientUntil;
        if(dragging||transientNow){
            text.setTextSize(dp(dragging?15:13));
            float ty=Math.max(top+dp(16),levelY-dp(14));
            canvas.drawText(String.valueOf(transientNow&&!dragging?transientLevel:level),cx,ty,text);
            if(transientNow&&!dragging)postInvalidateDelayed(200);
        }
    }
    @Override public boolean onTouchEvent(MotionEvent e){
        if(costume==VolumeRailPolicy.HIDDEN)return false;
        if(costume==VolumeRailPolicy.DORMANT){
            if(e.getActionMasked()==MotionEvent.ACTION_UP)host.onDormantTap();   // launch restores volume in ~2 s
            return true;
        }
        switch(e.getActionMasked()){
            case MotionEvent.ACTION_DOWN:
                dragStartY=e.getY();moved=false;
                dragStartLevel=costume==VolumeRailPolicy.LIVE?(host.optimisticLevel()>=0?host.optimisticLevel():confirmedLevel):0;
                return true;
            case MotionEvent.ACTION_MOVE:{
                float travel=dragStartY-e.getY();
                if(!moved&&Math.abs(travel)<dp(6))return true;
                if(costume==VolumeRailPolicy.LIVE){
                    if(!moved){dragging=true;performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);}
                    moved=true;
                    int level=VolumeRailPolicy.dragLevel(dragStartLevel,travel,density());
                    if(level!=Math.round(shownLevel)){
                        shownLevel=level;
                        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                        host.sendAbsoluteLevel(level,false);
                        invalidate();
                    }
                }else{   // RELATIVE: chevrons — each earned step is one KEY_VOLUP/VOLDOWN nudge
                    int steps=Math.round(travel/(VolumeRailPolicy.DP_PER_LEVEL*density()*2));
                    if(steps!=0){
                        moved=true;
                        dragStartY=e.getY();
                        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                        host.sendRelativeStep(steps>0);
                    }
                }
                return true;
            }
            case MotionEvent.ACTION_UP:{
                long now=SystemClock.elapsedRealtime();
                if(!moved){
                    if(now-lastTapAt<300){   // double-tap = mute (absolute on the app plane)
                        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                        host.sendMute(costume==VolumeRailPolicy.LIVE,!muted);
                        lastTapAt=0;
                    }else{
                        lastTapAt=now;
                        int step=VolumeRailPolicy.tapStep(e.getY(),getHeight());
                        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                        if(costume==VolumeRailPolicy.LIVE){
                            int base=host.optimisticLevel()>=0?host.optimisticLevel():confirmedLevel;
                            int level=VolumeRailPolicy.clamp(base+step);
                            shownLevel=level;flashTransient(level);
                            host.sendAbsoluteLevel(level,true);
                        }else host.sendRelativeStep(step>0);
                    }
                }else if(costume==VolumeRailPolicy.LIVE){
                    dragging=false;
                    host.sendAbsoluteLevel(VolumeRailPolicy.clamp(Math.round(shownLevel)),true);   // the release always lands
                }
                dragging=false;moved=false;
                invalidate();
                return true;
            }
        }
        return true;
    }
}
