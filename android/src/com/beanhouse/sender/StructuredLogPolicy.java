package com.beanhouse.sender;

import java.net.URI;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

public final class StructuredLogPolicy {
    public static final int MAX_TEXT=4096;
    public static final int MAX_DETAIL=1024;
    public static final int MAX_DEDUP_KEYS=256;
    public static final long DEDUP_WINDOW_MS=5000;
    private static final Pattern SECRET=Pattern.compile("(?i)(authorization|proxy-authorization|cookie|set-cookie|password|passwd|secret|token|credential|api[-_]?key)([\"']?\\s*[:=]\\s*[\"']?)([^\"'\\s,;}]+)");
    private static final Pattern QUERY_SECRET=Pattern.compile("(?i)([?&](?:authorization|password|secret|token|credential|api[-_]?key)=)([^&#\\s]+)");
    private static final Pattern BEARER=Pattern.compile("(?i)\\bbearer\\s+[A-Za-z0-9._~+/-]+=*");
    private static final Pattern LOCAL_URI=Pattern.compile("(?i)\\b(?:content|file)://[^\\s,;]+|\\b(?:content|file)%3a%2f%2f[^\\s,;]+|/(?:storage/(?:emulated|self)|sdcard|data/(?:user(?:/[0-9]+)?|data)|mnt/(?:media_rw|runtime))/[^\\s,;]+");
    private static final Pattern NETWORK_VALUE=Pattern.compile("(?i)\\b(hosts?|targets?|endpoint|remote|address)(\\s*[:=]\\s*)(\\[[^\\]\\r\\n]*\\]|[^\\s,;]+)");
    private static final Pattern NETWORK_URL=Pattern.compile("(?i)https?://[^/\\s,;]+(?:/[^\\s,;]*)?");
    private static final Pattern IPV4=Pattern.compile("\\b(?:[0-9]{1,3}\\.){3}[0-9]{1,3}\\b");

    private StructuredLogPolicy(){}

    public static String sanitize(String value){return sanitize(value,MAX_TEXT);}
    public static String sanitizeDetail(String value){return sanitize(value,MAX_DETAIL);}
    private static String sanitize(String value,int limit){if(value==null)return null;String safe=BEARER.matcher(value).replaceAll("Bearer [redacted]");safe=SECRET.matcher(safe).replaceAll("$1$2[redacted]");safe=QUERY_SECRET.matcher(safe).replaceAll("$1[redacted]");safe=LOCAL_URI.matcher(safe).replaceAll("[uri]");safe=NETWORK_VALUE.matcher(safe).replaceAll("$1$2[redacted]");safe=NETWORK_URL.matcher(safe).replaceAll("[endpoint]");safe=IPV4.matcher(safe).replaceAll("[host]");safe=safe.replace('\n',' ').replace('\r',' ');return safe.length()<=limit?safe:safe.substring(0,limit)+"…[truncated]";}

    /** Cycle-7 DEBUG gate: verbose events emit iff the build is debuggable OR the persisted diagnostic toggle is on. Pure, host-testable. */
    public static boolean debugEnabled(boolean verboseLogcat,boolean persistedToggle){return verboseLogcat||persistedToggle;}

    public static String correlationId(String value){if(value==null||value.trim().length()==0)return null;return "id-"+digest(value.trim()).substring(0,16);}
    public static String requestId(String value){if(value==null||value.trim().length()==0)return null;String safe=value.trim().toLowerCase(Locale.US);return safe.matches("[a-z0-9-]{8,64}")?safe:correlationId(safe);}
    public static String route(String value){if(value==null)return null;String safe=sanitizeDetail(value).replaceAll("[?#].*$","");return safe.length()==0?null:safe;}
    public static String endpoint(String value){if(value==null||value.trim().length()==0)return null;String raw=value.trim();try{URI uri;try{uri=new URI(raw);}catch(Exception bareAuthority){uri=new URI("//"+raw);}   // bare "192.0.2.5:8787" is not a valid URI (scheme cannot start with a digit) — parse it as an authority so the host still hashes to a stable ref (cycle-7 logging spec §0)
        if(uri.getHost()==null&&!raw.contains("://"))uri=new URI("//"+raw);if(uri.getHost()!=null){StringBuilder safe=new StringBuilder();if(uri.getScheme()!=null)safe.append(uri.getScheme().toLowerCase(Locale.US)).append("://");safe.append("host-").append(digest(uri.getHost().toLowerCase(Locale.US)).substring(0,12));if(uri.getPort()>=0)safe.append(':').append(uri.getPort());return safe.toString();}}catch(Exception ignored){}return sanitizeDetail(raw.replaceAll("[?#].*$",""));}
    private static String digest(String value){try{MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] bytes=digest.digest(value.getBytes("UTF-8"));StringBuilder out=new StringBuilder();for(byte item:bytes)out.append(String.format(Locale.US,"%02x",item&255));return out.toString();}catch(Exception ignored){return "00000000000000000000000000000000";}}

    public static final class Decision { public final boolean emit;public final int suppressed;Decision(boolean allowed,int count){emit=allowed;suppressed=count;} }
    private static final class Seen {long at;int suppressed;Seen(long when){at=when;}}
    public static final class Deduplicator {
        private final LinkedHashMap<String,Seen> seen=new LinkedHashMap<String,Seen>(32,.75f,true);
        public synchronized Decision decide(String key,long now){String safe=key==null?"unknown":sanitizeDetail(key);Seen prior=seen.get(safe);if(prior!=null&&now-prior.at<DEDUP_WINDOW_MS){prior.suppressed++;return new Decision(false,prior.suppressed);}int suppressed=prior==null?0:prior.suppressed;seen.put(safe,new Seen(now));while(seen.size()>MAX_DEDUP_KEYS){java.util.Iterator<Map.Entry<String,Seen>> iterator=seen.entrySet().iterator();iterator.next();iterator.remove();}return new Decision(true,suppressed);}
        public synchronized int size(){return seen.size();}
    }
}
