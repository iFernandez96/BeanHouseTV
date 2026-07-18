package com.beanhouse.sender;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.StateListDrawable;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * The existing browse-phone-and-cast experience, lifted verbatim out of {@code MainActivity} into
 * one tab (android-architecture.md §1, Phase 0). Behavior is unchanged — the same cards, dialogs,
 * queue/history/source machinery, metadata inspection and thumbnail loading — only relocated. The
 * host {@link MainActivity} owns the service binding and forwards the three
 * {@link TransferService.Listener} callbacks plus activity-result / share / permission events here.
 */
final class CastSection implements Section {
    private static final int PICK_VIDEO=4107;
    private final MainActivity host;
    private TransferService service;
    private View rootView;
    private boolean metadataReady,preflightWarning;
    private int pendingIntakeRejected;
    private TextView connection,fileName,fileMeta,preflight,message,percent,historyText,queueSummary,compatChip,orShare;
    private LinearLayout sendRoot,selectedCard,progressBlock;
    private android.widget.FrameLayout actionSwap;
    private Button sendHero,openSend;
    private boolean actionActive;
    private TextView recentHeader,upNextMenu;
    private PawDividerView pawDivider;
    private LinearLayout recentBody;
    private boolean recentOpen;
    private ImageView preview;
    private Button choose,send,tryOriginal,cancel,pause,retry,clearHistory,clearQueue,continueSuccess,stopOnError;
    private LinearLayout queueList;
    private ScrollView mainScroll;
    private ProgressBar progress;
    private final ArrayList<PendingSelection> pendingBatch=new ArrayList<PendingSelection>();
    private volatile TransferService.Job metadataJob;
    private final ThreadPoolExecutor metadataExecutor=new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<Runnable>(1),new ThreadPoolExecutor.DiscardOldestPolicy());
    private final ThreadPoolExecutor intakeExecutor=new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new java.util.concurrent.LinkedBlockingQueue<Runnable>());
    private MediaCompatibility.Outcome compatibilityOutcome=MediaCompatibility.Outcome.UNKNOWN;
    private int lastAnnouncedBucket=-1;
    private String lastAnnouncedState="";
    private final LinkedHashMap<String,Bitmap> queueThumbnailCache=new LinkedHashMap<String,Bitmap>(16,.75f,true);
    private final LinkedHashMap<String,ImageView> queueThumbnailViews=new LinkedHashMap<String,ImageView>();
    private final LinkedHashMap<String,TransferService.Job> queueThumbnailJobs=new LinkedHashMap<String,TransferService.Job>();
    private final LinkedHashMap<String,QueueRow> queueRows=new LinkedHashMap<String,QueueRow>();
    private final HashSet<String> queueThumbnailLoading=new HashSet<String>(),queueThumbnailFailures=new HashSet<String>(),queueThumbnailAttached=new HashSet<String>();
    private int activeQueueThumbnailLoads;
    private volatile boolean activityDestroyed;
    private ViewTreeObserver.OnScrollChangedListener queueThumbnailScrollListener;
    // Shared tokens only (APP-REDESIGN.md §Tokens) — the private coffee/walnut palette is gone.
    private static final int BLACK=Palette.BLACK;
    private static final int SURFACE1=Palette.SURFACE1;
    private static final int SURFACE2=Palette.SURFACE2;
    private static final int SURFACE3=Palette.SURFACE3;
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
    private static final int ON_EMBER=Palette.ON_EMBER;

    CastSection(MainActivity host){this.host=host;}

    @Override public String navId(){return "cast";}
    @Override public void onShown(){refresh();}
    @Override public void onHidden(){}
    @Override public void onServiceBound(TransferService service){
        this.service=service;
        if(!pendingBatch.isEmpty()){ArrayList<PendingSelection> selected=new ArrayList<PendingSelection>(pendingBatch);pendingBatch.clear();selectBatch(selected);}else refresh();
    }
    @Override public void onServiceUnbound(){service=null;onConnection(false);renderQueue();}

    private static final class PendingSelection {
        final Uri uri;final int grantFlags;
        PendingSelection(Uri value,int flags){uri=value;grantFlags=flags;}
    }
    private static final class QueueRow {
        final String token;final LinearLayout root;final TextView title,detail;final Button up,down,remove;final boolean current;
        QueueRow(String value,LinearLayout container,TextView heading,TextView state,Button earlier,Button later,Button delete,boolean isCurrent){token=value;root=container;title=heading;detail=state;up=earlier;down=later;remove=delete;current=isCurrent;}
    }

    private int dp(int value){return Math.round(value*host.getResources().getDisplayMetrics().density);}
    private TextView text(String value,int sp,int color){TextView view=new TextView(host);view.setText(value);view.setTextSize(sp);view.setTextColor(color);view.setFontFeatureSettings("kern");return view;}
    private android.graphics.drawable.GradientDrawable rounded(int color,int radius,int strokeColor){android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();bg.setColor(color);bg.setCornerRadius(dp(radius));if(strokeColor!=0)bg.setStroke(dp(1),strokeColor);return bg;}
    private LinearLayout card(){LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);card.setPadding(dp(18),dp(16),dp(18),dp(16));card.setBackground(rounded(SURFACE2,20,HAIRLINE));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,0,0,dp(16));card.setLayoutParams(p);return card;}
    private TextView kicker(String value){TextView label=text(value,12,GOLD);label.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));label.setLetterSpacing(.12f);return label;}
    private TextView heading(String value){TextView title=text(value,17,TEXT);title.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));return title;}
    private TextView body(String value){TextView copy=text(value,13,MUTED);copy.setLineSpacing(dp(2),1.12f);return copy;}
    private Button button(String label,boolean primary){Button button=new Button(host);button.setText(label);button.setTextSize(16);button.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));button.setAllCaps(false);button.setTextColor(primary?ON_EMBER:TEXT);android.graphics.drawable.GradientDrawable enabled=rounded(primary?EMBER:SURFACE3,16,primary?0:HAIRLINE_STRONG);android.graphics.drawable.GradientDrawable pressed=rounded(primary?EMBER_DEEP:SURFACE2,16,0);android.graphics.drawable.GradientDrawable disabled=rounded(SURFACE2,16,HAIRLINE);StateListDrawable states=new StateListDrawable();states.addState(new int[]{-android.R.attr.state_enabled},disabled);states.addState(new int[]{android.R.attr.state_pressed},pressed);states.addState(new int[]{},enabled);button.setBackground(states);button.setMinHeight(dp(56));button.setPadding(dp(18),0,dp(18),0);return button;}
    private void add(LinearLayout parent,View child,int top){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,dp(top),0,0);parent.addView(child,p);}
    private void logUiInteraction(String action){LogStore.structured("INFO","ui","interaction",null,"Cast UI action",null,LogStore.fields("action",action,"screen","cast","service_bound",service!=null,"transfer_active",service!=null&&service.getStatus().active));}

    /**
     * The send flow (APP-REDESIGN.md §2d): empty "Choose a film" target, then the Selected card —
     * 16:9 thumb · filename · one-line meta · compatibility chip · inline Deliver that swaps
     * in place for progress. Hosted by MainActivity's modal bottom sheet; all intake, metadata
     * and TransferService wiring stays here, verbatim.
     */
    View createSendView(){
        LinearLayout panel=new LinearLayout(host);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(dp(20),dp(4),dp(20),dp(24));sendRoot=panel;rootView=panel;
        // One-line status strip — the uniform status grammar (§3), now living on the sheet.
        connection=text("◐ Waiting for the TV",13,GOLD);connection.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));connection.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(panel,connection,6);

        sendHero=button("Choose a film",true);sendHero.setContentDescription("Choose a video file from this phone");add(panel,sendHero,12);
        orShare=text("or share from any app",13,FAINT);orShare.setGravity(Gravity.CENTER);add(panel,orShare,10);

        selectedCard=card();
        preview=new ImageView(host);preview.setAdjustViewBounds(true);preview.setScaleType(ImageView.ScaleType.CENTER_CROP);preview.setMinimumHeight(dp(148));preview.setBackground(rounded(SURFACE1,16,HAIRLINE));preview.setContentDescription("No film artwork available because no video is selected");add(selectedCard,preview,2);
        fileName=heading("No film selected");add(selectedCard,fileName,12);
        LinearLayout metaRow=new LinearLayout(host);metaRow.setOrientation(LinearLayout.HORIZONTAL);metaRow.setGravity(Gravity.CENTER_VERTICAL);
        fileMeta=body("Format, duration and size appear here.");metaRow.addView(fileMeta,new LinearLayout.LayoutParams(0,-2,1));
        compatChip=text("",12,MUTED);compatChip.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));compatChip.setPadding(dp(12),dp(5),dp(12),dp(5));compatChip.setBackground(rounded(SURFACE3,999,HAIRLINE));compatChip.setVisibility(View.GONE);
        LinearLayout.LayoutParams chipP=new LinearLayout.LayoutParams(-2,-2);chipP.setMargins(dp(10),0,0,0);metaRow.addView(compatChip,chipP);
        add(selectedCard,metaRow,6);
        preflight=body("Compatibility appears after you choose a film.");preflight.setTextColor(MUTED);preflight.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(selectedCard,preflight,10);
        message=body("Choose a film to begin.");message.setTextColor(TEXT);message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(selectedCard,message,10);
        // Send and progress are ONE region: the primary action swaps in place for the progress block.
        actionSwap=new android.widget.FrameLayout(host);
        send=button("Choose a film first",true);send.setEnabled(false);actionSwap.addView(send,new android.widget.FrameLayout.LayoutParams(-1,-2));
        progressBlock=new LinearLayout(host);progressBlock.setOrientation(LinearLayout.VERTICAL);progressBlock.setVisibility(View.GONE);
        progress=new ProgressBar(host,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(1000);progress.setProgressTintList(android.content.res.ColorStateList.valueOf(EMBER));progress.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(HAIRLINE));progress.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(GOLD));progress.setContentDescription("No transfer is in progress");add(progressBlock,progress,6);
        percent=text("Not started",13,MUTED);percent.setGravity(Gravity.END);add(progressBlock,percent,6);
        LinearLayout pauseCancelRow=new LinearLayout(host);pauseCancelRow.setOrientation(LinearLayout.HORIZONTAL);
        pause=button("Pause delivery",false);pause.setEnabled(false);pause.setContentDescription("Pause becomes available after the TV accepts the delivery; fingerprinting and TV-compatible preparation cannot be paused safely");
        cancel=button("Cancel delivery",false);cancel.setContentDescription("Cancel the current transfer");
        LinearLayout.LayoutParams half=new LinearLayout.LayoutParams(0,-2,1);pauseCancelRow.addView(pause,half);LinearLayout.LayoutParams half2=new LinearLayout.LayoutParams(0,-2,1);half2.setMargins(dp(8),0,0,0);pauseCancelRow.addView(cancel,half2);
        add(progressBlock,pauseCancelRow,10);
        actionSwap.addView(progressBlock,new android.widget.FrameLayout.LayoutParams(-1,-2));
        add(selectedCard,actionSwap,12);
        tryOriginal=button("Try original",false);tryOriginal.setVisibility(View.GONE);tryOriginal.setContentDescription("Deliver the original film without making a TV-compatible copy");add(selectedCard,tryOriginal,10);
        choose=button("Choose a different film",false);choose.setContentDescription("Choose a video file from this phone");add(selectedCard,choose,10);
        panel.addView(selectedCard);

        choose.setOnClickListener(new View.OnClickListener(){public void onClick(View v){logUiInteraction("choose_films");Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("video/*");i.putExtra(Intent.EXTRA_MIME_TYPES,SupportedMediaTypes.pickerMimeTypes());i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);host.startActivityForResult(i,PICK_VIDEO);}});
        sendHero.setOnClickListener(new View.OnClickListener(){public void onClick(View v){choose.performClick();}});
        send.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service!=null){if(preflightWarning)service.prepareCurrent();else service.sendCurrent();}}});tryOriginal.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service!=null)service.sendCurrent();}});pause.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service==null)return;if(service.isPaused())service.resumeCurrent();else service.pauseCurrent();renderQueue();}});cancel.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service!=null)service.cancelCurrent();}});
        renderSendSurfaces();
        return panel;
    }

    /**
     * "Up next" (the delivery queue) + collapsed "Recent" (history), hosted on the BeanHouse tab
     * (APP-REDESIGN.md §2b items 3-4): a transfer is literally on its way to the TV, so the queue
     * lives on the TV surface. Batch toggles collapse into a ⋯ menu. Same fields, same
     * renderQueue/renderHistory, same TransferService calls.
     *
     * @param hostScroll the BeanHouse tab's ScrollView — drives lazy queue-thumbnail loading.
     */
    View createQueueBlock(ScrollView hostScroll){
        mainScroll=hostScroll;
        LinearLayout block=new LinearLayout(host);block.setOrientation(LinearLayout.VERTICAL);

        // Up next
        LinearLayout upNextHeader=new LinearLayout(host);upNextHeader.setOrientation(LinearLayout.HORIZONTAL);upNextHeader.setGravity(Gravity.CENTER_VERTICAL);
        TextView upNextKicker=kicker("UP NEXT");upNextHeader.addView(upNextKicker,new LinearLayout.LayoutParams(0,-2,1));
        upNextMenu=text("⋯",22,MUTED);upNextMenu.setGravity(Gravity.CENTER);upNextMenu.setPadding(dp(16),dp(4),dp(4),dp(8));
        upNextMenu.setContentDescription("Delivery queue options: continue after success, stop on error, clear the queue");
        upNextMenu.setOnClickListener(new View.OnClickListener(){public void onClick(View v){showQueueMenu();}});
        upNextHeader.addView(upNextMenu,new LinearLayout.LayoutParams(-2,-2));
        add(block,upNextHeader,0);
        pawDivider=new PawDividerView();
        LinearLayout.LayoutParams pawP=new LinearLayout.LayoutParams(dp(34),dp(22));pawP.gravity=Gravity.CENTER_HORIZONTAL;pawP.setMargins(0,dp(10),0,0);
        block.addView(pawDivider,pawP);
        queueSummary=body("Queue one or more films.");queueSummary.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(block,queueSummary,4);
        queueList=new LinearLayout(host);queueList.setOrientation(LinearLayout.VERTICAL);queueList.setContentDescription("Delivery queue is empty");add(block,queueList,10);

        // Batch controls live behind the ⋯ menu; the buttons remain the single wired executors.
        continueSuccess=button("Continue after success • on",false);continueSuccess.setEnabled(false);continueSuccess.setContentDescription("Continue to the next queued film after a successful delivery");
        stopOnError=button("Stop on error • on",false);stopOnError.setEnabled(false);stopOnError.setContentDescription("Pause the remaining batch after a delivery error");
        clearQueue=button("Clear delivery queue",false);clearQueue.setEnabled(false);clearQueue.setContentDescription("Delivery queue is empty");

        // Recent (collapsed by default): header · count; expand for the ledger + clear.
        recentHeader=text("Recent",12,GOLD);recentHeader.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));recentHeader.setLetterSpacing(.12f);recentHeader.setAllCaps(true);recentHeader.setPadding(0,dp(4),dp(12),dp(8));
        recentHeader.setContentDescription("Recent deliveries. Tap to expand");
        recentHeader.setOnClickListener(new View.OnClickListener(){public void onClick(View v){recentOpen=!recentOpen;recentBody.setVisibility(recentOpen?View.VISIBLE:View.GONE);recentHeader.setContentDescription("Recent deliveries. Tap to "+(recentOpen?"collapse":"expand"));logUiInteraction(recentOpen?"recent_expanded":"recent_collapsed");}});
        add(block,recentHeader,18);
        recentBody=new LinearLayout(host);recentBody.setOrientation(LinearLayout.VERTICAL);recentBody.setVisibility(View.GONE);
        historyText=body("No deliveries yet.");historyText.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(recentBody,historyText,2);
        clearHistory=button("Clear history",false);clearHistory.setVisibility(View.GONE);add(recentBody,clearHistory,10);
        add(block,recentBody,0);
        // The contextual retry chip stays visible even while Recent is collapsed (§2b item 4).
        retry=button("Retry the last interrupted delivery",false);retry.setVisibility(View.GONE);retry.setTextColor(EMBER);add(block,retry,10);

        queueThumbnailScrollListener=new ViewTreeObserver.OnScrollChangedListener(){public void onScrollChanged(){loadVisibleQueueThumbnails();}};hostScroll.getViewTreeObserver().addOnScrollChangedListener(queueThumbnailScrollListener);
        wireQueueListeners();
        return block;
    }

    /** Small drawn paw (one pad, three toes) — the single surviving cat wink (§2b item 3). */
    private final class PawDividerView extends View {
        private final android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        PawDividerView(){super(host);paint.setColor(FAINT);}
        @Override protected void onDraw(android.graphics.Canvas canvas){
            float w=getWidth(),h=getHeight();
            canvas.drawOval(new android.graphics.RectF(w*.30f,h*.42f,w*.70f,h*.95f),paint);
            canvas.drawCircle(w*.22f,h*.32f,w*.09f,paint);
            canvas.drawCircle(w*.50f,h*.20f,w*.09f,paint);
            canvas.drawCircle(w*.78f,h*.32f,w*.09f,paint);
        }
    }

    private void wireQueueListeners(){
        clearQueue.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service==null)return;final String snapshot=queueDestructiveSnapshot();int waiting=Math.max(0,service.getQueue().size()-1);String title=service.getStatus().active?"Clear waiting films?":"Clear delivery queue?",detail=service.getStatus().active?"Remove all "+waiting+" waiting film"+(waiting==1?"":"s")+"? The active delivery will continue.":"Remove every film from the queue?";confirmDestructiveAction(title,detail,"Clear",new Runnable(){public void run(){if(service==null)return;if(!snapshot.equals(queueDestructiveSnapshot())){Toast.makeText(host,"The delivery queue changed. Review it before clearing.",Toast.LENGTH_LONG).show();renderQueue();return;}service.clearQueue();renderQueue();if(!service.isQueuePersistenceHealthy())Toast.makeText(host,"Queue cleared for now, but restart state could not be saved",Toast.LENGTH_LONG).show();}});}});retry.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service==null)return;if(service.retryLastFailed()){TransferService.Job retried=service.getJob();showJob(retried);loadMediaMetadata(retried.uri,retried);}else Toast.makeText(host,service.getLastRetryFailureMessage(),Toast.LENGTH_LONG).show();}});clearHistory.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service==null)return;final String snapshot=historyDestructiveSnapshot();final int count=service.getHistory().size();confirmDestructiveAction("Clear delivery history?","Permanently remove "+count+" recent deliver"+(count==1?"y":"ies")+" and its retry shortcuts?","Clear history",new Runnable(){public void run(){if(service==null)return;if(!snapshot.equals(historyDestructiveSnapshot())){Toast.makeText(host,"Delivery history changed. Review it before clearing.",Toast.LENGTH_LONG).show();renderHistory();return;}boolean saved=service.clearHistory();renderHistory();Toast.makeText(host,saved?"History cleared":"The saved ledger could not be cleared; its entries were kept",saved?Toast.LENGTH_SHORT:Toast.LENGTH_LONG).show();}});}});        continueSuccess.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service!=null)service.setBatchContinueOnSuccess(!service.getBatchContinueOnSuccess());}});stopOnError.setOnClickListener(new View.OnClickListener(){public void onClick(View v){if(service!=null)service.setBatchStopOnError(!service.getBatchStopOnError());}});
    }

    /** The ⋯ menu (§2b item 3): batch toggles + clear, routed through the wired executors. */
    private void showQueueMenu(){
        if(activityDestroyed)return;
        boolean ready=service!=null,continueOn=ready&&service.getBatchContinueOnSuccess(),stopOn=ready&&service.getBatchStopOnError();
        final String[] options={
            "Continue after success • "+(continueOn?"on":"off"),
            "Stop on error • "+(stopOn?"on":"off"),
            clearQueue!=null&&clearQueue.isEnabled()?String.valueOf(clearQueue.getText()):"Clear delivery queue (empty)"};
        new AlertDialog.Builder(host).setTitle("Up next").setItems(options,new DialogInterface.OnClickListener(){public void onClick(DialogInterface dialog,int which){
            if(which==0&&continueSuccess.isEnabled())continueSuccess.performClick();
            else if(which==1&&stopOnError.isEnabled())stopOnError.performClick();
            else if(which==2&&clearQueue.isEnabled())clearQueue.performClick();
        }}).setNegativeButton("Close",null).show();
    }

    /** Empty target vs Selected card — one of the two is always on stage (never a blank sheet). */
    private void renderSendSurfaces(){
        if(sendRoot==null)return;
        boolean hasJob=metadataJob!=null||(service!=null&&service.getJob()!=null);
        sendHero.setVisibility(hasJob?View.GONE:View.VISIBLE);
        orShare.setVisibility(hasJob?View.GONE:View.VISIBLE);
        selectedCard.setVisibility(hasJob?View.VISIBLE:View.GONE);
    }

    /** 140 ms in-place fade between the primary action and the progress block (no layout jump). */
    private void setActionActive(boolean active){
        if(actionSwap==null||actionActive==active)return;
        actionActive=active;
        final View in=active?progressBlock:send,out=active?send:progressBlock;
        in.setAlpha(0f);in.setVisibility(View.VISIBLE);
        in.animate().alpha(1f).setDuration(140);
        out.animate().alpha(0f).setDuration(140).withEndAction(new Runnable(){public void run(){out.setVisibility(View.GONE);out.setAlpha(1f);}});
    }

    @Override public View onCreateView(){
        ScrollView scroll=new ScrollView(host);mainScroll=scroll;rootView=scroll;scroll.setFillViewport(true);scroll.setBackgroundColor(BLACK);scroll.setClipToPadding(false);
        LinearLayout root=new LinearLayout(host);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(20),dp(22),dp(20),dp(34));scroll.addView(root,new ScrollView.LayoutParams(-1,-2));

        // Vestigial after stage 5 (the Cast tab left the nav) — kept one revert away.
        openSend=button("Send a film",true);openSend.setContentDescription("Open the send sheet to deliver a video to the TV");add(root,openSend,0);
        openSend.setOnClickListener(new View.OnClickListener(){public void onClick(View v){logUiInteraction("open_send_sheet");host.showSendSheet();}});
        View openGap=new View(host);add(root,openGap,0);openGap.getLayoutParams().height=dp(16);

        TextView movedNote=body("Deliveries now live on the BeanHouse tab — Up next and Recent sit under the mirror.");add(root,movedNote,0);

        return scroll;
    }

    boolean handlesRequest(int requestCode){return requestCode==PICK_VIDEO;}

    @Override public void onDestroy(){activityDestroyed=true;metadataExecutor.shutdownNow();intakeExecutor.shutdownNow();if(mainScroll!=null&&queueThumbnailScrollListener!=null)try{ViewTreeObserver observer=mainScroll.getViewTreeObserver();if(observer.isAlive())observer.removeOnScrollChangedListener(queueThumbnailScrollListener);}catch(Exception ignored){}releaseQueueThumbnailRows();clearQueueThumbnailCache();}

    private void refresh(){if(service==null||rootView==null)return;renderSendSurfaces();onConnection(service.isTvConnected());TransferService.Job job=service.getJob();if(job!=null){showJob(job);loadMediaMetadata(job.uri,job);}TransferService.Status current=service.getStatus();if(current!=null)onStatus(current);renderQueue();renderHistory();}
    private void confirmDestructiveAction(String title,String detail,String confirmLabel,final Runnable action){if(activityDestroyed)return;new AlertDialog.Builder(host).setTitle(title).setMessage(detail+" This cannot be undone.").setNegativeButton("Keep",null).setPositiveButton(confirmLabel,new DialogInterface.OnClickListener(){public void onClick(DialogInterface dialog,int which){if(!activityDestroyed&&action!=null)action.run();}}).show();}
    private String queueDestructiveSnapshot(){if(service==null)return"service-unavailable";StringBuilder value=new StringBuilder(service.getStatus().active?"active":"idle");for(TransferService.QueueEntry entry:service.getQueue())value.append('|').append(entry.job.token);return value.toString();}
    private String historyDestructiveSnapshot(){if(service==null)return"service-unavailable";StringBuilder value=new StringBuilder();for(TransferService.HistoryEntry entry:service.getHistory()){value.append('|').append(entry.time).append(':').append(entry.size).append(':').append(entry.retryable);appendSnapshotField(value,entry.name);appendSnapshotField(value,entry.outcome);}return value.toString();}
    private void appendSnapshotField(StringBuilder target,String value){String safe=value==null?"":value;target.append(':').append(safe.length()).append(':').append(safe);}
    void onActivityResult(int requestCode,int resultCode,Intent data){if(resultCode!=android.app.Activity.RESULT_OK||data==null)return;if(requestCode==PICK_VIDEO){ArrayList<PendingSelection> selected=selectedUris(data);if(selected.size()>1)selectBatch(selected);else if(selected.size()==1)selectUri(selected.get(0).uri,selected.get(0).grantFlags);}}
    void consumeShareIntent(Intent intent){
        if(intent==null)return;
        String action=intent.getAction();
        if(!Intent.ACTION_SEND.equals(action)&&!Intent.ACTION_SEND_MULTIPLE.equals(action))return;
        ArrayList<PendingSelection> shared=new ArrayList<PendingSelection>();
        int flags=intent.getFlags();
        if(Intent.ACTION_SEND_MULTIPLE.equals(action))try{
            ArrayList<Uri> streams=intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if(streams!=null)for(Uri uri:streams)if(uri!=null&&!containsUri(shared,uri))shared.add(new PendingSelection(uri,flags));
        }catch(Exception error){LogStore.w("queue","shared_batch_unavailable",null,"Could not read shared video list: "+error.getClass().getSimpleName());}
        ClipData clip=intent.getClipData();
        if(clip!=null)for(int i=0;i<clip.getItemCount();i++){
            Uri uri=clip.getItemAt(i).getUri();
            if(uri!=null&&!containsUri(shared,uri))shared.add(new PendingSelection(uri,flags));
        }
        if(shared.isEmpty())try{
            Uri uri=(Uri)intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if(uri!=null)shared.add(new PendingSelection(uri,flags));
        }catch(Exception error){LogStore.w("queue","shared_video_unavailable",null,"Could not read shared video: "+error.getClass().getSimpleName());}
        if(!shared.isEmpty())selectBatch(shared);
        intent.setAction(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
    }
    private ArrayList<PendingSelection> selectedUris(Intent data){ArrayList<PendingSelection> result=new ArrayList<PendingSelection>();int flags=data.getFlags();ClipData clip=data.getClipData();if(clip!=null){for(int i=0;i<clip.getItemCount();i++){Uri uri=clip.getItemAt(i).getUri();if(uri!=null&&!containsUri(result,uri))result.add(new PendingSelection(uri,flags));}}if(result.isEmpty()&&data.getData()!=null)result.add(new PendingSelection(data.getData(),flags));return result;}
    private boolean containsUri(List<PendingSelection> values,Uri uri){for(PendingSelection value:values)if(uri.equals(value.uri))return true;return false;}
    private boolean persistRead(PendingSelection selected){return persistRead(selected,"queue");}
    private boolean persistRead(PendingSelection selected,String component){int takeFlags=selected.grantFlags&Intent.FLAG_GRANT_READ_URI_PERMISSION;if(takeFlags!=0)try{host.getContentResolver().takePersistableUriPermission(selected.uri,takeFlags);}catch(Exception error){LogStore.w(component,"permission_persist_failed",null,"uri="+selected.uri+" error="+error.getClass().getSimpleName());}boolean persisted=hasPersistedRead(selected.uri);LogStore.i(component,persisted?"permission_restore_safe":"permission_session_only",null,"uri="+selected.uri);return persisted;}
    private boolean hasPersistedRead(Uri uri){try{for(android.content.UriPermission permission:host.getContentResolver().getPersistedUriPermissions())if(permission.isReadPermission()&&permission.getUri().equals(uri))return true;}catch(Exception error){LogStore.w("queue","permission_check_failed",null,error.getClass().getSimpleName());}return false;}
    private TransferService.BatchInput describeSelection(PendingSelection selected){Uri uri=selected.uri;String name=null,mime=null;long size=-1;Cursor cursor=null;try{cursor=host.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null);if(cursor!=null&&cursor.moveToFirst()){int nameIndex=cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME),sizeIndex=cursor.getColumnIndex(OpenableColumns.SIZE);if(nameIndex>=0&&!cursor.isNull(nameIndex))name=cursor.getString(nameIndex);if(sizeIndex>=0&&!cursor.isNull(sizeIndex))size=cursor.getLong(sizeIndex);}}catch(Exception error){LogStore.w("queue","metadata_query_failed",null,"uri="+uri+" error="+error.getClass().getSimpleName());}finally{if(cursor!=null)cursor.close();}try{mime=host.getContentResolver().getType(uri);}catch(Exception error){LogStore.w("queue","mime_query_failed",null,"uri="+uri+" error="+error.getClass().getSimpleName());}if(name==null||name.trim().length()==0){name=uri.getLastPathSegment();if(name==null||name.trim().length()==0)name="Shared video";}if(!SupportedMediaTypes.supports(name,mime)){LogStore.w("queue","unsupported_selection_rejected",null,"name="+name+" mime="+String.valueOf(mime));return null;}boolean restoreSafe=persistRead(selected);if(size<=0)size=resolveSize(uri);return new TransferService.BatchInput(uri,name,size,restoreSafe);}
    private void queuePendingSelections(List<PendingSelection> selections){if(selections==null)return;int rejected=0;for(PendingSelection selected:selections){if(selected==null||selected.uri==null||containsUri(pendingBatch,selected.uri))continue;if(pendingBatch.size()>=BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS){rejected++;continue;}pendingBatch.add(selected);}pendingIntakeRejected+=rejected;if(rejected>0)LogStore.w("queue","pending_intake_bounded",null,"rejected="+rejected+" maximum="+BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS);}
    private void selectBatch(ArrayList<PendingSelection> selections){if(selections==null||selections.isEmpty())return;if(service==null){queuePendingSelections(selections);return;}final int inspected=BatchIntakePolicy.allowed(0,selections.size());final int intakeRejected=BatchIntakePolicy.rejected(0,selections.size())+pendingIntakeRejected;pendingIntakeRejected=0;final ArrayList<PendingSelection> chosen=new ArrayList<PendingSelection>(selections);try{intakeExecutor.execute(new Runnable(){public void run(){if(activityDestroyed)return;final ArrayList<TransferService.BatchInput> inputs=new ArrayList<TransferService.BatchInput>();for(int i=0;i<inspected;i++){TransferService.BatchInput input=describeSelection(chosen.get(i));if(input==null)continue;inputs.add(input);}if(intakeRejected>0)LogStore.w("queue","provider_intake_bounded",null,"rejected="+intakeRejected+" inspected="+inspected+" maximum="+BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS);host.runOnUiThread(new Runnable(){public void run(){if(!activityDestroyed)applyBatchIntake(inputs,intakeRejected);}});}});}catch(RejectedExecutionException closing){LogStore.w("queue","intake_skipped_shutdown",null,"Batch intake skipped because the screen is closing");}}
    private void applyBatchIntake(ArrayList<TransferService.BatchInput> inputs,int intakeRejected){if(service==null){LogStore.w("queue","intake_service_lost",null,"Inspected selections arrived after the service connection was lost");return;}if(inputs.isEmpty()){Toast.makeText(host,intakeRejected>0?"Inspected the first "+BatchIntakePolicy.MAX_PROVIDER_INSPECTIONS+" shared items; none were supported videos.":"Choose "+SupportedMediaTypes.userFacingList()+" video files.",Toast.LENGTH_LONG).show();return;}TransferService.Job first=service.beginBatch(inputs);int accepted=service.getLastBatchAcceptedCount(),capacityRejected=service.getLastBatchCapacityRejectedCount(),totalRejected=capacityRejected+intakeRejected;if(accepted<=0){renderQueue();Toast.makeText(host,totalRejected>0?"The delivery queue is limited to "+BatchInputPolicy.MAX_QUEUE_ITEMS+" films":"Those films are already in the delivery queue",totalRejected>0?Toast.LENGTH_LONG:Toast.LENGTH_SHORT).show();return;}boolean restoreSafe=service.isLastBatchRestoreSafe();if(first!=null){showJob(first);loadMediaMetadata(first.uri,first);renderQueue();String notice=UriAccessPolicy.selectionNotice(accepted,restoreSafe)+(totalRejected>0?" Work limit reached; "+totalRejected+" additional "+(totalRejected==1?"item was":"items were")+" not inspected or added.":"");Toast.makeText(host,notice,!restoreSafe||totalRejected>0?Toast.LENGTH_LONG:Toast.LENGTH_SHORT).show();}}
    private void selectUri(final Uri uri,int grantFlags){if(uri==null)return;if(service==null){queuePendingSelections(java.util.Collections.singletonList(new PendingSelection(uri,grantFlags)));return;}final PendingSelection selection=new PendingSelection(uri,grantFlags);try{intakeExecutor.execute(new Runnable(){public void run(){if(activityDestroyed)return;final TransferService.BatchInput input=describeSelection(selection);host.runOnUiThread(new Runnable(){public void run(){if(!activityDestroyed)applySingleIntake(uri,input);}});}});}catch(RejectedExecutionException closing){LogStore.w("queue","intake_skipped_shutdown",null,"Selection intake skipped because the screen is closing");}}
    private void applySingleIntake(Uri uri,TransferService.BatchInput input){if(service==null){LogStore.w("queue","intake_service_lost",null,"Inspected selection arrived after the service connection was lost");return;}if(input==null){Toast.makeText(host,"Choose an "+SupportedMediaTypes.userFacingList()+" video.",Toast.LENGTH_LONG).show();return;}TransferService.Job selected=service.setJob(input.uri,input.name,input.size,input.restoreSafe);showJob(selected);loadMediaMetadata(uri,selected);renderQueue();if(!selected.restoreSafe)Toast.makeText(host,UriAccessPolicy.selectionNotice(1,false),Toast.LENGTH_LONG).show();}
    private long resolveSize(Uri uri){AssetFileDescriptor descriptor=null;try{descriptor=host.getContentResolver().openAssetFileDescriptor(uri,"r");if(descriptor==null)return-1;long length=descriptor.getLength();if(length>=0)return length;return descriptor.getParcelFileDescriptor().getStatSize();}catch(Exception ignored){return-1;}finally{if(descriptor!=null)try{descriptor.close();}catch(Exception ignored){}}}

    private void showJob(TransferService.Job job){metadataJob=job;metadataReady=false;preflightWarning=false;compatibilityOutcome=MediaCompatibility.Outcome.UNKNOWN;preview.setImageDrawable(null);preview.setContentDescription("Loading artwork for "+job.name);fileName.setText(job.name);fileName.setContentDescription("Selected film: "+job.name);fileMeta.setText(container(job.name)+" · "+formatBytes(job.size)+" · inspecting tracks…");if(compatChip!=null){compatChip.setVisibility(View.VISIBLE);compatChip.setText("Checking…");compatChip.setTextColor(MUTED);compatChip.setBackground(rounded(SURFACE3,999,HAIRLINE));}renderSendSurfaces();preflight.setText(job.size>0?"Checking codecs and tracks…":"Playback check blocked: this file provider did not report a usable size.");preflight.setTextColor(job.size>0?MUTED:RED);choose.setText("Choose a different film");choose.setContentDescription("Choose a different video file from this phone");updateSendButton();}
    private String container(String name){String lower=name==null?"":name.toLowerCase(Locale.US);if(lower.endsWith(".mp4")||lower.endsWith(".m4v"))return"MP4";if(lower.endsWith(".mkv"))return"MKV";if(lower.endsWith(".mov"))return"MOV";if(lower.endsWith(".webm"))return"WebM";if(lower.endsWith(".m2ts"))return"M2TS";if(lower.endsWith(".ts"))return"TS";return"Unknown";}
    private static final class TrackInspection {final ArrayList<MediaCompatibility.Track> tracks;final boolean complete;TrackInspection(ArrayList<MediaCompatibility.Track> tracks,boolean complete){this.tracks=tracks;this.complete=complete;}}
    private TrackInspection inspectTracks(Uri uri,TransferService.Job selected){MediaExtractor extractor=new MediaExtractor();ArrayList<MediaCompatibility.Track> tracks=new ArrayList<MediaCompatibility.Track>();try{extractor.setDataSource(host,uri,null);for(int index=0;index<extractor.getTrackCount();index++){MediaFormat format=extractor.getTrackFormat(index);String mime=formatString(format,MediaFormat.KEY_MIME);if(mime.startsWith("video/")){tracks.add(MediaCompatibility.Track.video(mime,formatInt(format,MediaFormat.KEY_PROFILE),formatInt(format,MediaFormat.KEY_LEVEL),formatInt(format,MediaFormat.KEY_WIDTH),formatInt(format,MediaFormat.KEY_HEIGHT),formatNumber(format,MediaFormat.KEY_FRAME_RATE),formatLong(format,MediaFormat.KEY_BIT_RATE)));}else if(mime.startsWith("audio/")){int profile=formatInt(format,MediaFormat.KEY_PROFILE);if(profile<0)profile=formatInt(format,MediaFormat.KEY_AAC_PROFILE);tracks.add(MediaCompatibility.Track.audio(mime,profile,formatLong(format,MediaFormat.KEY_BIT_RATE),formatInt(format,MediaFormat.KEY_CHANNEL_COUNT),formatInt(format,MediaFormat.KEY_SAMPLE_RATE)));}}StringBuilder report=new StringBuilder();for(MediaCompatibility.Track track:tracks){if(report.length()>0)report.append(" | ");report.append(track.kind).append(": ").append(track.technicalDescription());}LogStore.i("media","tracks_inspected",selected.token,"tracks="+tracks.size()+" "+report);return new TrackInspection(tracks,true);}catch(Exception error){LogStore.e("media","track_inspection_failed",selected.token,"Could not inspect all media tracks for "+selected.name,error);return new TrackInspection(tracks,false);}finally{try{extractor.release();}catch(Exception ignored){}}}
    private String formatString(MediaFormat format,String key){try{return format.containsKey(key)?format.getString(key):"";}catch(Exception ignored){return"";}}
    private int formatInt(MediaFormat format,String key){try{return format.containsKey(key)?format.getInteger(key):-1;}catch(Exception ignored){try{return Math.round(format.getFloat(key));}catch(Exception ignoredAgain){return-1;}}}
    private long formatLong(MediaFormat format,String key){try{return format.containsKey(key)?format.getLong(key):-1;}catch(Exception ignored){try{return format.getInteger(key);}catch(Exception ignoredAgain){return-1;}}}
    private double formatNumber(MediaFormat format,String key){try{return format.containsKey(key)?format.getFloat(key):-1;}catch(Exception ignored){try{return format.getInteger(key);}catch(Exception ignoredAgain){return-1;}}}
    private void loadMediaMetadata(final Uri uri,final TransferService.Job selected){
        try{metadataExecutor.execute(new Runnable(){public void run(){
            if(activityDestroyed||metadataJob!=selected)return;
            final TrackInspection inspection=inspectTracks(uri,selected);if(activityDestroyed||metadataJob!=selected)return;
            MediaMetadataRetriever retriever=new MediaMetadataRetriever();Bitmap frame=null;String mime=null,width=null,height=null,durationValue=null,rotation=null;boolean inspected=false;
            try{mime=host.getContentResolver().getType(uri);}catch(Exception error){LogStore.w("media","provider_mime_unavailable",selected.token,"Could not read provider MIME for "+selected.name+": "+error);}
            try{
                retriever.setDataSource(host,uri);String extracted=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE);if(extracted!=null&&extracted.trim().length()>0)mime=extracted;width=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);height=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);durationValue=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);rotation=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);long frameTime=1000000;if(durationValue!=null)try{frameTime=Math.min(frameTime,Math.max(0,Long.parseLong(durationValue)*500));}catch(Exception error){LogStore.w("media","duration_parse_failed",selected.token,"Could not parse duration for "+selected.name+": "+durationValue);}
                int[] target=QueueThumbnailPolicy.boundedDimensions(parsePositive(width),parsePositive(height),960,540);if(Build.VERSION.SDK_INT>=27)try{java.lang.reflect.Method scaled=MediaMetadataRetriever.class.getMethod("getScaledFrameAtTime",long.class,int.class,int.class,int.class);frame=(Bitmap)scaled.invoke(retriever,frameTime,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,target[0],target[1]);}catch(Exception ignored){}if(frame==null)frame=retriever.getFrameAtTime(frameTime,MediaMetadataRetriever.OPTION_CLOSEST_SYNC);inspected=true;LogStore.i("media","metadata_fallback_inspected",selected.token,"mime="+mime+" width="+width+" height="+height+" duration="+durationValue);
            }catch(OutOfMemoryError error){if(frame!=null&&!frame.isRecycled())frame.recycle();frame=null;LogStore.e("media","metadata_frame_memory_failed",selected.token,"Bounded selected-film artwork decode ran out of memory; continuing without artwork",error);}
            catch(Exception error){LogStore.e("media","metadata_fallback_failed",selected.token,"Could not read fallback metadata for "+selected.name,error);}
            finally{try{retriever.release();}catch(Exception error){LogStore.w("media","metadata_release_failed",selected.token,String.valueOf(error));}}
            if(frame!=null)try{int[] bounded=QueueThumbnailPolicy.boundedDimensions(frame.getWidth(),frame.getHeight(),960,540);if(frame.getWidth()!=bounded[0]||frame.getHeight()!=bounded[1]){Bitmap scaled=Bitmap.createScaledBitmap(frame,bounded[0],bounded[1],true);if(scaled!=frame){frame.recycle();frame=scaled;}}}catch(OutOfMemoryError error){if(!frame.isRecycled())frame.recycle();frame=null;LogStore.e("media","metadata_frame_scale_failed",selected.token,"Selected-film artwork scaling ran out of memory; continuing without artwork",error);}
            final Bitmap thumbnail=frame;final String finalMime=mime;final String finalWidth=width,finalHeight=height,finalDuration=durationValue,finalRotation=rotation;final boolean fallbackInspected=inspected;host.runOnUiThread(new Runnable(){public void run(){if(service==null||service.getJob()!=selected||metadataJob!=selected){if(thumbnail!=null)thumbnail.recycle();return;}applyMediaMetadata(selected,thumbnail,finalMime,finalWidth,finalHeight,finalDuration,finalRotation,fallbackInspected,inspection);}});
        }});}catch(RejectedExecutionException error){LogStore.w("media","metadata_task_rejected",selected.token,"Activity is closing; selected-film metadata task was not started");}
    }
    private void applyMediaMetadata(TransferService.Job selected,Bitmap thumbnail,String mime,String width,String height,String durationValue,String rotation,boolean fallbackInspected,TrackInspection inspection){String kind=container(selected.name);int w=parsePositive(width),h=parsePositive(height),degrees=parsePositive(rotation);if((degrees==90||degrees==270)&&w>0&&h>0){int swap=w;w=h;h=swap;}long duration=parseLong(durationValue,-1);StringBuilder details=new StringBuilder(kind).append(" container • ").append(duration>=0?durationLabel(duration):"duration unknown").append(" • ").append(formatBytes(selected.size));if(mime!=null&&mime.trim().length()>0)details.append(" • ").append(mime);int video=0,audio=0;for(MediaCompatibility.Track track:inspection.tracks){if(MediaCompatibility.Track.VIDEO.equals(track.kind))details.append("\nVideo ").append(++video);else details.append("\nAudio ").append(++audio);details.append(" • ").append(track.technicalDescription());}if(inspection.tracks.isEmpty())details.append("\nTrack details unavailable");if(video==0&&fallbackInspected&&w>0&&h>0)details.append(" • fallback picture ").append(w).append("×").append(h);fileMeta.setText(kind+(duration>=0?" · "+durationLabel(duration):"")+" · "+formatBytes(selected.size));fileMeta.setContentDescription("Film details: "+details);if(thumbnail!=null){preview.setImageBitmap(thumbnail);preview.setContentDescription("Artwork frame from "+selected.name);}else preview.setContentDescription("Artwork frame unavailable for "+selected.name);MediaCompatibility.Result result=MediaCompatibility.evaluate(kind,inspection.complete,inspection.tracks);compatibilityOutcome=selected.size>0?result.outcome:MediaCompatibility.Outcome.UNSUPPORTED;preflightWarning=compatibilityOutcome!=MediaCompatibility.Outcome.DIRECT_PLAY;String reason=selected.size>0?result.reasonSummary():"The file size is unavailable, so a seekable transfer cannot be created.";String summary=compatibilityOutcome.label+" — "+reason;if(preflightWarning&&selected.size>0)summary+=" Prepare & deliver makes a TV-friendly copy; the original is untouched.";metadataReady=true;preflight.setText(summary);preflight.setTextColor(compatibilityColor(compatibilityOutcome));preflight.setContentDescription(summary);if(compatChip!=null){compatChip.setVisibility(View.VISIBLE);compatChip.setText(compatChipLabel(compatibilityOutcome));int chipColor=compatibilityColor(compatibilityOutcome);compatChip.setTextColor(chipColor);compatChip.setBackground(rounded(SURFACE3,999,chipColor));compatChip.setContentDescription("Compatibility: "+compatChipLabel(compatibilityOutcome));}if(service!=null)service.updateQueueCompatibility(selected.token,compatibilityOutcome.label,preflightWarning);LogStore.i("media","compatibility_classified",selected.token,"outcome="+compatibilityOutcome.label+" container="+kind+" tracks="+inspection.tracks.size()+" reasons="+reason);updateSendButton();renderQueue();}
    /** Blueprint chip vocabulary: Direct play GREEN · Prepare needed GOLD · Unsupported RED. */
    private String compatChipLabel(MediaCompatibility.Outcome outcome){if(outcome==MediaCompatibility.Outcome.DIRECT_PLAY)return"Direct play";if(outcome==MediaCompatibility.Outcome.UNSUPPORTED)return"Unsupported";return"Prepare needed";}
    private int compatibilityColor(MediaCompatibility.Outcome outcome){if(outcome==MediaCompatibility.Outcome.DIRECT_PLAY)return GREEN;if(outcome==MediaCompatibility.Outcome.UNSUPPORTED)return RED;return GOLD;}
    private int parsePositive(String value){try{return Math.max(0,Integer.parseInt(value));}catch(Exception ignored){return 0;}}
    private long parseLong(String value,long fallback){try{return Long.parseLong(value);}catch(Exception ignored){return fallback;}}
    private String durationLabel(long milliseconds){long total=Math.max(0,milliseconds/1000),hours=total/3600,minutes=(total%3600)/60,seconds=total%60;return(hours>0?hours+":"+(minutes<10?"0":""):"")+minutes+":"+(seconds<10?"0":"")+seconds;}
    private boolean canSend(){return service!=null&&service.isTvConnected()&&service.isHttpHealthy()&&service.isServingRouteReady()&&service.getJob()!=null&&service.getJob().size>0&&metadataReady&&!service.getStatus().active;}
    private String formatBytes(long bytes){if(bytes<0)return"size unknown";if(bytes<1024)return bytes+" B";if(bytes<1048576)return String.format(Locale.US,"%.1f KB",bytes/1024.0);if(bytes<1073741824L)return String.format(Locale.US,"%.1f MB",bytes/1048576.0);return String.format(Locale.US,"%.2f GB",bytes/1073741824.0);}

    private void renderQueue(){
        if(queueList==null)return;updateBatchPolicyControls();List<TransferService.QueueEntry> entries=service==null?new ArrayList<TransferService.QueueEntry>():service.getQueue();pruneQueueThumbnailCache(entries);HashSet<String> valid=new HashSet<String>();for(TransferService.QueueEntry entry:entries)valid.add(entry.job.token);Iterator<Map.Entry<String,QueueRow>> existing=queueRows.entrySet().iterator();while(existing.hasNext()){Map.Entry<String,QueueRow> item=existing.next();if(valid.contains(item.getKey()))continue;queueList.removeView(item.getValue().root);releaseQueueThumbnailRow(item.getKey());existing.remove();}
        boolean persistenceHealthy=service==null||service.isQueuePersistenceHealthy();if(pawDivider!=null)pawDivider.setVisibility(entries.isEmpty()&&persistenceHealthy?View.VISIBLE:View.GONE);if(entries.isEmpty()){String empty=persistenceHealthy?"The house is quiet.":"The queue is empty for this session, but restart state could not be saved and old items may return after restart.";queueSummary.setGravity(persistenceHealthy?Gravity.CENTER_HORIZONTAL:Gravity.NO_GRAVITY);queueSummary.setText(empty);queueSummary.setContentDescription(empty);queueList.setContentDescription("Delivery queue is empty");clearQueue.setEnabled(false);clearQueue.setContentDescription("Delivery queue is empty");return;}
        queueSummary.setGravity(Gravity.NO_GRAVITY);
        int waiting=Math.max(0,entries.size()-1);boolean restoreSafe=service!=null&&service.isQueueRestoreSafe();String summary=UriAccessPolicy.queueSummary(entries.size(),waiting,restoreSafe)+(persistenceHealthy?"":" Restart state could not be saved; review the queue after restart.");queueSummary.setText(summary);queueSummary.setContentDescription(entries.size()+" films in the delivery queue, "+waiting+" waiting after the current film, "+(restoreSafe?"all file grants are saved":"contains session-only shared access")+(persistenceHealthy?", queue state saved for restart":", queue restart state could not be saved"));StringBuilder spoken=new StringBuilder();
        for(int i=0;i<entries.size();i++){TransferService.QueueEntry entry=entries.get(i);QueueRow row=queueRows.get(entry.job.token);if(row!=null&&QueueRowUpdatePolicy.requiresRecreate(row.current,entry.current)){queueList.removeView(row.root);releaseQueueThumbnailRow(entry.job.token);queueRows.remove(entry.job.token);row=null;}if(row==null){row=createQueueRow(entry);queueRows.put(entry.job.token,row);}int position=queueList.indexOfChild(row.root);if(position<0){LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.setMargins(0,dp(i==0?0:8),0,0);queueList.addView(row.root,i,params);}else if(position!=i){queueList.removeView(row.root);queueList.addView(row.root,i);}updateQueueRow(row,entry,i);String state=queueState(entry);if(spoken.length()>0)spoken.append(". ");spoken.append("Position ").append(i+1).append(", ").append(entry.job.name).append(", ").append(state);}
        queueList.setContentDescription("Delivery queue. "+spoken);boolean active=service!=null&&service.getStatus().active;clearQueue.setEnabled(!entries.isEmpty()&&(!active||entries.size()>1));clearQueue.setText(active?"Clear waiting films":"Clear delivery queue");clearQueue.setContentDescription(active?entries.size()>1?"Remove all waiting films but keep the active delivery":"No waiting films can be cleared during the active delivery":"Remove all films from the delivery queue");queueList.post(new Runnable(){public void run(){loadVisibleQueueThumbnails();}});
    }
    private QueueRow createQueueRow(final TransferService.QueueEntry entry){
        // Compact row (§2b item 3): 44dp thumb · title + stage · reorder ↑↓ · remove ✕.
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(dp(10),dp(8),dp(6),dp(8));row.setBackground(rounded(SURFACE2,14,entry.current?EMBER_DEEP:HAIRLINE));
        if(!entry.current){ImageView thumbnail=queueThumbnailView(entry.job);LinearLayout.LayoutParams tP=new LinearLayout.LayoutParams(dp(78),dp(44));tP.setMargins(0,0,dp(10),0);row.addView(thumbnail,tP);}
        LinearLayout column=new LinearLayout(host);column.setOrientation(LinearLayout.VERTICAL);
        TextView title=text("",15,TEXT);title.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));title.setSingleLine(true);title.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);column.addView(title);
        TextView detail=text("",12,MUTED);detail.setSingleLine(true);add(column,detail,2);
        row.addView(column,new LinearLayout.LayoutParams(0,-2,1));
        final String token=entry.job.token;
        Button up=queueRowControl("↑"),down=queueRowControl("↓"),remove=queueRowControl("✕");
        up.setOnClickListener(new View.OnClickListener(){public void onClick(View v){moveQueueItemWithFocus(token,-1,v);}});
        down.setOnClickListener(new View.OnClickListener(){public void onClick(View v){moveQueueItemWithFocus(token,1,v);}});
        remove.setOnClickListener(new View.OnClickListener(){public void onClick(View v){removeQueueItemWithFocus(token);}});
        row.addView(up,new LinearLayout.LayoutParams(dp(40),dp(44)));
        row.addView(down,new LinearLayout.LayoutParams(dp(40),dp(44)));
        row.addView(remove,new LinearLayout.LayoutParams(dp(40),dp(44)));
        return new QueueRow(token,row,title,detail,up,down,remove,entry.current);
    }
    private Button queueRowControl(String glyph){Button control=new Button(host);control.setText(glyph);control.setAllCaps(false);control.setTextSize(15);control.setTextColor(MUTED);control.setBackgroundColor(Color.TRANSPARENT);control.setMinWidth(0);control.setMinimumWidth(0);control.setMinHeight(0);control.setMinimumHeight(0);control.setPadding(0,0,0,0);return control;}
    private void moveQueueItemWithFocus(final String token,int delta,final View control){if(service==null)return;if(service.moveQueueItem(token,delta))queueList.post(new Runnable(){public void run(){QueueRow row=queueRows.get(token);View target=row==null?control:control==row.up?row.up:control==row.down?row.down:row.remove;if(target!=null&&target.isShown())target.requestFocus();}});}
    private void removeQueueItemWithFocus(String token){if(service==null)return;List<TransferService.QueueEntry> before=service.getQueue();int index=-1;for(int i=0;i<before.size();i++)if(token.equals(before.get(i).job.token)){index=i;break;}String nextToken=null;if(index>=0&&before.size()>1)nextToken=before.get(index+1<before.size()?index+1:index-1).job.token;if(!service.removeQueueItem(token))return;final String focusToken=nextToken;queueList.post(new Runnable(){public void run(){QueueRow next=focusToken==null?null:queueRows.get(focusToken);View target=next!=null&&next.remove.isEnabled()?next.remove:clearQueue.isEnabled()?clearQueue:choose;if(target!=null)target.requestFocus();}});}
    private String queueState(TransferService.QueueEntry entry){return entry.stage+" • "+entry.compatibility+(entry.progress>0?" • "+entry.progress+"%":"");}
    private void updateQueueRow(QueueRow row,TransferService.QueueEntry entry,int index){String title=(index+1)+". "+entry.job.name,state=queueState(entry);if(QueueRowUpdatePolicy.textChanged(String.valueOf(row.title.getText()),title))row.title.setText(title);if(QueueRowUpdatePolicy.textChanged(String.valueOf(row.detail.getText()),state))row.detail.setText(state);row.up.setEnabled(entry.canMoveUp);row.down.setEnabled(entry.canMoveDown);row.remove.setEnabled(entry.removable);row.up.setContentDescription(entry.canMoveUp?"Move "+entry.job.name+" earlier in the waiting queue":"Cannot move "+entry.job.name+" earlier");row.down.setContentDescription(entry.canMoveDown?"Move "+entry.job.name+" later in the waiting queue":"Cannot move "+entry.job.name+" later");row.remove.setContentDescription(entry.removable?"Remove "+entry.job.name+" from the delivery queue":"Cannot remove the active delivery");}
    private void releaseQueueThumbnailRow(String token){ImageView view=queueThumbnailViews.remove(token);if(view!=null)view.setImageDrawable(null);queueThumbnailJobs.remove(token);queueThumbnailAttached.remove(token);}
    private void updateBatchPolicyControls(){boolean ready=service!=null,continueOn=ready&&service.getBatchContinueOnSuccess(),stopOn=ready&&service.getBatchStopOnError();continueSuccess.setEnabled(ready);stopOnError.setEnabled(ready);continueSuccess.setText("Continue after success • "+(continueOn?"on":"off"));stopOnError.setText("Stop on error • "+(stopOn?"on":"off"));continueSuccess.setContentDescription((continueOn?"Enabled. ":"Disabled. ")+"Continue to the next queued film after a successful delivery");stopOnError.setContentDescription((stopOn?"Enabled. ":"Disabled. ")+"Pause the remaining batch after a delivery error");}
    private ImageView queueThumbnailView(TransferService.Job job){ImageView view=new ImageView(host);view.setTag(job.token);view.setBackground(rounded(SURFACE1,12,HAIRLINE));view.setPadding(dp(10),dp(10),dp(10),dp(10));queueThumbnailViews.put(job.token,view);queueThumbnailJobs.put(job.token,job);setQueueThumbnailPlaceholder(view,job,false);return view;}
    private void setQueueThumbnailPlaceholder(ImageView view,TransferService.Job job,boolean failed){if(view==null)return;queueThumbnailAttached.remove(job.token);view.setPadding(dp(10),dp(10),dp(10),dp(10));view.setScaleType(ImageView.ScaleType.CENTER_INSIDE);view.setImageResource(R.drawable.icon);view.setAlpha(failed?.22f:.34f);view.setContentDescription(failed?"Artwork unavailable for queued film "+job.name:"Artwork placeholder for queued film "+job.name);}
    private boolean queueThumbnailVisible(ImageView view){if(view==null||mainScroll==null||!view.isShown())return false;Rect viewport=new Rect(),bounds=new Rect();return mainScroll.getGlobalVisibleRect(viewport)&&view.getGlobalVisibleRect(bounds)&&Rect.intersects(viewport,bounds);}
    private void loadVisibleQueueThumbnails(){if(activityDestroyed||mainScroll==null)return;for(Map.Entry<String,ImageView> row:queueThumbnailViews.entrySet()){String token=row.getKey();ImageView view=row.getValue();TransferService.Job job=queueThumbnailJobs.get(token);if(job==null)continue;boolean visible=queueThumbnailVisible(view);if(!visible){if(queueThumbnailAttached.contains(token))setQueueThumbnailPlaceholder(view,job,false);continue;}Bitmap cached=queueThumbnailCache.get(token);if(cached!=null&&!cached.isRecycled()){if(!queueThumbnailAttached.contains(token)){view.setPadding(0,0,0,0);view.setScaleType(ImageView.ScaleType.CENTER_CROP);view.setImageBitmap(cached);view.setAlpha(1f);view.setContentDescription("Artwork frame for queued film "+job.name);queueThumbnailAttached.add(token);}continue;}boolean failed=queueThumbnailFailures.contains(token),loading=queueThumbnailLoading.contains(token);if(failed){setQueueThumbnailPlaceholder(view,job,true);continue;}if(QueueThumbnailPolicy.shouldLoad(true,false,loading,false,activeQueueThumbnailLoads))startQueueThumbnailLoad(job);}trimQueueThumbnailCache();}
    private void startQueueThumbnailLoad(final TransferService.Job job){queueThumbnailLoading.add(job.token);activeQueueThumbnailLoads++;final int maxWidth=Math.min(dp(320),480),maxHeight=Math.min(dp(180),270);new Thread(new Runnable(){public void run(){Bitmap decoded=null;String failure=null;try{decoded=createQueueThumbnail(job.uri,maxWidth,maxHeight);}catch(SecurityException error){failure="permission";LogStore.w("queue","thumbnail_permission_unavailable",job.token,"Persisted read access is unavailable for "+job.name);}catch(OutOfMemoryError error){failure="memory";LogStore.e("queue","thumbnail_memory_failed",job.token,"Bounded queue thumbnail decode ran out of memory",error);}catch(Exception error){failure="decode";LogStore.w("queue","thumbnail_unavailable",job.token,"Could not decode queued artwork for "+job.name+": "+error.getClass().getSimpleName());}final Bitmap result=decoded;final String failed=failure;host.runOnUiThread(new Runnable(){public void run(){activeQueueThumbnailLoads=Math.max(0,activeQueueThumbnailLoads-1);queueThumbnailLoading.remove(job.token);ImageView current=queueThumbnailViews.get(job.token);String currentToken=current==null?null:String.valueOf(current.getTag());if(result!=null&&QueueThumbnailPolicy.acceptsResult(job.token,currentToken,!activityDestroyed)){Bitmap existing=queueThumbnailCache.get(job.token);if(existing==null||existing.isRecycled()){queueThumbnailCache.put(job.token,result);LogStore.i("queue","thumbnail_ready",job.token,"bounded="+result.getWidth()+"x"+result.getHeight());}else recycleQueueBitmap(result);}else if(result!=null)recycleQueueBitmap(result);if(failed!=null&&QueueThumbnailPolicy.acceptsResult(job.token,currentToken,!activityDestroyed)){queueThumbnailFailures.add(job.token);TransferService.Job currentJob=queueThumbnailJobs.get(job.token);if(currentJob!=null)setQueueThumbnailPlaceholder(current,currentJob,true);}loadVisibleQueueThumbnails();}});}},"BeamQueueThumbnail").start();}
    private Bitmap createQueueThumbnail(Uri uri,int maxWidth,int maxHeight)throws Exception{MediaMetadataRetriever retriever=new MediaMetadataRetriever();Bitmap frame=null;try{retriever.setDataSource(host,uri);int width=parsePositive(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)),height=parsePositive(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));int[] target=QueueThumbnailPolicy.boundedDimensions(width,height,maxWidth,maxHeight);if(Build.VERSION.SDK_INT>=27)try{java.lang.reflect.Method scaled=MediaMetadataRetriever.class.getMethod("getScaledFrameAtTime",long.class,int.class,int.class,int.class);frame=(Bitmap)scaled.invoke(retriever,1000000L,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,target[0],target[1]);}catch(Exception ignored){}if(frame==null)frame=retriever.getFrameAtTime(1000000L,MediaMetadataRetriever.OPTION_CLOSEST_SYNC);if(frame==null)throw new java.io.IOException("No video frame available");int[] bounded=QueueThumbnailPolicy.boundedDimensions(frame.getWidth(),frame.getHeight(),maxWidth,maxHeight);if(frame.getWidth()!=bounded[0]||frame.getHeight()!=bounded[1]){Bitmap resized=Bitmap.createScaledBitmap(frame,bounded[0],bounded[1],true);if(resized!=frame){frame.recycle();frame=resized;}}return frame;}catch(Exception error){if(frame!=null&&!frame.isRecycled())frame.recycle();throw error;}catch(OutOfMemoryError error){if(frame!=null&&!frame.isRecycled())frame.recycle();throw error;}finally{try{retriever.release();}catch(Exception ignored){}}}
    private void releaseQueueThumbnailRows(){for(ImageView view:queueThumbnailViews.values())view.setImageDrawable(null);queueThumbnailViews.clear();queueThumbnailJobs.clear();queueThumbnailAttached.clear();queueRows.clear();}
    private void pruneQueueThumbnailCache(List<TransferService.QueueEntry> entries){HashSet<String> valid=new HashSet<String>();for(TransferService.QueueEntry entry:entries)if(!entry.current)valid.add(entry.job.token);Iterator<Map.Entry<String,Bitmap>> iterator=queueThumbnailCache.entrySet().iterator();while(iterator.hasNext()){Map.Entry<String,Bitmap> item=iterator.next();if(!valid.contains(item.getKey())){Bitmap bitmap=item.getValue();iterator.remove();recycleQueueBitmap(bitmap);}}queueThumbnailFailures.retainAll(valid);}
    private void trimQueueThumbnailCache(){if(queueThumbnailCache.size()<=QueueThumbnailPolicy.MAX_CACHE_ITEMS)return;Iterator<Map.Entry<String,Bitmap>> iterator=queueThumbnailCache.entrySet().iterator();while(queueThumbnailCache.size()>QueueThumbnailPolicy.MAX_CACHE_ITEMS&&iterator.hasNext()){Map.Entry<String,Bitmap> item=iterator.next();if(queueThumbnailAttached.contains(item.getKey()))continue;Bitmap bitmap=item.getValue();iterator.remove();recycleQueueBitmap(bitmap);}}
    private void clearQueueThumbnailCache(){for(Bitmap bitmap:queueThumbnailCache.values())recycleQueueBitmap(bitmap);queueThumbnailCache.clear();queueThumbnailFailures.clear();queueThumbnailAttached.clear();}
    private void recycleQueueBitmap(Bitmap bitmap){if(bitmap!=null&&!bitmap.isRecycled())bitmap.recycle();}

    private void updateSendButton(){if(send==null)return;TransferService.Status current=service==null?null:service.getStatus();TransferService.Job job=service==null?null:service.getJob();boolean active=current!=null&&current.active,routeReady=service!=null&&service.isServingRouteReady();tryOriginal.setVisibility(preflightWarning&&metadataReady?View.VISIBLE:View.GONE);tryOriginal.setEnabled(preflightWarning&&metadataReady&&!active&&service!=null&&service.isTvConnected()&&service.isHttpHealthy()&&routeReady);if(active){boolean queued=current.message.toLowerCase(Locale.US).startsWith("queued"),preparingJob=service!=null&&service.isPreparing();send.setText(preparingJob?"Preparing a TV-friendly copy…":queued?"Waiting in the TV queue":current.received==0?"Preparing…":"Delivering…");send.setContentDescription(preparingJob?current.message+". Use Cancel delivery to stop preparation":queued?current.message+". Use Cancel delivery to leave the queue":"Delivery in progress. Use Cancel delivery to stop it");send.setEnabled(false);}else if(job==null){send.setText("Choose a film first");send.setContentDescription("Delivery unavailable. Choose a film first");send.setEnabled(false);}else if(job.size<=0){send.setText("Film size unavailable");send.setContentDescription("Delivery unavailable because the film size is unknown");send.setEnabled(false);}else if(!metadataReady){send.setText("Checking tracks…");send.setContentDescription("Delivery unavailable while codecs and playback details are checked");send.setEnabled(false);}else if(service==null||!service.isTvConnected()){send.setText("Waiting for the TV");send.setContentDescription("Delivery unavailable until the TV reconnects");send.setEnabled(false);}else if(!routeReady){send.setText("Waiting for an IPv4 serving route");send.setContentDescription("Delivery unavailable until this phone has an active IPv4 serving route");send.setEnabled(false);}else if(!service.isHttpHealthy()){send.setText("Restarting the phone serving link…");send.setContentDescription("Delivery unavailable while the phone serving link restarts automatically");send.setEnabled(false);}else{boolean retryCurrent=current!=null&&current.message.toLowerCase(Locale.US).contains("retry");String outcome=compatibilityOutcome.label;send.setText(preflightWarning?(retryCurrent?"Retry preparation":"Prepare & deliver"):(retryCurrent?"Retry this delivery":"Deliver"));send.setContentDescription(preflightWarning?"Make and verify a TV-friendly copy for the "+outcome+" result, then deliver it automatically":"Deliver the direct-play film to the TV");send.setEnabled(canSend());}}
    public void onConnection(final boolean connected){host.runOnUiThread(new Runnable(){public void run(){if(rootView==null||connection==null)return;connection.setText(connected?"● Connected · BeanHouse TV":"◐ Waiting for the TV");connection.setTextColor(connected?GREEN:GOLD);connection.setContentDescription(connected?"Connected to BeanHouse TV":"Waiting for BeanHouse TV");updateSendButton();renderQueue();renderHistory();}});}
    public void onQueueChanged(){host.runOnUiThread(new Runnable(){public void run(){if(service==null||rootView==null)return;TransferService.Job current=service.getJob();if(current!=null&&current!=metadataJob){showJob(current);loadMediaMetadata(current.uri,current);}else if(current==null&&metadataJob!=null){metadataJob=null;metadataReady=false;fileName.setText("No film selected");fileMeta.setText("Format, duration and size appear here.");preflight.setText("Compatibility appears after you choose a film.");preview.setImageDrawable(null);if(compatChip!=null)compatChip.setVisibility(View.GONE);}renderSendSurfaces();renderQueue();updateSendButton();}});}
    private void renderHistory(){
        if(service==null||historyText==null)return;List<TransferService.HistoryEntry> entries=service.getHistory();
        if(entries.isEmpty()){if(recentHeader!=null)recentHeader.setText("Recent");String empty="No deliveries yet.";if(!empty.contentEquals(historyText.getText()))historyText.setText(empty);historyText.setContentDescription("No recent deliveries");retry.setVisibility(View.GONE);clearHistory.setVisibility(View.GONE);return;}
        if(recentHeader!=null)recentHeader.setText("Recent · "+entries.size());
        clearHistory.setVisibility(View.VISIBLE);clearHistory.setEnabled(!service.getStatus().active);clearHistory.setContentDescription("Clear all "+entries.size()+" recent deliveries");
        StringBuilder summary=new StringBuilder(),spoken=new StringBuilder();DateFormat timeFormat=DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT);int shown=entries.size();
        for(int i=0;i<shown;i++){TransferService.HistoryEntry entry=entries.get(i);String time=entry.time>0?timeFormat.format(new Date(entry.time)):"time unknown";if(i>0){summary.append("\n\n");spoken.append(". ");}summary.append(entry.name).append("\n").append(entry.outcome).append(" • ").append(time);spoken.append(entry.name).append(", ").append(entry.outcome).append(", ").append(time);}
        TransferService.HistoryEntry failedEntry=null,unavailableEntry=null;for(TransferService.HistoryEntry entry:entries){String lower=entry.outcome.toLowerCase(Locale.US);if(lower.startsWith("failed")||lower.startsWith("canceled")){if(entry.retryable){failedEntry=entry;break;}if(unavailableEntry==null)unavailableEntry=entry;}}if(failedEntry==null)failedEntry=unavailableEntry;
        String rendered=summary.toString();if(!rendered.contentEquals(historyText.getText()))historyText.setText(rendered);historyText.setContentDescription("Recent deliveries. "+spoken);
        if(failedEntry!=null){boolean available=failedEntry.retryable&&service.isTvConnected()&&!service.getStatus().active;retry.setVisibility(View.VISIBLE);retry.setText((failedEntry.retryable?"Review and retry • ":"Retry unavailable • ")+ellipsizeName(failedEntry.name));retry.setEnabled(available);retry.setContentDescription(available?"Review playback compatibility again before retrying "+failedEntry.name:failedEntry.retryable?"Retry unavailable until BeanHouse TV reconnects: "+failedEntry.name:"Retry unavailable because file access expired. Choose the film again: "+failedEntry.name);}else retry.setVisibility(View.GONE);
    }
    private String ellipsizeName(String name){if(name==null)return"failed transfer";return name.length()>28?name.substring(0,25)+"…":name;}
    public void onStatus(final TransferService.Status current){host.runOnUiThread(new Runnable(){public void run(){
        if(service==null||service.getStatus()!=current||rootView==null){LogStore.i("ui","stale_status_ignored",null,"Skipped a superseded transfer status before rendering");return;}
        int value=current.total>0?(int)Math.min(1000,current.received*1000/current.total):0;boolean queued=current.active&&current.message.toLowerCase(Locale.US).startsWith("queued"),preparingForTv=service.isPreparing(),pausedNow=service.isPaused(),countdown=service.isAdvanceCountdown(),starting=current.active&&current.received==0&&!queued&&!preparingForTv&&!pausedNow&&!countdown;setActionActive(current.active);progress.setIndeterminate(starting||queued);if(!starting&&!queued)progress.setProgress(value);int whole=value/10;String progressLabel=countdown?"Next delivery countdown":pausedNow?whole+"% • paused":queued?"Waiting in queue":preparingForTv?whole+"% • preparing for TV":starting?"Starting…":whole+"% • "+formatBytes(current.received)+" of "+formatBytes(current.total);if(!progressLabel.contentEquals(percent.getText()))percent.setText(progressLabel);String persistenceWarning=service.getRestartStateWarning();message.setText(current.message+persistenceWarning);String spoken=(countdown?current.message:pausedNow?"Delivery paused at "+whole+" percent":queued?current.message:preparingForTv?whole+" percent prepared. "+current.message:starting?"Starting the delivery":whole+" percent, "+formatBytes(current.received)+" of "+formatBytes(current.total)+(current.bytesPerSecond>0?", "+current.message:""))+persistenceWarning;progress.setContentDescription(spoken);percent.setContentDescription(spoken);choose.setEnabled(!current.active);choose.setContentDescription(current.active?"Choosing another film is unavailable during preparation or delivery":"Choose one or more video files from this phone");boolean pauseAvailable=pausedNow?service.canResumeCurrent():service.canPauseCurrent();pause.setVisibility(current.active&&!countdown?View.VISIBLE:View.GONE);pause.setEnabled(pauseAvailable);pause.setText(pausedNow?"Resume delivery":"Pause delivery");pause.setContentDescription(pausedNow?(pauseAvailable?"Resume the current delivery from the completed byte ranges":service.getResumeUnavailableReason()):pauseAvailable?"Pause network serving after the current byte chunk":"Pause unavailable during storage preflight, fingerprinting, or compatible-copy preparation");cancel.setVisibility(current.active?View.VISIBLE:View.GONE);cancel.setEnabled(current.active);cancel.setContentDescription(countdown?"Cancel the automatic next delivery and pause the remaining batch":preparingForTv?"Cancel preparation of the TV-friendly copy":queued?"Cancel this queued delivery and pause the remaining batch":"Cancel the current film delivery"+(service.isBatchMode()?" and pause the remaining batch":""));updateSendButton();renderQueue();renderHistory();announceStatus(current,whole,spoken);
    }});}
    private void announceStatus(TransferService.Status current,int whole,String spoken){boolean queued=current.active&&current.message.toLowerCase(Locale.US).startsWith("queued");String state=queued?"queued:"+current.message:current.active?(current.received==0?"starting":"active"):current.message;if(!current.active){if(!state.equals(lastAnnouncedState)){message.announceForAccessibility(current.message);lastAnnouncedState=state;}lastAnnouncedBucket=-1;return;}if(queued){if(!state.equals(lastAnnouncedState)){message.announceForAccessibility(current.message);lastAnnouncedState=state;}lastAnnouncedBucket=-1;return;}int bucket=whole/10;if("starting".equals(state)){if(!state.equals(lastAnnouncedState)){message.announceForAccessibility(current.message);lastAnnouncedState=state;}}else if(bucket!=lastAnnouncedBucket){percent.announceForAccessibility(spoken);lastAnnouncedBucket=bucket;lastAnnouncedState="active";}}
}
