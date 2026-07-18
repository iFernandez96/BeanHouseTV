package com.beanhouse.sender;

public final class SourceRequestDiagnosticsTest {
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        SourceRequestDiagnostics diagnostics=new SourceRequestDiagnostics(1000);
        SourceRequestDiagnostics.HttpSnapshot http=null;
        for(int i=0;i<20;i++)http=diagnostics.recordHttp(i<15?"THUMBNAIL":"CATALOG",i,100+i,i==19,2000+i);
        check(http!=null,"HTTP batch should flush at bounded size");
        check(http.requests==20&&http.thumbnail==15&&http.catalog==5&&http.failures==1,"HTTP route and failure counts");
        check(http.queueAverageMs()==9&&http.queueMaxMs==19,"HTTP queue latency summary");
        check(http.serveAverageMs()==109&&http.serveMaxMs==119,"HTTP service latency summary");

        SourceRequestDiagnostics.ThumbnailSnapshot thumbnails=null;
        for(int i=0;i<8;i++)thumbnails=diagnostics.recordThumbnail("served",i,20+i,40+i,1000,3000+i);
        thumbnails=diagnostics.recordThumbnail("busy",0,0,3,0,3009);
        thumbnails=diagnostics.recordThumbnail("failed",0,0,9,0,3010);
        check(thumbnails!=null,"thumbnail batch should flush at bounded size");
        check(thumbnails.requests==10&&thumbnails.served==8&&thumbnails.busy==1&&thumbnails.failed==1,"thumbnail outcome counts");
        check(thumbnails.decodeAverageMs()==23&&thumbnails.decodeMaxMs==27&&thumbnails.bytes==8000,"thumbnail decode and byte summary");

        SourceRequestDiagnostics.DisplaySnapshot displays=null;
        displays=diagnostics.recordDisplay("generated",200,220,400000,4000);
        displays=diagnostics.recordDisplay("cache",0,8,400000,4001);
        displays=diagnostics.recordDisplay("busy",0,3,0,4002);
        displays=diagnostics.recordDisplay("memory",180,190,0,4003);
        displays=diagnostics.recordDisplay("failed",100,110,0,4004);
        check(displays!=null,"display batch should flush independently");
        check(displays.requests==5&&displays.generated==1&&displays.cacheHits==1&&displays.busy==1&&displays.memoryFailed==1&&displays.failed==1,"display outcomes stay distinct");
        check(displays.generationAverageMs()==200&&displays.generationMaxMs==200&&displays.bytes==800000,"display generation and response bytes");

        SourceRequestDiagnostics timed=new SourceRequestDiagnostics(0);
        check(timed.recordHttp("CATALOG",2,5,false,10000)!=null,"low-volume window should eventually flush");
        System.out.println("SourceRequestDiagnosticsTest passed");
    }
}
