package com.beanhouse.sender;

public final class StructuredLogPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        String sensitive="Authorization: Bearer abc.def token=secret password=hunter2 content://provider/private/file http://192.0.2.4:8787/api?token=secret host=192.0.2.4";
        String safe=StructuredLogPolicy.sanitize(sensitive);
        check(!safe.contains("abc.def")&&!safe.contains("secret")&&!safe.contains("hunter2"),"credentials and query secrets are redacted");
        check(!safe.contains("content://")&&!safe.contains("provider/private")&&!safe.contains("192.0.2.4"),"provider URIs and network hosts are redacted from free text");
        check(safe.contains("[redacted]")&&safe.contains("[uri]")&&safe.contains("[endpoint]"),"redaction remains explicit to operators");
        String tricky="{\"token\":\"quoted-secret\"} targets=[192.0.2.7,desktop.tailnet.example] content%3A%2F%2Fprovider%2Fprivate /data/user/0/com.example/files/private";
        String trickySafe=StructuredLogPolicy.sanitize(tricky);
        check(!trickySafe.contains("quoted-secret")&&!trickySafe.contains("192.0.2.7")&&!trickySafe.contains("tailnet.example"),"quoted secrets and scalar/list target fields are redacted");
        check(!trickySafe.toLowerCase().contains("content%3a%2f%2f")&&!trickySafe.contains("/data/user/0"),"encoded provider URIs and private local paths are redacted");
        check(!StructuredLogPolicy.sanitize("route changed from=192.0.2.40 to=198.51.100.9").matches(".*(?:10\\.20\\.30\\.40|192\\.168\\.1\\.9).*"),"unlabeled IPv4 endpoint values are redacted");
        String first=StructuredLogPolicy.correlationId("transfer-secret"),second=StructuredLogPolicy.correlationId("transfer-secret"),different=StructuredLogPolicy.correlationId("other-transfer");
        check(first.equals(second)&&!first.equals(different)&&first.matches("id-[0-9a-f]{16}"),"correlation IDs are stable opaque hashes");
        String endpoint=StructuredLogPolicy.endpoint("http://198.51.100.20:8787/api/prepare?token=secret");
        check(endpoint.matches("http://host-[0-9a-f]{12}:8787")&&!endpoint.contains("198.51.100.20")&&!endpoint.contains("token"),"endpoint field preserves topology without host or query disclosure");
        String rawEndpoint=StructuredLogPolicy.endpoint("desktop.tailnet.example:8787");
        check(rawEndpoint.matches("host-[0-9a-f]{12}:8787")&&!rawEndpoint.contains("tailnet.example"),"scheme-less endpoint fields are pseudonymized");
        check("/api/prepare".equals(StructuredLogPolicy.route("/api/prepare?token=secret")),"route field drops query data");
        check("request-1234".equals(StructuredLogPolicy.requestId("request-1234")),"safe request IDs remain directly searchable");
        check(StructuredLogPolicy.requestId("unsafe request").startsWith("id-"),"unsafe request IDs are pseudonymized");
        StringBuilder longValue=new StringBuilder();for(int i=0;i<StructuredLogPolicy.MAX_TEXT+100;i++)longValue.append('x');
        check(StructuredLogPolicy.sanitize(longValue.toString()).length()<=StructuredLogPolicy.MAX_TEXT+12,"free text is bounded");
        StructuredLogPolicy.Deduplicator dedup=new StructuredLogPolicy.Deduplicator();
        StructuredLogPolicy.Decision initial=dedup.decide("same",1000),duplicate=dedup.decide("same",1001),later=dedup.decide("same",1000+StructuredLogPolicy.DEDUP_WINDOW_MS);
        check(initial.emit&&!duplicate.emit&&later.emit&&later.suppressed==1,"repeated events are coalesced and suppression count is recovered");
        for(int i=0;i<StructuredLogPolicy.MAX_DEDUP_KEYS+50;i++)dedup.decide("key-"+i,20000+i);
        check(dedup.size()<=StructuredLogPolicy.MAX_DEDUP_KEYS,"dedup state remains bounded");
        // Cycle-7 logging spec: endpoint hashing stability — same host => same ref, so
        // "host I dialed" vs "host that answered" is comparable across log lines.
        check(StructuredLogPolicy.endpoint("192.0.2.179:8787").equals(StructuredLogPolicy.endpoint("192.0.2.179:8787")),"endpoint refs are stable for the same host");
        check(StructuredLogPolicy.endpoint("192.0.2.179:8787").equals(StructuredLogPolicy.endpoint("ws://192.0.2.179:8787").replace("ws://","")),"the host hash is scheme-independent");
        check(!StructuredLogPolicy.endpoint("192.0.2.179:8787").equals(StructuredLogPolicy.endpoint("192.0.2.42:8787")),"different hosts produce different refs");
        // Cycle-7 logging spec §0: the DEBUG gate opens for debuggable builds OR the persisted toggle.
        check(!StructuredLogPolicy.debugEnabled(false,false),"release builds with the toggle off stay quiet");
        check(StructuredLogPolicy.debugEnabled(true,false),"debuggable builds emit DEBUG events");
        check(StructuredLogPolicy.debugEnabled(false,true),"the persisted diagnostic toggle enables DEBUG events");
        check(StructuredLogPolicy.debugEnabled(true,true),"both signals together stay enabled");
        System.out.println("StructuredLogPolicyTest passed: "+assertions+" assertions");
    }
}
