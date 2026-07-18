package com.beanhouse.sender;

public final class TvEndpointTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        String exampleMac="02"+":"+"00"+":"+"00"+":"+"00"+":"+"00"+":"+"01";
        String dashedMac="02"+"-"+"00"+"-"+"00"+"-"+"00"+"-"+"00"+"-"+"01";
        // Public releases contain no device target and therefore fail closed.
        TvEndpoint seed=TvEndpoint.seed();
        check(seed==null,"public seed is unconfigured");
        check(TvEndpoint.DEFAULT_HOST==null,"no default TV host");
        check(TvEndpoint.DEFAULT_MAC==null,"no default TV MAC");
        check(TvEndpoint.DEFAULT_APP_ID.equals("uyFx2sjYOv.BeanHouseTV"),"BeanHouseTV app id");

        // Host normalization: user paste-tolerance.
        check("192.0.2.68".equals(TvEndpoint.normalizeHost(" 192.0.2.68 ")),"trims whitespace");
        check("192.0.2.68".equals(TvEndpoint.normalizeHost("http://192.0.2.68:8001/api/v2/")),"strips scheme, port, and path");
        check("192.0.2.68".equals(TvEndpoint.normalizeHost("192.0.2.68:8002")),"strips a bare port");
        check("tv.local".equals(TvEndpoint.normalizeHost("TV.Local")),"lowercases hostnames");
        check("samsung-qled.lan".equals(TvEndpoint.normalizeHost("samsung-qled.lan")),"hyphenated hostname ok");
        check(TvEndpoint.normalizeHost(null)==null,"null host invalid");
        check(TvEndpoint.normalizeHost("")==null,"empty host invalid");
        check(TvEndpoint.normalizeHost("192.0.2.999")==null,"octet over 255 invalid");
        check(TvEndpoint.normalizeHost("256.1.1.1")==null,"256 octet invalid");
        check(TvEndpoint.normalizeHost("010.0.0.1")==null,"leading-zero octet invalid");
        check(TvEndpoint.normalizeHost("10.0.0")==null,"all-numeric non-IPv4 quad rejected as a typo");
        check(TvEndpoint.normalizeHost("bad host")==null,"spaces invalid");
        check(TvEndpoint.normalizeHost("under_score.lan")==null,"underscore invalid");
        check(TvEndpoint.normalizeHost("-dash.lan")==null,"leading-dash label invalid");
        check(TvEndpoint.isIpv4("192.0.2.68"),"isIpv4 accepts a documentation address");
        check(!TvEndpoint.isIpv4("tv.local"),"isIpv4 rejects hostnames");

        // MAC normalization: every common paste shape canonicalizes.
        check(exampleMac.equals(TvEndpoint.normalizeMac(exampleMac)),"colon-separated hex pairs");
        check(exampleMac.equals(TvEndpoint.normalizeMac(dashedMac)),"dashes");
        check(exampleMac.equals(TvEndpoint.normalizeMac("020000000001")),"bare hex");
        check(exampleMac.equals(TvEndpoint.normalizeMac("0200.0000.0001")),"Cisco dots");
        check(TvEndpoint.normalizeMac(null)==null,"null MAC");
        check(TvEndpoint.normalizeMac("")==null,"empty MAC");
        check(TvEndpoint.normalizeMac("02"+":"+"00"+":"+"00"+":"+"00"+":"+"00")==null,"short MAC invalid");
        check(TvEndpoint.normalizeMac("g0"+":"+"00"+":"+"00"+":"+"00"+":"+"00"+":"+"01")==null,"non-hex MAC invalid");

        // duid normalization: the :8001 body carries a uuid: prefix.
        check("example-device-id".equals(TvEndpoint.normalizeDuid("uuid:example-device-id")),"uuid: prefix stripped");
        check("abc".equals(TvEndpoint.normalizeDuid(" abc ")),"duid trimmed");
        check(TvEndpoint.normalizeDuid("  ")==null,"blank duid null");
        check(TvEndpoint.normalizeDuid(null)==null,"null duid null");

        // Validating factory.
        TvEndpoint custom=TvEndpoint.of("HTTP://192.0.2.42/",dashedMac,"uuid:example-device-id");
        check(custom.host.equals("192.0.2.42"),"factory normalizes host");
        check(custom.mac.equals(exampleMac),"factory normalizes MAC");
        check(custom.duid.equals("example-device-id"),"factory normalizes duid");
        check(TvEndpoint.of("192.0.2.42",null,null).mac==null,"MAC is optional (WoL unavailable)");
        check(TvEndpoint.of("192.0.2.42","  ",null).mac==null,"blank MAC treated as absent");
        boolean badHost=false;try{TvEndpoint.of("192.0.2.999",null,null);}catch(IllegalArgumentException expected){badHost=true;}
        check(badHost,"factory rejects a bad host");
        boolean badMac=false;try{TvEndpoint.of("192.0.2.42","nope",null);}catch(IllegalArgumentException expected){badMac=true;}
        check(badMac,"factory rejects a present-but-bad MAC");

        // With-ers used when the :8001 device-info body teaches us mac/duid.
        check(TvEndpoint.of("192.0.2.42",null,null).withMac("020000000001").mac.equals(exampleMac),"withMac normalizes");
        check(custom.withDuid("uuid:example-id-2").duid.equals("example-id-2"),"withDuid normalizes");

        // WoL broadcast derivation.
        check(custom.broadcastAddress().equals("192.0.2.255"),"directed broadcast for an IPv4 subnet");
        check(TvEndpoint.of("tv.local",null,null).broadcastAddress().equals("255.255.255.255"),"limited broadcast for hostnames");

        System.out.println("TvEndpointTest passed: "+assertions+" assertions");
    }
}
