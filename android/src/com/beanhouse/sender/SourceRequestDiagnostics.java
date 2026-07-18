package com.beanhouse.sender;

/** Bounded, aggregate diagnostics for high-volume source browsing. */
public final class SourceRequestDiagnostics {
    public static final int HTTP_BATCH_SIZE=20;
    public static final int THUMBNAIL_BATCH_SIZE=10;
    public static final int DISPLAY_BATCH_SIZE=5;
    public static final long MAX_WINDOW_MS=10000;

    public static final class HttpSnapshot {
        public final int requests,catalog,thumbnail,media,probe,hash,failures;
        public final long windowMs,queueTotalMs,queueMaxMs,serveTotalMs,serveMaxMs;
        HttpSnapshot(int requests,int catalog,int thumbnail,int media,int probe,int hash,int failures,long windowMs,long queueTotalMs,long queueMaxMs,long serveTotalMs,long serveMaxMs){this.requests=requests;this.catalog=catalog;this.thumbnail=thumbnail;this.media=media;this.probe=probe;this.hash=hash;this.failures=failures;this.windowMs=windowMs;this.queueTotalMs=queueTotalMs;this.queueMaxMs=queueMaxMs;this.serveTotalMs=serveTotalMs;this.serveMaxMs=serveMaxMs;}
        public long queueAverageMs(){return requests==0?0:queueTotalMs/requests;}
        public long serveAverageMs(){return requests==0?0:serveTotalMs/requests;}
    }

    public static final class ThumbnailSnapshot {
        public final int requests,served,busy,invalid,unavailable,failed,memoryFailed;
        public final long windowMs,waitTotalMs,waitMaxMs,decodeTotalMs,decodeMaxMs,responseTotalMs,responseMaxMs,bytes;
        ThumbnailSnapshot(int requests,int served,int busy,int invalid,int unavailable,int failed,int memoryFailed,long windowMs,long waitTotalMs,long waitMaxMs,long decodeTotalMs,long decodeMaxMs,long responseTotalMs,long responseMaxMs,long bytes){this.requests=requests;this.served=served;this.busy=busy;this.invalid=invalid;this.unavailable=unavailable;this.failed=failed;this.memoryFailed=memoryFailed;this.windowMs=windowMs;this.waitTotalMs=waitTotalMs;this.waitMaxMs=waitMaxMs;this.decodeTotalMs=decodeTotalMs;this.decodeMaxMs=decodeMaxMs;this.responseTotalMs=responseTotalMs;this.responseMaxMs=responseMaxMs;this.bytes=bytes;}
        public long waitAverageMs(){return requests==0?0:waitTotalMs/requests;}
        public long decodeAverageMs(){return served==0?0:decodeTotalMs/served;}
        public long responseAverageMs(){return requests==0?0:responseTotalMs/requests;}
    }

    public static final class DisplaySnapshot {
        public final int requests,generated,cacheHits,busy,unavailable,failed,memoryFailed;
        public final long windowMs,generationTotalMs,generationMaxMs,responseTotalMs,responseMaxMs,bytes;
        DisplaySnapshot(int requests,int generated,int cacheHits,int busy,int unavailable,int failed,int memoryFailed,long windowMs,long generationTotalMs,long generationMaxMs,long responseTotalMs,long responseMaxMs,long bytes){this.requests=requests;this.generated=generated;this.cacheHits=cacheHits;this.busy=busy;this.unavailable=unavailable;this.failed=failed;this.memoryFailed=memoryFailed;this.windowMs=windowMs;this.generationTotalMs=generationTotalMs;this.generationMaxMs=generationMaxMs;this.responseTotalMs=responseTotalMs;this.responseMaxMs=responseMaxMs;this.bytes=bytes;}
        public long generationAverageMs(){return generated==0?0:generationTotalMs/generated;}
        public long responseAverageMs(){return requests==0?0:responseTotalMs/requests;}
    }

    private long httpWindowAt,thumbnailWindowAt,displayWindowAt;
    private int httpRequests,catalog,thumbnail,media,probe,hash,httpFailures;
    private long queueTotalMs,queueMaxMs,serveTotalMs,serveMaxMs;
    private int thumbnailRequests,thumbnailServed,thumbnailBusy,thumbnailInvalid,thumbnailUnavailable,thumbnailFailed,thumbnailMemoryFailed;
    private long waitTotalMs,waitMaxMs,decodeTotalMs,decodeMaxMs,responseTotalMs,responseMaxMs,thumbnailBytes;
    private int displayRequests,displayGenerated,displayCacheHits,displayBusy,displayUnavailable,displayFailed,displayMemoryFailed;
    private long displayGenerationTotalMs,displayGenerationMaxMs,displayResponseTotalMs,displayResponseMaxMs,displayBytes;

    public SourceRequestDiagnostics(long now){httpWindowAt=now;thumbnailWindowAt=now;displayWindowAt=now;}

    public synchronized HttpSnapshot recordHttp(String route,long queueMs,long serveMs,boolean failed,long now){
        httpRequests++;if("CATALOG".equals(route))catalog++;else if("THUMBNAIL".equals(route))thumbnail++;else if("MEDIA".equals(route))media++;else if("PROBE".equals(route))probe++;else if("HASH".equals(route))hash++;if(failed)httpFailures++;
        queueMs=Math.max(0,queueMs);serveMs=Math.max(0,serveMs);queueTotalMs+=queueMs;queueMaxMs=Math.max(queueMaxMs,queueMs);serveTotalMs+=serveMs;serveMaxMs=Math.max(serveMaxMs,serveMs);
        if(httpRequests<HTTP_BATCH_SIZE&&now-httpWindowAt<MAX_WINDOW_MS)return null;
        HttpSnapshot snapshot=new HttpSnapshot(httpRequests,catalog,thumbnail,media,probe,hash,httpFailures,Math.max(0,now-httpWindowAt),queueTotalMs,queueMaxMs,serveTotalMs,serveMaxMs);httpWindowAt=now;httpRequests=catalog=thumbnail=media=probe=hash=httpFailures=0;queueTotalMs=queueMaxMs=serveTotalMs=serveMaxMs=0;return snapshot;
    }

    public synchronized ThumbnailSnapshot recordThumbnail(String outcome,long waitMs,long decodeMs,long responseMs,long bytes,long now){
        thumbnailRequests++;if("served".equals(outcome))thumbnailServed++;else if("busy".equals(outcome))thumbnailBusy++;else if("invalid".equals(outcome))thumbnailInvalid++;else if("unavailable".equals(outcome))thumbnailUnavailable++;else if("memory".equals(outcome))thumbnailMemoryFailed++;else thumbnailFailed++;
        waitMs=Math.max(0,waitMs);decodeMs=Math.max(0,decodeMs);responseMs=Math.max(0,responseMs);waitTotalMs+=waitMs;waitMaxMs=Math.max(waitMaxMs,waitMs);if("served".equals(outcome)){decodeTotalMs+=decodeMs;decodeMaxMs=Math.max(decodeMaxMs,decodeMs);thumbnailBytes+=Math.max(0,bytes);}responseTotalMs+=responseMs;responseMaxMs=Math.max(responseMaxMs,responseMs);
        if(thumbnailRequests<THUMBNAIL_BATCH_SIZE&&now-thumbnailWindowAt<MAX_WINDOW_MS)return null;
        ThumbnailSnapshot snapshot=new ThumbnailSnapshot(thumbnailRequests,thumbnailServed,thumbnailBusy,thumbnailInvalid,thumbnailUnavailable,thumbnailFailed,thumbnailMemoryFailed,Math.max(0,now-thumbnailWindowAt),waitTotalMs,waitMaxMs,decodeTotalMs,decodeMaxMs,responseTotalMs,responseMaxMs,thumbnailBytes);thumbnailWindowAt=now;thumbnailRequests=thumbnailServed=thumbnailBusy=thumbnailInvalid=thumbnailUnavailable=thumbnailFailed=thumbnailMemoryFailed=0;waitTotalMs=waitMaxMs=decodeTotalMs=decodeMaxMs=responseTotalMs=responseMaxMs=thumbnailBytes=0;return snapshot;
    }

    public synchronized DisplaySnapshot recordDisplay(String outcome,long generationMs,long responseMs,long bytes,long now){
        displayRequests++;if("generated".equals(outcome))displayGenerated++;else if("cache".equals(outcome))displayCacheHits++;else if("busy".equals(outcome))displayBusy++;else if("unavailable".equals(outcome))displayUnavailable++;else if("memory".equals(outcome))displayMemoryFailed++;else displayFailed++;
        generationMs=Math.max(0,generationMs);responseMs=Math.max(0,responseMs);if("generated".equals(outcome)){displayGenerationTotalMs+=generationMs;displayGenerationMaxMs=Math.max(displayGenerationMaxMs,generationMs);}if("generated".equals(outcome)||"cache".equals(outcome))displayBytes+=Math.max(0,bytes);displayResponseTotalMs+=responseMs;displayResponseMaxMs=Math.max(displayResponseMaxMs,responseMs);
        if(displayRequests<DISPLAY_BATCH_SIZE&&now-displayWindowAt<MAX_WINDOW_MS)return null;
        DisplaySnapshot snapshot=new DisplaySnapshot(displayRequests,displayGenerated,displayCacheHits,displayBusy,displayUnavailable,displayFailed,displayMemoryFailed,Math.max(0,now-displayWindowAt),displayGenerationTotalMs,displayGenerationMaxMs,displayResponseTotalMs,displayResponseMaxMs,displayBytes);displayWindowAt=now;displayRequests=displayGenerated=displayCacheHits=displayBusy=displayUnavailable=displayFailed=displayMemoryFailed=0;displayGenerationTotalMs=displayGenerationMaxMs=displayResponseTotalMs=displayResponseMaxMs=displayBytes=0;return snapshot;
    }
}
