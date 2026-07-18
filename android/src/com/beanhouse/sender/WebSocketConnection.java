package com.beanhouse.sender;

import android.os.SystemClock;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Reusable hand-rolled RFC6455 WebSocket transport: connect + upgrade, masked frames,
 * ping/pong heartbeat, fragment reassembly, multi-host failover, {@link ReconnectBackoff}
 * with jitter, epoch fencing, and a single-threaded writer. Lifted verbatim from the
 * original {@code SignalClient} so a second client (the Samsung TV remote, later) can reuse
 * the same battle-tested transport by subclassing and overriding {@link #createSocket()}.
 *
 * <p>Behavior is identical to the pre-extraction SignalClient for the sender plane: the
 * signaling log component, thread names, path, and heartbeat cadence are all supplied by the
 * subclass so nothing about the live transfer flow changes.
 */
class WebSocketConnection {
    interface Listener { void onOpen(); void onMessage(String message); void onClosed(); }
    /** Cycle-7 logging spec §6: optional owner-supplied correlation suffix (room_ref / was_registered / app_session / plane counters) appended to disconnect + session-summary lines. */
    interface DiagnosticContext { String describe(); }
    private static final String WS_GUID="258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_FRAME_BYTES=1024*1024;
    private static final int WRITER_QUEUE_CAPACITY=64;
    private static final long HEARTBEAT_INTERVAL_SECONDS=20;
    private final String[] hosts;private final int port;private final String path,logComponent;private final Listener listener;private volatile String activeHost;
    private final SecureRandom random=new SecureRandom();
    private final AtomicInteger threadNumber=new AtomicInteger();
    private final ThreadPoolExecutor writer;
    private final ScheduledExecutorService heartbeat;
    private final ReconnectBackoff reconnectBackoff=new ReconnectBackoff();
    // Dedicated frame-write monitor so send() never contends with a blocking socket write. send()
    // runs on the MAIN thread (sendAppCommand contract); writeFrame runs on the writer thread and
    // the read-loop thread (pong/close echoes). Locking on `this` used to expose main to a stalled
    // TCP write for up to the 75 s read timeout — an ANR at 5 s (C1).
    private final Object writeLock=new Object();
    private final Map<String,String> endpointFailures=new HashMap<String,String>();
    private volatile boolean running,connected;private volatile String connectedLocalIpv4="";private volatile Socket socket;private volatile OutputStream out;private volatile Thread loopThread;private volatile long connectionEpoch,connectedAt,lastReceivedAt,lastPingAt,lastPongAt;private String lastConnectFailureSignature;private int repeatedConnectFailures;
    // Pong-seen safety (#19): the missed-pong watchdog only arms once THIS connection proved it
    // pongs at all — the Samsung TV channel may never pong and must not be false-killed.
    private volatile boolean pongSeen;private volatile long pongSkipLoggedEpoch;
    // Cycle-7 logging spec §6: per-connection frame counters for the session_summary line.
    private volatile long framesRx,framesTx;
    private volatile DiagnosticContext diagnosticContext;
    void setDiagnosticContext(DiagnosticContext context){diagnosticContext=context;}
    private String contextSuffix(){DiagnosticContext context=diagnosticContext;if(context==null)return "";try{String described=context.describe();return described==null||described.length()==0?"":" "+described;}catch(Exception ignored){return "";}}

    WebSocketConnection(String[] hosts,int port,String path,String logComponent,final String threadPrefix,Listener listener){
        this.hosts=hosts==null?new String[0]:hosts.clone();this.port=port;this.path=path;this.logComponent=logComponent;this.listener=listener;this.activeHost=this.hosts.length>0?this.hosts[0]:null;
        this.writer=new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<Runnable>(WRITER_QUEUE_CAPACITY),new ThreadFactory(){public Thread newThread(Runnable task){Thread thread=new Thread(task,threadPrefix+"Writer-"+threadNumber.incrementAndGet());thread.setDaemon(true);return thread;}},new ThreadPoolExecutor.AbortPolicy());
        this.heartbeat=Executors.newSingleThreadScheduledExecutor(new ThreadFactory(){public Thread newThread(Runnable task){Thread thread=new Thread(task,threadPrefix+"Heartbeat");thread.setDaemon(true);return thread;}});
        this.threadName=threadPrefix;
    }
    private final String threadName;

    /** Overridable socket factory; the sender plane uses a plain {@link Socket}, the TV plane an {@code SSLSocket}. */
    protected Socket createSocket()throws Exception{return new Socket();}

    /**
     * Overridable per-connect request path. The sender plane's path is fixed; the TV plane's path
     * carries a {@code token} query parameter that appears/changes after the on-TV pairing Allow,
     * so it must be recomputed on every connect attempt rather than frozen at construction.
     */
    protected String requestPath(){return path;}

    void start(){if(running)return;running=true;LogStore.i(logComponent,"client_start",null,"targets="+Arrays.toString(hosts)+" port="+port);heartbeat.scheduleAtFixedRate(new Runnable(){public void run(){heartbeatTick();}},HEARTBEAT_INTERVAL_SECONDS,HEARTBEAT_INTERVAL_SECONDS,TimeUnit.SECONDS);Thread thread=new Thread(new Runnable(){public void run(){loop();}},threadName);loopThread=thread;thread.start();}
    void stop(){running=false;connected=false;LogStore.i(logComponent,"client_stop",null,"Stopping signaling client");heartbeat.shutdownNow();writer.shutdownNow();closeSocket();Thread thread=loopThread;if(thread!=null)thread.interrupt();}

    private void loop(){Throwable lastFailure=null;while(running){long epochBefore=connectionEpoch;int upcomingFailure=reconnectBackoff.failureCount()+1;if(ReconnectBackoff.shouldLogFailure(upcomingFailure))LogStore.i(logComponent,"connect_attempt",null,"consecutiveFailure="+upcomingFailure+" targets="+hosts.length);Throwable failure=null;try{connect();readLoop();}catch(Throwable error){failure=lastFailure=error;}boolean opened=connectionEpoch!=epochBefore;long lifetime=opened&&connectedAt>0?Math.max(0,SystemClock.elapsedRealtime()-connectedAt):-1;connected=false;closeSocket();if(!running)break;if(opened)try{listener.onClosed();}catch(Throwable callbackError){LogStore.e(logComponent,"closed_callback_failed",null,"Signaling close callback failed",callbackError);}if(failure==null)failure=lastFailure=new IOException("Signaling read loop ended while the client was running");if(opened&&reconnectBackoff.resetAfterConnection(lifetime)){lastConnectFailureSignature=null;repeatedConnectFailures=0;LogStore.i(logComponent,"reconnect_backoff_reset",null,"stableConnectionMs="+lifetime);}long delay=ReconnectBackoff.capForForeground(reconnectBackoff.nextDelay(random.nextDouble()),foregrounded);int failures=reconnectBackoff.failureCount();logDisconnect(failure,opened,failures);if(opened)LogStore.i(logComponent,"session_summary",null,"connectedMs="+lifetime+" framesRx="+framesRx+" framesTx="+framesTx+contextSuffix());else if(ReconnectBackoff.shouldLogFailure(failures))LogStore.w(logComponent,"endpoint_rotation_exhausted",null,"endpointsTried="+hosts.length+" lastErrorClass="+failure.getClass().getSimpleName()+" nextDelayMs="+delay+" consecutiveFailures="+failures);if(ReconnectBackoff.shouldLogFailure(failures))LogStore.i(logComponent,"reconnect_scheduled",null,"consecutiveFailures="+failures+" delayMs="+delay+" capMs="+ReconnectBackoff.MAX_DELAY_MS);if(!waitForRetry(delay))break;}if(Thread.currentThread()==loopThread)loopThread=null;LogStore.i(logComponent,"client_loop_finished",null,"running="+running+failureSummary(lastFailure));}
    // An interrupt while running means "wake and retry NOW" (nudge()), not "die forever": return
    // running so the loop reconnects immediately; only a stop() (running=false) exits. Clearing the
    // interrupt is deliberate — re-raising it used to kill signaling permanently on any stray
    // interrupt (H4).
    private boolean waitForRetry(long delayMs){try{Thread.sleep(delayMs);}catch(InterruptedException wakeOrStop){/* fall through: running decides */}return running;}

    /** Break the backoff sleep so a network-recovery / foreground event reconnects immediately (H3). */
    void nudge(){if(running&&!connected){Thread thread=loopThread;if(thread!=null)thread.interrupt();}}

    // Foreground backoff cap (M1): while the app is foregrounded, the effective reconnect delay is
    // bounded (~15 s) even if every nudge path is missed — the remote must never sit dead for minutes.
    private volatile boolean foregrounded;
    void setForegrounded(boolean fg){
        if(foregrounded==fg)return;
        foregrounded=fg;
        LogStore.i(logComponent,"backoff_cap_changed",null,"foregrounded="+fg+" capMs="+(fg?ReconnectBackoff.FOREGROUND_MAX_DELAY_MS:ReconnectBackoff.MAX_DELAY_MS));
        if(fg)nudge();   // returning to the foreground also breaks any in-flight long sleep
    }
    private void connect()throws Exception{
        Exception last=null;int preferred=0;for(int i=0;i<hosts.length;i++)if(hosts[i].equals(activeHost)){preferred=i;break;}
        StringBuilder failedBefore=new StringBuilder();
        for(int offset=0;offset<hosts.length;offset++){String candidate=hosts[(preferred+offset)%hosts.length];try{connectCandidate(candidate);activeHost=candidate;String prior=endpointFailures.remove(candidate);if(prior!=null)LogStore.i(logComponent,"endpoint_recovered",null,"target="+candidate+":"+port);
            // Spec §1: attempt_offset>0 is the stale-host smoking gun — the configured favorite is dead and a fallback answered.
            LogStore.i(logComponent,"connected",null,"endpoint="+StructuredLogPolicy.endpoint(candidate+":"+port)+" attemptOffset="+offset+" failedBefore=["+failedBefore+"] epoch="+connectionEpoch);
            return;}catch(Exception error){last=error;closeSocket();logEndpointFailure(candidate,error);if(failedBefore.length()>0)failedBefore.append(',');failedBefore.append(StructuredLogPolicy.endpoint(candidate+":"+port));}}
        throw last==null?new IOException("No signaling endpoints configured"):last;
    }
    private void logEndpointFailure(String host,Exception error){String signature=error.getClass().getSimpleName()+":"+String.valueOf(error.getMessage());String previous=endpointFailures.put(host,signature);if(!signature.equals(previous))LogStore.w(logComponent,"endpoint_unhealthy",null,"target="+host+":"+port+" error="+signature);}
    private void connectCandidate(String host)throws Exception{
        Socket created=createSocket();socket=created;created.connect(new InetSocketAddress(host,port),4500);created.setKeepAlive(true);created.setTcpNoDelay(true);created.setSoTimeout(75000);InputStream input=created.getInputStream();OutputStream output=created.getOutputStream();out=output;
        byte[] keyBytes=new byte[16];random.nextBytes(keyBytes);String key=Base64.encodeToString(keyBytes,Base64.NO_WRAP);String request="GET "+requestPath()+" HTTP/1.1\r\nHost: "+host+":"+port+"\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: "+key+"\r\nSec-WebSocket-Version: 13\r\n\r\n";output.write(request.getBytes("US-ASCII"));output.flush();String headers=readHttpHeaders(input);validateUpgrade(headers,key);
        if(!running){try{created.close();}catch(Exception ignored){}throw new SocketException("Signaling client stopped during WebSocket upgrade");}InetAddress local=created.getLocalAddress();connectedLocalIpv4=local instanceof Inet4Address&&SourceRoutePolicy.usableIpv4(local.getHostAddress())?local.getHostAddress():"";connectionEpoch++;connected=true;pongSeen=false;framesRx=framesTx=0;connectedAt=lastReceivedAt=lastPongAt=SystemClock.elapsedRealtime();lastPingAt=0;LogStore.i(logComponent,"websocket_open",null,"target="+host+":"+port+" epoch="+connectionEpoch+" localRouteClass="+SourceRoutePolicy.routeClass(connectedLocalIpv4));if(running)listener.onOpen();
    }
    private String readHttpHeaders(InputStream input)throws IOException{ByteArrayOutputStream bytes=new ByteArrayOutputStream();int matched=0;while(bytes.size()<16384){int value=input.read();if(value<0)throw new EOFException("EOF during WebSocket upgrade");bytes.write(value);if((matched==0&&value=='\r')||(matched==1&&value=='\n')||(matched==2&&value=='\r')||(matched==3&&value=='\n')){matched++;if(matched==4)return new String(bytes.toByteArray(),"US-ASCII");}else matched=value=='\r'?1:0;}throw new IOException("WebSocket upgrade headers exceeded 16 KB");}
    private void validateUpgrade(String headers,String key)throws Exception{String[] lines=headers.split("\r\n");if(lines.length==0||lines[0].indexOf(" 101 ")<0)throw new IOException("Upgrade failed: "+(lines.length==0?"empty response":lines[0]));String accept=null;for(String line:lines){int colon=line.indexOf(':');if(colon>0&&"sec-websocket-accept".equals(line.substring(0,colon).trim().toLowerCase(Locale.US)))accept=line.substring(colon+1).trim();}String expected=Base64.encodeToString(MessageDigest.getInstance("SHA-1").digest((key+WS_GUID).getBytes("US-ASCII")),Base64.NO_WRAP);if(!expected.equals(accept))throw new IOException("Invalid Sec-WebSocket-Accept header");}

    private void readLoop()throws Exception{
        InputStream input=socket.getInputStream();ByteArrayOutputStream fragmented=null;int fragmentedOpcode=0;
        while(running&&connected){int first=input.read();if(first<0)throw new EOFException("Remote socket EOF");int second=readByte(input);boolean fin=(first&128)!=0,masked=(second&128)!=0;int opcode=first&15;if((first&112)!=0)throw new IOException("Unsupported WebSocket RSV bits");long length=second&127;if(length==126)length=((long)readByte(input)<<8)|readByte(input);else if(length==127){length=0;for(int i=0;i<8;i++)length=(length<<8)|readByte(input);if(length<0)throw new IOException("Invalid 64-bit frame length");}if(length>MAX_FRAME_BYTES)throw new IOException("Frame too large: "+length);if(opcode>=8&&(!fin||length>125))throw new IOException("Invalid control frame");byte[] mask=masked?new byte[]{(byte)readByte(input),(byte)readByte(input),(byte)readByte(input),(byte)readByte(input)}:null;byte[] payload=new byte[(int)length];readFully(input,payload);if(mask!=null)Rfc6455.unmask(payload,mask);lastReceivedAt=SystemClock.elapsedRealtime();
            if(opcode==8){int code=payload.length>=2?((payload[0]&255)<<8)|(payload[1]&255):1005;String reason=payload.length>2?new String(payload,2,payload.length-2,"UTF-8"):"";LogStore.w(logComponent,"close_frame_received",null,"code="+code+" reason="+reason);try{writeFrame(8,payload,connectionEpoch);}catch(Exception ignored){}throw new RemoteCloseException(code,reason);}
            if(opcode==9){LogStore.i(logComponent,"ping_received",null,"bytes="+payload.length);writeFrame(10,payload,connectionEpoch);continue;}
            if(opcode==10){lastPongAt=SystemClock.elapsedRealtime();pongSeen=true;LogStore.i(logComponent,"pong_received",null,"rttMs="+(lastPingAt>0?lastPongAt-lastPingAt:-1));continue;}
            if(opcode==0){if(fragmented==null)throw new IOException("Unexpected continuation frame");fragmented.write(payload);if(fragmented.size()>MAX_FRAME_BYTES)throw new IOException("Fragmented message too large");if(fin){deliverMessage(fragmentedOpcode,fragmented.toByteArray());fragmented=null;fragmentedOpcode=0;}continue;}
            if(opcode!=1&&opcode!=2)throw new IOException("Unsupported WebSocket opcode "+opcode);if(fragmented!=null)throw new IOException("New data frame during fragmented message");if(fin)deliverMessage(opcode,payload);else{fragmentedOpcode=opcode;fragmented=new ByteArrayOutputStream();fragmented.write(payload);}
        }
    }
    private void deliverMessage(int opcode,byte[] payload){if(!running||!connected)return;framesRx++;LogStore.debug(logComponent,"frame_received",null,"opcode="+opcode+" bytes="+payload.length);if(opcode==1)listener.onMessage(new String(payload,java.nio.charset.Charset.forName("UTF-8")));else LogStore.w(logComponent,"binary_frame_ignored",null,"bytes="+payload.length);}

    /** Normal frame — logs a per-frame {@code message_sent} INFO. NOT synchronized: enqueue only (C1). */
    boolean send(final String text){return send(text,false);}
    /**
     * High-rate frame (pointer moves, volume-key repeats) — skips the per-frame INFO event so a
     * 40 Hz drag can't turn the structured logger into a file-I/O storm (P0-2). Failures still log.
     */
    boolean sendQuiet(final String text){return send(text,true);}
    private boolean send(final String text,final boolean quiet){if(!running||!connected)return false;final byte[] payload;try{payload=text.getBytes("UTF-8");}catch(Exception error){return false;}final long epoch=connectionEpoch;try{writer.execute(new Runnable(){public void run(){try{writeFrame(1,payload,epoch);framesTx++;LogStore.debug(logComponent,"frame_sent",null,"opcode=1 bytes="+payload.length+" epoch="+epoch);if(!quiet)LogStore.i(logComponent,"message_sent",null,"bytes="+payload.length+" epoch="+epoch);}catch(Exception error){failWrite(epoch,"message_write_failed",payload.length,error);}}});return true;}catch(RejectedExecutionException error){LogStore.w(logComponent,"message_rejected",null,"bytes="+payload.length+" running="+running);return false;}}
    String activeHost(){return activeHost;}
    /** Local IPv4 selected by the kernel for the live signaling socket; never a guessed interface. */
    String connectedLocalIpv4(){return connected?connectedLocalIpv4:"";}
    /** Socket truth for the offline UX (#20): the WebSocket is OPEN right now (not merely "a client object exists"). */
    boolean isConnected(){return connected;}
    private void heartbeatTick(){
        if(!running||!connected)return;
        final long now=SystemClock.elapsedRealtime();
        // Pong watchdog: a ping we sent went unanswered past the grace window → the socket is
        // silently dead (doze / Wi-Fi blip / no FIN). Drop it so the read loop unblocks and the
        // reconnect starts, instead of waiting out the 75 s read timeout (H3).
        if(HeartbeatPolicy.linkDead(pongSeen,lastPingAt,lastPongAt,now,HEARTBEAT_INTERVAL_SECONDS*1000)){
            LogStore.w(logComponent,"heartbeat_pong_timeout",null,"noPongForMs="+(now-lastPingAt)+" epoch="+connectionEpoch+"; forcing reconnect");
            connected=false;closeSocket();return;
        }
        // Traceable safety decision (#19): the raw timing says dead, but this connection has never
        // ponged (e.g. the Samsung TV channel) — the watchdog stays disarmed. Log once per epoch.
        if(!pongSeen&&HeartbeatPolicy.linkDead(lastPingAt,lastPongAt,now,HEARTBEAT_INTERVAL_SECONDS*1000)&&pongSkipLoggedEpoch!=connectionEpoch){
            pongSkipLoggedEpoch=connectionEpoch;
            LogStore.i(logComponent,"heartbeat_watchdog_disarmed",null,"noPongForMs="+(now-lastPingAt)+" epoch="+connectionEpoch+"; peer never ponged on this connection, keeping the link");
        }
        final long epoch=connectionEpoch;final byte[] payload=Long.toString(now).getBytes(java.nio.charset.Charset.forName("US-ASCII"));try{writer.execute(new Runnable(){public void run(){try{writeFrame(9,payload,epoch);lastPingAt=SystemClock.elapsedRealtime();LogStore.i(logComponent,"heartbeat_sent",null,"epoch="+epoch+" idleRxMs="+(lastPingAt-lastReceivedAt));}catch(Exception error){failWrite(epoch,"heartbeat_write_failed",payload.length,error);}}});}catch(RejectedExecutionException ignored){}}
    private void writeFrame(int opcode,byte[] payload,long epoch)throws IOException{
        synchronized(writeLock){
            OutputStream target=out;Socket current=socket;
            if(!connected||epoch!=connectionEpoch||target==null||current==null||current.isClosed())throw new IOException("WebSocket is not connected for epoch "+epoch);
            byte[] mask=new byte[4];random.nextBytes(mask);
            byte[] frame=Rfc6455.encodeClientFrame(opcode,payload,mask);
            target.write(frame);target.flush();
        }
    }
    private void failWrite(long epoch,String event,int bytes,Exception error){if(epoch!=connectionEpoch)return;LogStore.e(logComponent,event,null,"bytes="+bytes+" epoch="+epoch,error);connected=false;closeSocket();}
    private void logDisconnect(Throwable error,boolean opened,int failureCount){long now=SystemClock.elapsedRealtime(),lifetime=opened&&connectedAt>0?now-connectedAt:-1,rxAge=opened&&lastReceivedAt>0?now-lastReceivedAt:-1,pongAge=opened&&lastPongAt>0?now-lastPongAt:-1;String detail="target="+activeHost+":"+port+" connectedMs="+lifetime+" lastRxMs="+rxAge+" lastPongMs="+pongAge+failureSummary(error)+contextSuffix();if(opened){if(error instanceof RemoteCloseException||error instanceof EOFException||error instanceof SocketException)LogStore.w(logComponent,"connection_closed",null,detail);else LogStore.e(logComponent,"connection_failed",null,detail,error);return;}String signature=activeHost+"|"+error.getClass().getName()+"|"+String.valueOf(error.getMessage());if(!signature.equals(lastConnectFailureSignature)){lastConnectFailureSignature=signature;repeatedConnectFailures=1;LogStore.e(logComponent,"connection_failed",null,detail,error);}else{repeatedConnectFailures++;if(ReconnectBackoff.shouldLogFailure(failureCount))LogStore.w(logComponent,"connection_failure_repeated",null,detail+" repeated="+repeatedConnectFailures+" consecutiveFailures="+failureCount);}}
    private String failureSummary(Throwable error){return error==null?"":" errorType="+error.getClass().getSimpleName()+" error="+String.valueOf(error.getMessage());}
    private void closeSocket(){Socket current=socket;socket=null;out=null;connectedLocalIpv4="";int discarded=writer.getQueue().size();writer.getQueue().clear();if(discarded>0)LogStore.w(logComponent,"stale_writes_discarded",null,"Discarded "+discarded+" queued writes from a closed connection epoch");if(current!=null)try{current.close();}catch(Exception error){LogStore.w(logComponent,"socket_close_failed",null,String.valueOf(error));}}
    private static int readByte(InputStream input)throws IOException{int value=input.read();if(value<0)throw new EOFException("EOF inside WebSocket frame");return value;}
    private static void readFully(InputStream input,byte[] data)throws IOException{int offset=0,count;while(offset<data.length&&(count=input.read(data,offset,data.length-offset))>=0)offset+=count;if(offset<data.length)throw new EOFException("EOF inside WebSocket payload at "+offset+" of "+data.length);}
    private static final class RemoteCloseException extends IOException{final int code;RemoteCloseException(int code,String reason){super("Remote close "+code+(reason.length()>0?": "+reason:""));this.code=code;}}
}
