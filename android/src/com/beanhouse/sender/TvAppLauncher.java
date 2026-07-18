package com.beanhouse.sender;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Samsung app REST client on :8001 (tv-control-protocol.md §5, verified live: POST launches
 * BeanHouseTV and GET reports {running,visible,version}). Framework-free HttpURLConnection so
 * the URL construction + status parse are host-tested; every public method does blocking network
 * I/O and MUST run off-main ({@link TvController} owns the worker). No token/pairing applies to
 * this plane — the REST app API is separate from the wss:8002 key channel.
 */
final class TvAppLauncher {
    static final int PORT=8001;
    static final int CONNECT_TIMEOUT_MS=2500;
    static final int READ_TIMEOUT_MS=3000;
    static final long OPEN_POLL_TIMEOUT_MS=5000;
    static final long OPEN_POLL_INTERVAL_MS=400;
    private static final int MAX_BODY_BYTES=64*1024;
    private final String host;
    private final String appId;

    TvAppLauncher(String host,String appId){this.host=host;this.appId=appId;}

    static String applicationUrl(String host,String appId){return "http://"+host+":"+PORT+"/api/v2/applications/"+appId;}
    static String deviceInfoUrl(String host){return "http://"+host+":"+PORT+"/api/v2/";}

    /** Non-2xx HTTP answer (the TV responded — e.g. 404 = app not installed), distinct from a transport IOException (TV gone). */
    static final class HttpStatusException extends IOException {
        final int code;
        HttpStatusException(int code,String detail){super(detail);this.code=code;}
    }

    /** Parsed {@code GET .../applications/<id>} body. */
    static final class AppStatus {
        final boolean running,visible;
        final String version;
        AppStatus(boolean running,boolean visible,String version){this.running=running;this.visible=visible;this.version=version;}
    }

    /** Pure parse of the status body; null when the body carries neither {@code running} nor {@code visible}. */
    static AppStatus parseStatus(String json){
        if(json==null)return null;
        String running=JsonField.scalarValue(json,"running"),visible=JsonField.scalarValue(json,"visible");
        if(running==null&&visible==null)return null;
        return new AppStatus("true".equals(running),"true".equals(visible),JsonField.stringValue(json,"version"));
    }

    /** {@code GET} app status; throws on transport failure, non-2xx, or an unparseable body. */
    AppStatus status()throws IOException{
        String body=request("GET",applicationUrl(host,appId),true);
        AppStatus status=parseStatus(body);
        if(status==null)throw new IOException("Unparseable app status from "+host+":"+PORT);
        return status;
    }

    /** {@code POST} (empty body) — launch/foreground whether cold or backgrounded. True on 2xx. */
    boolean launch()throws IOException{request("POST",applicationUrl(host,appId),false);return true;}

    /** {@code DELETE} — terminate the app. True on 2xx. */
    boolean stop()throws IOException{request("DELETE",applicationUrl(host,appId),false);return true;}

    /** {@code GET :8001/api/v2/} — the device-info body ({duid, wifiMac, PowerState, ...}); doubles as the reachability probe. */
    String deviceInfo()throws IOException{return request("GET",deviceInfoUrl(host),true);}

    /**
     * The idempotent "change the TV to the app" flow (§5): GET status — already visible is a
     * no-op; else POST and poll GET every {@link #OPEN_POLL_INTERVAL_MS} up to
     * {@link #OPEN_POLL_TIMEOUT_MS} for {@code visible:true}. Returns whether the app is
     * confirmed foregrounded. The initial GET's failure propagates (unreachable TV → caller
     * decides to WoL); poll-loop blips are tolerated.
     */
    boolean openApp()throws IOException,InterruptedException{
        AppStatus current=status();
        if(current.visible)return true;
        launch();
        long deadline=System.currentTimeMillis()+OPEN_POLL_TIMEOUT_MS;
        while(System.currentTimeMillis()<deadline){
            Thread.sleep(OPEN_POLL_INTERVAL_MS);
            try{if(status().visible)return true;}
            catch(IOException transientBlip){/* the set can drop a beat mid-foreground; keep polling until the deadline */}
        }
        return false;
    }

    private String request(String method,String url,boolean readBody)throws IOException{
        HttpURLConnection connection=(HttpURLConnection)new URL(url).openConnection();
        try{
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestMethod(method);
            connection.setUseCaches(false);
            if("POST".equals(method)){
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(0);
                connection.getOutputStream().close();
            }
            int code=connection.getResponseCode();
            if(code<200||code>=300)throw new HttpStatusException(code,method+" "+url+" -> HTTP "+code);
            if(!readBody)return null;
            InputStream input=connection.getInputStream();
            try{
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                byte[] buffer=new byte[4096];int count;
                while((count=input.read(buffer))>=0){
                    bytes.write(buffer,0,count);
                    if(bytes.size()>MAX_BODY_BYTES)throw new IOException("Response body exceeded "+MAX_BODY_BYTES+" bytes");
                }
                return new String(bytes.toByteArray(),"UTF-8");
            }finally{try{input.close();}catch(IOException ignored){}}
        }finally{connection.disconnect();}
    }
}
