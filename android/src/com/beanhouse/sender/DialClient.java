package com.beanhouse.sender;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Minimal DIAL v2.2 client (cycle 7 #14/#28 — DIAL-ASSESSMENT.md). The TV's DIAL REST base is
 * {@code http://<tv>:8080/ws/app/<AppName>}: GET feature-detects (200 = registered), POST with a
 * form payload launches + deep-links (YouTube {@code v=<videoId>}, Netflix {@code v=<titleId>}),
 * DELETE {@code /run} stops. No SSDP — the TV address is already known; DIAL control is plain
 * HTTP reachable under exactly the same conditions as the :8001/:8002 planes. No token applies
 * on :8080. Blocking — call from the TvControl worker only.
 */
final class DialClient {
    static final int DIAL_PORT=8080;
    private static final int TIMEOUT_MS=4000;
    private final String host;

    DialClient(String host){this.host=host;}

    /** 200 = the app is DIAL-registered on this panel; 404 = not offered (fall back to the browser). */
    boolean isAvailable(String app)throws IOException{
        HttpURLConnection connection=open(app,"GET");
        try{
            int code=connection.getResponseCode();
            LogStore.i("dial","dial_state",null,"app="+app+" http="+code);
            return code==200;
        }finally{connection.disconnect();}
    }

    /** Launch + deep-link: POST the form payload; 200/201 = accepted. */
    boolean launch(String app,String payload)throws IOException{
        HttpURLConnection connection=open(app,"POST");
        try{
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
            byte[] body=(payload==null?"":payload).getBytes("UTF-8");
            connection.setFixedLengthStreamingMode(body.length);
            OutputStream out=connection.getOutputStream();
            out.write(body);out.flush();out.close();
            int code=connection.getResponseCode();
            LogStore.i("dial","dial_launch",null,"app="+app+" http="+code+" payloadLen="+body.length);
            return code==200||code==201;
        }finally{connection.disconnect();}
    }

    private HttpURLConnection open(String app,String method)throws IOException{
        if(!validAppName(app))throw new IOException("Invalid DIAL app name");
        HttpURLConnection connection=(HttpURLConnection)new URL("http://"+host+":"+DIAL_PORT+"/ws/app/"+app).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);connection.setReadTimeout(TIMEOUT_MS);
        connection.setRequestMethod(method);
        return connection;
    }

    /** DIAL app names ride into a URL path: letters/digits only, bounded. */
    static boolean validAppName(String app){
        if(app==null||app.length()==0||app.length()>32)return false;
        for(int i=0;i<app.length();i++){
            char c=app.charAt(i);
            if(!((c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')))return false;
        }
        return true;
    }
}
