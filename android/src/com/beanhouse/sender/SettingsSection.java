package com.beanhouse.sender;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.text.InputType;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Settings tab. Hosts the "This TV" diagnostics card (Fable ruling 3b): a glanceable three-line
 * summary of the paired panel with a collapsed Details disclosure (capability pills, MAC,
 * copy-diagnostics). Reads the existing {@link TelemetrySnapshot} on show — no new polling. The
 * quick-launch-apps editor (ruling 3) lands here next.
 */
final class SettingsSection implements Section {
    private static final int BLACK=Palette.BLACK;
    private static final int SURFACE2=Palette.SURFACE2;
    private static final int SURFACE3=Palette.SURFACE3;
    private static final int HAIRLINE=Palette.HAIRLINE;
    private static final int HAIRLINE_STRONG=Palette.HAIRLINE_STRONG;
    private static final int EMBER=Palette.EMBER;
    private static final int TEXT=Palette.TEXT;
    private static final int MUTED=Palette.MUTED;
    private static final int FAINT=Palette.FAINT;
    private static final int GREEN=Palette.GREEN;
    private static final int GOLD=Palette.GOLD;

    private final MainActivity host;
    private TransferService service;
    private View rootView;
    private TextView tvName,tvStatus,tvNowOn,tvComputer,changeAddressLink,detailsBody;
    private static final int RED=Palette.RED;
    private LinearLayout pills;
    private View detailsBlock;
    private boolean detailsOpen;

    SettingsSection(MainActivity host){this.host=host;}
    @Override public String navId(){return "settings";}
    private int dp(int v){return Math.round(v*host.getResources().getDisplayMetrics().density);}

    @Override public View onCreateView(){
        ScrollView scroll=new ScrollView(host);scroll.setBackgroundColor(BLACK);scroll.setFillViewport(true);
        LinearLayout root=new LinearLayout(host);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(20),dp(48),dp(20),dp(24));

        TextView title=new TextView(host);title.setText("Settings");title.setTextSize(22);title.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));title.setTextColor(TEXT);
        root.addView(title);

        root.addView(buildTvCard(),cardParams());
        root.addView(buildSelfTestCard(),cardParams());
        root.addView(buildRailCard(),cardParams());
        root.addView(buildConfigCard(),cardParams());

        TextView versionLine=new TextView(host);versionLine.setTextSize(11);versionLine.setTextColor(FAINT);versionLine.setGravity(Gravity.CENTER);
        String version;try{version="BeanHouse Sender "+host.getPackageManager().getPackageInfo(host.getPackageName(),0).versionName;}catch(Exception error){version="BeanHouse Sender";}
        versionLine.setText(version);
        LinearLayout.LayoutParams vlP=new LinearLayout.LayoutParams(-1,-2);vlP.setMargins(0,dp(6),0,dp(4));
        root.addView(versionLine,vlP);

        scroll.addView(root,new ScrollView.LayoutParams(-1,-1));
        rootView=scroll;
        renderFromService();
        return scroll;
    }

    private LinearLayout.LayoutParams cardParams(){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,dp(16),0,0);return p;}

    private LinearLayout buildTvCard(){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(SURFACE2,20,HAIRLINE));card.setPadding(dp(18),dp(16),dp(18),dp(16));

        TextView header=new TextView(host);header.setText("This TV");header.setTextSize(12);header.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));header.setTextColor(FAINT);header.setAllCaps(true);header.setLetterSpacing(0.08f);
        card.addView(header);

        tvName=line(card,TEXT,17,dp(8));
        tvStatus=line(card,MUTED,14,dp(4));
        tvNowOn=line(card,MUTED,14,dp(2));
        // Computer (signal server) reachability (#20): the same socket truth the BeanHouse tab shows.
        tvComputer=line(card,MUTED,14,dp(2));
        changeAddressLink=new TextView(host);changeAddressLink.setText("Change address");changeAddressLink.setTextSize(13);changeAddressLink.setTextColor(GOLD);
        changeAddressLink.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));changeAddressLink.setPadding(0,dp(8),dp(12),dp(8));
        changeAddressLink.setContentDescription("Change the BeanHouse computer address");
        changeAddressLink.setVisibility(View.GONE);
        changeAddressLink.setOnClickListener(new View.OnClickListener(){public void onClick(View v){showSignalRoutesDialog();}});
        card.addView(changeAddressLink,new LinearLayout.LayoutParams(-2,-2));

        Button details=new Button(host);details.setText("Details");details.setAllCaps(false);details.setTextSize(13);details.setTextColor(MUTED);
        details.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));details.setBackground(rounded(SURFACE3,999,HAIRLINE));
        details.setMinHeight(dp(40));details.setMinimumHeight(dp(40));details.setPadding(dp(16),0,dp(16),0);
        LinearLayout.LayoutParams dp2=new LinearLayout.LayoutParams(-2,-2);dp2.setMargins(0,dp(12),0,0);
        details.setOnClickListener(new View.OnClickListener(){public void onClick(View v){detailsOpen=!detailsOpen;detailsBlock.setVisibility(detailsOpen?View.VISIBLE:View.GONE);}});
        card.addView(details,dp2);

        detailsBlock=buildDetails();detailsBlock.setVisibility(View.GONE);
        card.addView(detailsBlock,new LinearLayout.LayoutParams(-1,-2));
        return card;
    }

    private View buildDetails(){
        LinearLayout block=new LinearLayout(host);block.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-1,-2);bp.setMargins(0,dp(12),0,0);block.setLayoutParams(bp);

        pills=new LinearLayout(host);pills.setOrientation(LinearLayout.HORIZONTAL);
        block.addView(pills,new LinearLayout.LayoutParams(-1,-2));

        detailsBody=new TextView(host);detailsBody.setTextSize(12);detailsBody.setTextColor(MUTED);detailsBody.setTypeface(Typeface.MONOSPACE);detailsBody.setLineSpacing(dp(3),1.1f);
        LinearLayout.LayoutParams tp=new LinearLayout.LayoutParams(-1,-2);tp.setMargins(0,dp(12),0,0);block.addView(detailsBody,tp);

        Button copy=new Button(host);copy.setText("Copy diagnostics");copy.setAllCaps(false);copy.setTextSize(13);copy.setTextColor(MUTED);
        copy.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));copy.setBackground(rounded(SURFACE3,999,HAIRLINE));copy.setMinHeight(dp(40));copy.setMinimumHeight(dp(40));copy.setPadding(dp(16),0,dp(16),0);
        LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-2,-2);cp.setMargins(0,dp(12),0,0);
        copy.setOnClickListener(new View.OnClickListener(){public void onClick(View v){copyDiagnostics();}});
        block.addView(copy,cp);
        return block;
    }

    // ------------------------------------------------------------------ connection self-test (#25)

    private LinearLayout hopList;
    private TextView selfTestVerdict;
    private Button selfTestRun;

    private LinearLayout buildSelfTestCard(){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(SURFACE2,20,HAIRLINE));card.setPadding(dp(18),dp(16),dp(18),dp(16));
        TextView header=new TextView(host);header.setText("Connection check");header.setTextSize(12);
        header.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));header.setTextColor(FAINT);header.setAllCaps(true);header.setLetterSpacing(0.08f);
        card.addView(header);
        hopList=new LinearLayout(host);hopList.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams hlP=new LinearLayout.LayoutParams(-1,-2);hlP.setMargins(0,dp(10),0,0);card.addView(hopList,hlP);
        selfTestVerdict=new TextView(host);selfTestVerdict.setTextSize(13);selfTestVerdict.setTextColor(MUTED);selfTestVerdict.setVisibility(View.GONE);
        LinearLayout.LayoutParams vP=new LinearLayout.LayoutParams(-1,-2);vP.setMargins(0,dp(10),0,0);card.addView(selfTestVerdict,vP);
        selfTestRun=new Button(host);selfTestRun.setText("Run check");selfTestRun.setAllCaps(false);selfTestRun.setTextSize(13);
        selfTestRun.setTextColor(TEXT);selfTestRun.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        selfTestRun.setBackground(rounded(SURFACE3,999,HAIRLINE_STRONG));selfTestRun.setMinHeight(dp(44));selfTestRun.setMinimumHeight(dp(44));
        selfTestRun.setContentDescription("Probe every connection hop");
        selfTestRun.setOnClickListener(new View.OnClickListener(){public void onClick(View v){runSelfTest();}});
        LinearLayout.LayoutParams rP=new LinearLayout.LayoutParams(-2,-2);rP.setMargins(0,dp(12),0,0);card.addView(selfTestRun,rP);
        return card;
    }

    private void runSelfTest(){
        if(service==null){selfTestVerdict.setText("Service not bound yet");selfTestVerdict.setVisibility(View.VISIBLE);return;}
        selfTestRun.setEnabled(false);selfTestRun.setAlpha(.55f);
        selfTestVerdict.setText("Checking every hop…");selfTestVerdict.setTextColor(MUTED);selfTestVerdict.setVisibility(View.VISIBLE);
        service.runConnectionSelfTest(new TransferService.SelfTestListener(){
            public void onSelfTestResult(boolean[] hops,String verdict){
                if(rootView==null)return;
                selfTestRun.setEnabled(true);selfTestRun.setAlpha(1f);
                hopList.removeAllViews();
                for(int i=0;i<hops.length;i++){
                    LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(dp(30));
                    TextView dot=new TextView(host);dot.setText("●");dot.setTextSize(12);dot.setTextColor(hops[i]?GREEN:RED);dot.setMinWidth(dp(24));
                    row.addView(dot,new LinearLayout.LayoutParams(-2,-2));
                    TextView label=new TextView(host);label.setText(SelfTestPolicy.label(i));label.setTextSize(13);label.setTextColor(hops[i]?TEXT:MUTED);
                    row.addView(label,new LinearLayout.LayoutParams(0,-2,1));
                    hopList.addView(row,new LinearLayout.LayoutParams(-1,-2));
                }
                boolean green=SelfTestPolicy.firstBroken(hops)<0;
                selfTestVerdict.setText(verdict);
                selfTestVerdict.setTextColor(green?GREEN:RED);
            }
        });
    }

    // ------------------------------------------------------------------ quick-launch editor (#12)

    private LinearLayout railList;
    private android.widget.EditText manualId,manualLabel;

    private android.content.SharedPreferences railPrefs(){return host.getSharedPreferences("beanhouse_rail",Context.MODE_PRIVATE);}

    private java.util.List<String> selectedIds(){
        android.content.SharedPreferences prefs=railPrefs();
        java.util.List<String> selected=QuickLaunchRailPolicy.parseCsv(prefs.getString("rail_apps",null));
        if(selected.isEmpty()&&!prefs.contains("rail_apps"))selected=new java.util.ArrayList<String>(java.util.Arrays.asList(QuickLaunchRailPolicy.defaultSelection()));
        return selected;
    }
    private void persistSelected(java.util.List<String> selected){
        railPrefs().edit().putString("rail_apps",QuickLaunchRailPolicy.toCsv(selected)).apply();
        LogStore.i("settings","rail_selection_saved",null,"count="+selected.size());
    }

    /** The known app universe: catalog entries first, then manually-added ids. [id,label] pairs. */
    private java.util.List<String[]> knownApps(){
        java.util.List<String[]> apps=new java.util.ArrayList<String[]>();
        for(TvAppCatalog.Entry e:TvAppCatalog.entries())apps.add(new String[]{e.appId,e.label});
        for(String[] m:QuickLaunchRailPolicy.parseManual(railPrefs().getString("manual_apps",null)))apps.add(m);
        return apps;
    }

    private LinearLayout buildRailCard(){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(SURFACE2,20,HAIRLINE));card.setPadding(dp(18),dp(16),dp(18),dp(16));
        TextView header=new TextView(host);header.setText("Quick-launch apps");header.setTextSize(12);
        header.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));header.setTextColor(FAINT);header.setAllCaps(true);header.setLetterSpacing(0.08f);
        card.addView(header);
        TextView hint=new TextView(host);hint.setText("Picked apps float to the top in rail order (up to 8). Drag the handle to reorder.");
        hint.setTextSize(12);hint.setTextColor(FAINT);
        LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(-1,-2);hp.setMargins(0,dp(6),0,0);card.addView(hint,hp);
        railList=new LinearLayout(host);railList.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(10),0,0);card.addView(railList,lp);
        // Manual appId add (Crunchyroll's real id is unknown; this TV refuses app enumeration).
        LinearLayout addRow=new LinearLayout(host);addRow.setOrientation(LinearLayout.HORIZONTAL);addRow.setGravity(Gravity.CENTER_VERTICAL);
        manualId=editField("App id");manualLabel=editField("Name");
        addRow.addView(manualId,new LinearLayout.LayoutParams(0,-2,1.3f));
        LinearLayout.LayoutParams mlP=new LinearLayout.LayoutParams(0,-2,1);mlP.setMargins(dp(6),0,0,0);addRow.addView(manualLabel,mlP);
        Button add=new Button(host);add.setText("Add");add.setAllCaps(false);add.setTextSize(13);add.setTextColor(TEXT);
        add.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));add.setBackground(rounded(SURFACE3,999,HAIRLINE_STRONG));
        add.setMinHeight(dp(44));add.setMinimumHeight(dp(44));add.setMinWidth(dp(64));
        add.setOnClickListener(new View.OnClickListener(){public void onClick(View v){onAddManualApp();}});
        LinearLayout.LayoutParams addP=new LinearLayout.LayoutParams(-2,-2);addP.setMargins(dp(6),0,0,0);addRow.addView(add,addP);
        LinearLayout.LayoutParams arP=new LinearLayout.LayoutParams(-1,-2);arP.setMargins(0,dp(12),0,0);card.addView(addRow,arP);
        rebuildRailList();
        return card;
    }

    private android.widget.EditText editField(String hint){
        android.widget.EditText field=new android.widget.EditText(host);
        field.setHint(hint);field.setHintTextColor(FAINT);field.setTextColor(TEXT);field.setTextSize(13);field.setSingleLine(true);
        field.setBackground(rounded(SURFACE3,12,HAIRLINE));field.setPadding(dp(10),dp(10),dp(10),dp(10));
        return field;
    }

    private void onAddManualApp(){
        String id=manualId.getText().toString().trim();
        String label=QuickLaunchRailPolicy.sanitizeLabel(manualLabel.getText().toString());
        if(!TvAppCatalog.isValidAppId(id)||label==null){
            Toast.makeText(host,"Enter a valid app id and a name",Toast.LENGTH_SHORT).show();
            return;
        }
        java.util.List<String[]> manual=QuickLaunchRailPolicy.parseManual(railPrefs().getString("manual_apps",null));
        boolean exists=false;for(String[] m:manual)if(m[0].equals(id))exists=true;
        if(!exists)manual.add(new String[]{id,label});
        railPrefs().edit().putString("manual_apps",QuickLaunchRailPolicy.toManual(manual)).apply();
        persistSelected(QuickLaunchRailPolicy.toggle(selectedIds(),id));   // a fresh add is meant for the rail
        manualId.setText("");manualLabel.setText("");
        LogStore.i("settings","rail_manual_added",null,"idLen="+id.length());
        rebuildRailList();
    }

    private void rebuildRailList(){
        if(railList==null)return;
        railList.removeAllViews();
        java.util.List<String> selected=selectedIds();
        java.util.List<String[]> known=knownApps();
        // Selected first, in rail order; then the unselected remainder.
        for(int i=0;i<selected.size();i++){
            String[] app=null;for(String[] k:known)if(k[0].equals(selected.get(i))){app=k;break;}
            if(app!=null)railList.addView(railRow(app,true,i,selected.size()));
        }
        for(String[] k:known)if(!selected.contains(k[0]))railList.addView(railRow(k,false,-1,selected.size()));
    }

    private View railRow(final String[] app,final boolean on,final int index,final int selectedCount){
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(48));
        DragHandleView handle=new DragHandleView(on);
        LinearLayout.LayoutParams hP=new LinearLayout.LayoutParams(dp(32),dp(48));row.addView(handle,hP);
        TextView name=new TextView(host);name.setText(app[1]);name.setTextSize(14);name.setTextColor(on?TEXT:MUTED);name.setSingleLine(true);
        row.addView(name,new LinearLayout.LayoutParams(0,-2,1));
        // Trailing pill toggle: on = ember dot on an ember-washed pill.
        TextView pill=new TextView(host);pill.setText("●");pill.setTextSize(11);pill.setGravity(Gravity.CENTER);
        pill.setTextColor(on?EMBER:FAINT);
        pill.setBackground(rounded(on?Color.argb(46,230,123,71):SURFACE3,999,on?0:HAIRLINE));
        pill.setMinWidth(dp(48));pill.setMinHeight(dp(30));
        pill.setContentDescription((on?"Remove ":"Add ")+app[1]+(on?" from":" to")+" the quick-launch rail");
        pill.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            v.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP);
            java.util.List<String> next=QuickLaunchRailPolicy.toggle(selectedIds(),app[0]);
            if(!on&&next.size()==selectedCount){Toast.makeText(host,"The rail holds up to 8 apps",Toast.LENGTH_SHORT).show();return;}
            persistSelected(next);
            rebuildRailList();
        }});
        row.addView(pill,new LinearLayout.LayoutParams(-2,-2));
        // Drag-to-reorder on the handle (selected rows only): sibling swaps keep the gesture alive.
        if(on)handle.setOnTouchListener(new View.OnTouchListener(){
            float downY;int currentIndex=index;
            public boolean onTouch(View v,android.view.MotionEvent e){
                switch(e.getActionMasked()){
                    case android.view.MotionEvent.ACTION_DOWN:downY=e.getRawY();return true;
                    case android.view.MotionEvent.ACTION_MOVE:{
                        float delta=e.getRawY()-downY;
                        int step=Math.round(delta/dp(48));
                        if(step!=0){
                            int target=Math.max(0,Math.min(selectedCount-1,currentIndex+step));
                            if(target!=currentIndex){
                                java.util.List<String> moved=QuickLaunchRailPolicy.move(selectedIds(),currentIndex,target);
                                persistSelected(moved);
                                View dragged=railList.getChildAt(currentIndex);
                                railList.removeViewAt(currentIndex);
                                railList.addView(dragged,target);
                                currentIndex=target;downY=e.getRawY();
                                v.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
                            }
                        }
                        return true;
                    }
                    case android.view.MotionEvent.ACTION_UP:
                    case android.view.MotionEvent.ACTION_CANCEL:
                        rebuildRailList();   // settle indices + row costumes after the drop
                        return true;
                }
                return false;
            }
        });
        return row;
    }

    /** Drawn 2x3-dot drag handle — no Unicode braille glyph (tofu risk, #21 policy). */
    private final class DragHandleView extends View {
        private final android.graphics.Paint dots=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        DragHandleView(boolean active){super(host);dots.setColor(active?MUTED:FAINT);}
        @Override protected void onDraw(android.graphics.Canvas canvas){
            float cx=getWidth()/2f,cy=getHeight()/2f,gap=dp(5),r=dp(1)+1f;
            for(int row=-1;row<=1;row++)for(int col=0;col<2;col++)
                canvas.drawCircle(cx+(col==0?-gap/2:gap/2),cy+row*gap,r,dots);
        }
    }

    // ------------------------------------------------- migrated config (redesign stage 2)
    // Computer routes, phone name, folder-share and diagnostics export moved verbatim from the
    // Cast tab (APP-REDESIGN.md §2c) — same dialogs, same TransferService calls.
    static final int PICK_FOLDER=4108;
    static final int EXPORT_LOGS=4109;
    private TextView tvTargetValue,routesValue,credentialValue,nameValue,libraryValue,networkRouteLine;
    private Uri pendingSourceTree;
    private boolean pendingSourceRestoreSafe;
    private boolean activityDestroyed;

    boolean handlesRequest(int requestCode){return requestCode==PICK_FOLDER||requestCode==EXPORT_LOGS;}

    private LinearLayout buildConfigCard(){
        LinearLayout card=new LinearLayout(host);card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(SURFACE2,20,HAIRLINE));card.setPadding(dp(18),dp(16),dp(18),dp(16));
        TextView header=new TextView(host);header.setText("Phone & computer");header.setTextSize(12);
        header.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));header.setTextColor(FAINT);header.setAllCaps(true);header.setLetterSpacing(0.08f);
        card.addView(header);
        networkRouteLine=new TextView(host);networkRouteLine.setTextSize(12);networkRouteLine.setTextColor(FAINT);networkRouteLine.setSingleLine(true);
        LinearLayout.LayoutParams nrP=new LinearLayout.LayoutParams(-1,-2);nrP.setMargins(0,dp(6),0,dp(2));card.addView(networkRouteLine,nrP);
        tvTargetValue=configRow(card,"TV target","edit_tv_target","Configure the TV address and optional Wake-on-LAN MAC",new Runnable(){public void run(){showTvTargetDialog();}});
        routesValue=configRow(card,"Computer routes","edit_computer_routes","Edit computer routes",new Runnable(){public void run(){showSignalRoutesDialog();}});
        credentialValue=configRow(card,"Preparation credential","edit_preparation_credential","Configure the private preparation API credential",new Runnable(){public void run(){showPreparationCredentialDialog();}});
        nameValue=configRow(card,"Phone name","edit_phone_name","Edit the friendly name this phone shows the TV",new Runnable(){public void run(){showDeviceNameDialog();}});
        libraryValue=configRow(card,"Phone library on TV","choose_library_folder","Share one phone folder for the TV to browse",new Runnable(){public void run(){onLibraryRowTap();}});
        configRow(card,"Export diagnostics","export_diagnostics","Save diagnostic logs to a file",new Runnable(){public void run(){
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/x-ndjson");i.putExtra(Intent.EXTRA_TITLE,"beanhouse-tv-diagnostics.jsonl");host.startActivityForResult(i,EXPORT_LOGS);}});
        return card;
    }

    /** One tappable settings row: label left, state value right. Returns the value view. */
    private void logUiInteraction(String action){LogStore.structured("INFO","ui","interaction",null,"Settings UI action",null,LogStore.fields("action",action,"screen","settings","service_bound",service!=null));}

    private TextView configRow(LinearLayout parent,String label,final String actionId,String description,final Runnable action){
        LinearLayout row=new LinearLayout(host);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(dp(52));
        TextView name=new TextView(host);name.setText(label);name.setTextSize(14);name.setTextColor(TEXT);name.setSingleLine(true);
        row.addView(name,new LinearLayout.LayoutParams(-2,-2));
        TextView value=new TextView(host);value.setTextSize(13);value.setTextColor(MUTED);value.setSingleLine(true);value.setGravity(Gravity.END);
        value.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        LinearLayout.LayoutParams vP=new LinearLayout.LayoutParams(0,-2,1);vP.setMargins(dp(12),0,0,0);row.addView(value,vP);
        row.setContentDescription(description);
        row.setOnClickListener(new View.OnClickListener(){public void onClick(View v){logUiInteraction(actionId);action.run();}});
        LinearLayout.LayoutParams rP=new LinearLayout.LayoutParams(-1,-2);rP.setMargins(0,dp(4),0,0);parent.addView(row,rP);
        return value;
    }

    private void renderConfigRows(){
        if(routesValue==null)return;
        boolean ready=service!=null;
        String route=ready?service.getNetworkRouteStatus():"service disconnected";
        networkRouteLine.setText("Network route • "+route);
        networkRouteLine.setContentDescription("Current phone network route: "+route);
        tvTargetValue.setText(ready?service.getTvTargetSummary():"loading…");
        tvTargetValue.setTextColor(ready&&service.hasTvTarget()?GREEN:GOLD);
        tvTargetValue.setContentDescription(ready&&service.hasTvTarget()?"TV target configured":"TV target is not configured; controls are disabled");
        String signalRoutes=ready?service.getSignalHosts():"";
        routesValue.setText(!ready?"loading…":signalRoutes.length()>0?signalRoutes:"Not configured");
        routesValue.setContentDescription(!ready?"Computer routes loading":signalRoutes.length()>0?"Computer routes configured":"Computer routes are not configured; signaling is disabled");
        credentialValue.setText(!ready?"loading…":service.hasPreparationCredential()?"● Configured":"○ Required");
        credentialValue.setTextColor(ready&&service.hasPreparationCredential()?GREEN:GOLD);
        credentialValue.setContentDescription(ready&&service.hasPreparationCredential()?"Preparation credential configured":"Preparation credential required; compatible-copy requests are disabled");
        nameValue.setText(ready?service.getDeviceName():"—");
        nameValue.setContentDescription(ready?"This phone appears to the TV as "+service.getDeviceName():"Phone name unavailable until the service connects");
        boolean shared=ready&&service.hasSharedSource(),restoreSafe=shared&&service.isSourceRestoreSafe(),healthy=ready&&service.isHttpHealthy(),readable=ready&&service.isSourceReadable(),routeReady=ready&&service.isServingRouteReady();
        String suffix=!shared?"":!routeReady?" · network route unavailable":!healthy?" · link restarting":!readable?" · folder unavailable":restoreSafe?"":" · this session only";
        libraryValue.setText(shared?"● "+service.getSourceName()+suffix:"○ Off");
        libraryValue.setTextColor(shared?(routeReady&&healthy&&readable?GREEN:GOLD):FAINT);
        libraryValue.setContentDescription(shared?"Phone library folder open to the TV: "+service.getSourceName()+(restoreSafe?", saved for restart":", available only for this session")+(routeReady?"":", unavailable until an IPv4 network route returns")+(healthy?"":", serving link is restarting")+(readable?"":", folder access is unavailable; reopen it or wait for storage"):"No phone library folder is open to the TV");
    }

    private void onLibraryRowTap(){
        if(service!=null&&service.hasSharedSource()){
            final String[] options={"Choose a different folder","Close this library folder"};
            new AlertDialog.Builder(host).setTitle(service.getSourceName()).setItems(options,new DialogInterface.OnClickListener(){public void onClick(DialogInterface dialog,int which){
                if(which==0)launchFolderPicker();else closeSharedFolder();
            }}).setNegativeButton("Cancel",null).show();
        }else launchFolderPicker();
    }
    private void launchFolderPicker(){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);host.startActivityForResult(i,PICK_FOLDER);
    }
    private void closeSharedFolder(){
        if(service==null||!service.hasSharedSource())return;
        final String sourceSnapshot=service.getSourceSelectionKey(),sourceLabel=service.getSourceName();
        confirmDestructiveAction("Close phone library?","BeanHouse TV will immediately lose browsing and playback access to “"+sourceLabel+"”. You can choose the folder again later.","Close library",new Runnable(){public void run(){
            if(service==null)return;
            if(!sourceSnapshot.equals(service.getSourceSelectionKey())){Toast.makeText(host,"The shared folder changed. Review it before closing.",Toast.LENGTH_LONG).show();renderConfigRows();return;}
            boolean saved=service.clearSourceTree();renderConfigRows();
            Toast.makeText(host,saved?"The phone library folder is closed":"The saved folder could not be closed; it remains shared",saved?Toast.LENGTH_SHORT:Toast.LENGTH_LONG).show();}});
    }
    private void confirmDestructiveAction(String title,String detail,String confirmLabel,final Runnable action){
        if(activityDestroyed)return;
        new AlertDialog.Builder(host).setTitle(title).setMessage(detail+" This cannot be undone.").setNegativeButton("Keep",null).setPositiveButton(confirmLabel,new DialogInterface.OnClickListener(){public void onClick(DialogInterface dialog,int which){if(!activityDestroyed&&action!=null)action.run();}}).show();
    }

    void onActivityResult(int requestCode,int resultCode,Intent data){
        if(resultCode!=android.app.Activity.RESULT_OK||data==null)return;
        if(requestCode==EXPORT_LOGS){
            if(data.getData()==null)return;
            java.io.OutputStream out=null;
            try{out=host.getContentResolver().openOutputStream(data.getData(),"wt");if(out==null)throw new java.io.IOException("No output stream");out.write(LogStore.snapshot().getBytes("UTF-8"));out.flush();Toast.makeText(host,"Diagnostics saved",Toast.LENGTH_SHORT).show();LogStore.i("ui","logs_exported",null,"Diagnostics file saved");}
            catch(Exception error){Toast.makeText(host,"Could not save diagnostics",Toast.LENGTH_LONG).show();LogStore.e("ui","logs_export_failed",null,"Could not save diagnostics",error);}
            finally{if(out!=null)try{out.close();}catch(Exception ignored){}}
            return;
        }
        if(requestCode==PICK_FOLDER){
            Uri tree=data.getData();if(tree==null)return;
            int flags=data.getFlags()&(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            boolean restoreSafe=persistRead(tree,flags);
            if(service!=null){restoreSafe=service.setSourceTree(tree,restoreSafe);renderConfigRows();boolean applied=service.wasLastSourceSelectionApplied();Toast.makeText(host,applied?UriAccessPolicy.sourceNotice(restoreSafe):"The library folder could not be changed; the previous shared folder was kept",applied&&restoreSafe?Toast.LENGTH_SHORT:Toast.LENGTH_LONG).show();}
            else retainPendingSourceGrant(tree,restoreSafe);
        }
    }

    private boolean persistRead(Uri uri,int grantFlags){
        int takeFlags=grantFlags&Intent.FLAG_GRANT_READ_URI_PERMISSION;
        if(takeFlags!=0)try{host.getContentResolver().takePersistableUriPermission(uri,takeFlags);}catch(Exception error){LogStore.w("source","permission_persist_failed",null,"uri="+uri+" error="+error.getClass().getSimpleName());}
        boolean persisted=hasPersistedRead(uri);
        LogStore.i("source",persisted?"permission_restore_safe":"permission_session_only",null,"uri="+uri);
        return persisted;
    }
    private boolean hasPersistedRead(Uri uri){
        try{for(android.content.UriPermission permission:host.getContentResolver().getPersistedUriPermissions())if(permission.isReadPermission()&&permission.getUri().equals(uri))return true;}
        catch(Exception error){LogStore.w("source","permission_check_failed",null,error.getClass().getSimpleName());}
        return false;
    }
    private void releasePendingSourceGrant(){
        Uri pending=pendingSourceTree;boolean persisted=pendingSourceRestoreSafe;pendingSourceTree=null;pendingSourceRestoreSafe=false;
        if(pending==null||!persisted)return;
        try{host.getContentResolver().releasePersistableUriPermission(pending,Intent.FLAG_GRANT_READ_URI_PERMISSION);LogStore.i("source","pending_permission_released",null,"Released an unconsumed folder grant while the activity closed");}
        catch(Exception error){LogStore.w("source","pending_permission_release_failed",null,"Could not release an unconsumed folder grant: "+error.getClass().getSimpleName());}
    }
    private void retainPendingSourceGrant(Uri tree,boolean persisted){
        boolean same=pendingSourceTree!=null&&pendingSourceTree.equals(tree);
        if(pendingSourceTree!=null&&!same)releasePendingSourceGrant();
        pendingSourceTree=tree;pendingSourceRestoreSafe=persisted||(same&&pendingSourceRestoreSafe);
    }

    private void showDeviceNameDialog(){
        if(service==null)return;
        final android.widget.EditText input=new android.widget.EditText(host);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_WORDS);input.setText(service.getDeviceName());input.setSelectAllOnFocus(true);input.setHint("For example, Living Room Phone");input.setContentDescription("Friendly phone name shown in the BeanHouse TV device list");
        LinearLayout field=new LinearLayout(host);field.setPadding(dp(24),dp(4),dp(24),0);field.addView(input,new LinearLayout.LayoutParams(-1,-2));
        final AlertDialog dialog=new AlertDialog.Builder(host).setTitle("Name this phone").setMessage("Use a recognizable name with 2 to 40 characters.").setView(field).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(new DialogInterface.OnShowListener(){public void onShow(DialogInterface ignored){dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener(){public void onClick(View view){
            if(service==null){dialog.dismiss();return;}
            FriendlyDeviceName.Result result=service.setDeviceName(input.getText().toString());
            if(!result.valid){input.setError(result.error);input.requestFocus();return;}
            renderConfigRows();Toast.makeText(host,"Phone name updated",Toast.LENGTH_SHORT).show();dialog.dismiss();}});}});
        dialog.show();
    }

    private void showSignalRoutesDialog(){
        if(service==null)return;
        final android.widget.EditText input=new android.widget.EditText(host);input.setSingleLine(false);input.setMaxLines(4);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);input.setText(service.getSignalHosts());input.setSelectAllOnFocus(true);input.setHint("192.0.2.10, computer.example.invalid");input.setContentDescription("Comma separated computer IP addresses or hostnames");
        LinearLayout field=new LinearLayout(host);field.setPadding(dp(24),dp(4),dp(24),0);field.addView(input,new LinearLayout.LayoutParams(-1,-2));
        final AlertDialog dialog=new AlertDialog.Builder(host).setTitle("Computer routes").setMessage("Add up to four computer IP addresses or hostnames. They are tried in order; do not include http:// or a port.").setView(field).setNegativeButton("Cancel",null).setPositiveButton("Save and reconnect",null).create();
        dialog.setOnShowListener(new DialogInterface.OnShowListener(){public void onShow(DialogInterface ignored){dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener(){public void onClick(View view){
            if(service==null){dialog.dismiss();return;}
            SignalEndpointList.Result result=service.setSignalHosts(input.getText().toString());
            if(!result.valid){input.setError(result.error);input.requestFocus();return;}
            renderConfigRows();Toast.makeText(host,"Routes saved. Reconnecting.",Toast.LENGTH_SHORT).show();dialog.dismiss();}});}});
        dialog.show();
    }

    private void showTvTargetDialog(){
        if(service==null)return;
        final android.widget.EditText address=new android.widget.EditText(host);address.setSingleLine(true);address.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);address.setText(service.getTvHost());address.setHint("192.0.2.20 or tv.example.invalid");address.setContentDescription("TV IP address or hostname");
        final android.widget.EditText mac=new android.widget.EditText(host);mac.setSingleLine(true);mac.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);mac.setText(service.getTvMac());mac.setHint("Optional MAC for Wake-on-LAN");mac.setContentDescription("Optional TV MAC address for Wake-on-LAN");
        LinearLayout fields=new LinearLayout(host);fields.setOrientation(LinearLayout.VERTICAL);fields.setPadding(dp(24),dp(4),dp(24),0);fields.addView(address,new LinearLayout.LayoutParams(-1,-2));fields.addView(mac,new LinearLayout.LayoutParams(-1,-2));
        final AlertDialog dialog=new AlertDialog.Builder(host).setTitle("TV target").setMessage("No TV is contacted until a valid target is saved and the app is foregrounded.").setView(fields).setNegativeButton("Cancel",null).setNeutralButton("Disable",new DialogInterface.OnClickListener(){public void onClick(DialogInterface ignored,int which){if(service!=null&&service.clearTvTarget()){renderConfigRows();Toast.makeText(host,"TV controls disabled",Toast.LENGTH_SHORT).show();}}}).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(new DialogInterface.OnShowListener(){public void onShow(DialogInterface ignored){dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener(){public void onClick(View view){
            if(service==null){dialog.dismiss();return;}String error=service.setTvTarget(address.getText().toString(),mac.getText().toString());if(error!=null){address.setError(error);address.requestFocus();return;}renderConfigRows();Toast.makeText(host,"TV target saved",Toast.LENGTH_SHORT).show();dialog.dismiss();}});}});dialog.show();
    }

    private void showPreparationCredentialDialog(){
        if(service==null)return;
        final android.widget.EditText input=new android.widget.EditText(host);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);input.setHint(service.hasPreparationCredential()?"Enter a replacement credential":"Paste the computer credential");input.setContentDescription("Preparation API credential; value is masked and never displayed after saving");
        LinearLayout field=new LinearLayout(host);field.setPadding(dp(24),dp(4),dp(24),0);field.addView(input,new LinearLayout.LayoutParams(-1,-2));
        final AlertDialog dialog=new AlertDialog.Builder(host).setTitle("Preparation credential").setMessage("Stored only in this app's private preferences. The value is never logged or committed to source.").setView(field).setNegativeButton("Cancel",null).setNeutralButton("Clear",new DialogInterface.OnClickListener(){public void onClick(DialogInterface ignored,int which){if(service!=null&&service.clearPreparationCredential()){renderConfigRows();Toast.makeText(host,"Preparation disabled",Toast.LENGTH_SHORT).show();}}}).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(new DialogInterface.OnShowListener(){public void onShow(DialogInterface ignored){dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener(){public void onClick(View view){
            if(service==null){dialog.dismiss();return;}PreparationCredential.Result result=service.setPreparationCredential(input.getText().toString());if(!result.valid){input.setError(result.error);input.requestFocus();return;}input.setText("");renderConfigRows();Toast.makeText(host,"Preparation credential saved",Toast.LENGTH_SHORT).show();dialog.dismiss();}});}});dialog.show();
    }

    /** Connection-state change (MainActivity forwards TransferService.Listener.onConnection). */
    void onConnection(boolean connected){host.runOnUiThread(new Runnable(){public void run(){if(rootView==null)return;renderConfigRows();}});}

    private TextView line(LinearLayout parent,int color,int size,int topMargin){
        TextView t=new TextView(host);t.setTextSize(size);t.setTextColor(color);t.setSingleLine(true);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,topMargin,0,0);parent.addView(t,p);return t;
    }

    private void renderFromService(){
        if(rootView==null)return;
        TelemetrySnapshot snap=service==null?null:service.getRemoteSnapshot();
        TvPlaneState tp=snap==null?TvPlaneState.INITIAL:snap.tvPlane;
        TvCapabilities caps=tp.capabilities;

        String name=caps.name!=null?caps.name:"Living Room TV";
        String model=caps.model!=null?caps.model:"Samsung TV";
        tvName.setText(name+" · "+model);

        boolean green=snap!=null&&snap.appRemoteEnabled;
        if(green){tvStatus.setText("● Paired · BeanHouse live");tvStatus.setTextColor(GREEN);}
        else if(tp.paired()){tvStatus.setText("● Paired");tvStatus.setTextColor(GREEN);}
        else if(tp.reachable){tvStatus.setText("◐ Reachable · not paired");tvStatus.setTextColor(GOLD);}
        else{tvStatus.setText("○ Asleep / off-LAN");tvStatus.setTextColor(FAINT);}

        String nowOn=green||tp.appVisible?"BeanHouse":tp.foregroundApp!=null?tp.foregroundApp:tp.reachable?"Home / unknown app":"—";
        tvNowOn.setText("Now on: "+nowOn);

        String host=snap==null||snap.serverHost==null||snap.serverHost.length()==0?"(no address set)":snap.serverHost;
        boolean serverUp=snap!=null&&snap.serverConnected;
        tvComputer.setText(serverUp?"Computer: "+host+" ✓":"Computer: not reachable at "+host);
        tvComputer.setTextColor(serverUp?GREEN:RED);
        changeAddressLink.setVisibility(serverUp?View.GONE:View.VISIBLE);

        // Capability pills — ember when supported, faint when not.
        pills.removeAllViews();
        addPill("Voice",caps.voice);
        addPill("Pointer",caps.touchPad);
        addPill("Keyboard",caps.imeSynced);
        addPill("Pairing",caps.tokenAuth);

        detailsBody.setText(diagnosticsText(tp,caps));
    }

    private void addPill(String label,boolean supported){
        TextView pill=new TextView(host);pill.setText(label);pill.setTextSize(11);pill.setTypeface(Typeface.create("sans-serif-medium",Typeface.BOLD));
        pill.setTextColor(supported?EMBER:FAINT);
        pill.setBackground(rounded(supported?Color.argb(40,230,123,71):SURFACE3,999,supported?0:HAIRLINE));
        pill.setPadding(dp(12),dp(5),dp(12),dp(5));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,-2);p.setMargins(0,0,dp(6),0);pills.addView(pill,p);
    }

    private String diagnosticsText(TvPlaneState tp,TvCapabilities caps){
        StringBuilder b=new StringBuilder();
        b.append("model    ").append(caps.model!=null?caps.model:"?").append('\n');
        b.append("power    ").append(caps.powerState!=null?caps.powerState:"?").append('\n');
        b.append("mac      ").append(caps.wifiMac!=null?caps.wifiMac:"?").append('\n');
        b.append("reach    ").append(tp.reachable).append("  paired ").append(tp.paired()).append('\n');
        b.append("caps     voice=").append(caps.voice).append(" pointer=").append(caps.touchPad)
         .append(" ime=").append(caps.imeSynced).append(" token=").append(caps.tokenAuth).append(" gamepad=").append(caps.gamePad);
        return b.toString();
    }

    private void copyDiagnostics(){
        TelemetrySnapshot snap=service==null?null:service.getRemoteSnapshot();
        TvPlaneState tp=snap==null?TvPlaneState.INITIAL:snap.tvPlane;
        ClipboardManager cm=(ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
        if(cm!=null){cm.setPrimaryClip(ClipData.newPlainText("BeanHouse TV diagnostics",diagnosticsText(tp,tp.capabilities)));
            Toast.makeText(host,"TV diagnostics copied",Toast.LENGTH_SHORT).show();}
    }

    private GradientDrawable rounded(int fill,int radius,int stroke){
        GradientDrawable g=new GradientDrawable();g.setColor(fill);g.setCornerRadius(dp(radius));
        if(stroke!=0)g.setStroke(dp(1),stroke);return g;
    }

    @Override public void onShown(){renderFromService();rebuildRailList();renderConfigRows();}
    @Override public void onHidden(){}
    @Override public void onServiceBound(TransferService service){
        this.service=service;
        if(pendingSourceTree!=null){Uri tree=pendingSourceTree;boolean restoreSafe=pendingSourceRestoreSafe;pendingSourceTree=null;pendingSourceRestoreSafe=false;restoreSafe=service.setSourceTree(tree,restoreSafe);boolean applied=service.wasLastSourceSelectionApplied();Toast.makeText(host,applied?UriAccessPolicy.sourceNotice(restoreSafe):"The library folder could not be changed; the previous shared folder was kept",applied&&restoreSafe?Toast.LENGTH_SHORT:Toast.LENGTH_LONG).show();}
        renderFromService();renderConfigRows();
    }
    @Override public void onServiceUnbound(){this.service=null;renderConfigRows();}
    @Override public void onDestroy(){activityDestroyed=true;releasePendingSourceGrant();}
}
