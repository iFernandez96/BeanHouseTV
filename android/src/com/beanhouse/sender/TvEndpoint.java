package com.beanhouse.sender;

import java.util.Locale;

/**
 * Validated/normalized TV target (android-architecture.md §5): host (IP or hostname), MAC for
 * Wake-on-LAN, and the Samsung duid learned from the :8001 device-info body. Mirrors
 * {@link SignalEndpointList}'s validate/normalize idiom for the TV plane. Public builds ship no
 * device target: an owner must save a host in private app preferences before the TV plane exists.
 * Pure value type, host-tested.
 */
final class TvEndpoint {
    static final String DEFAULT_HOST=null;
    static final String DEFAULT_MAC=null;
    static final String DEFAULT_APP_ID="uyFx2sjYOv.BeanHouseTV";
    final String host;   // normalized: lowercase, scheme/port/path stripped
    final String mac;    // normalized <TV_MAC>, or null when unknown (WoL unavailable)
    final String duid;   // Samsung device unique id without the uuid: prefix, or null

    private TvEndpoint(String host,String mac,String duid){this.host=host;this.mac=mac;this.duid=duid;}

    /** No public device seed. Kept as a named fail-closed contract for host tests and callers. */
    static TvEndpoint seed(){return null;}

    /** Validating factory: throws {@link IllegalArgumentException} on a bad host or a present-but-bad MAC. */
    static TvEndpoint of(String host,String mac,String duid){
        String normalizedHost=normalizeHost(host);
        if(normalizedHost==null)throw new IllegalArgumentException("Invalid TV host: "+host);
        String normalizedMac=normalizeMac(mac);
        if(mac!=null&&mac.trim().length()>0&&normalizedMac==null)throw new IllegalArgumentException("Invalid TV MAC: "+mac);
        return new TvEndpoint(normalizedHost,normalizedMac,normalizeDuid(duid));
    }

    TvEndpoint withMac(String newMac){return of(host,newMac,duid);}
    TvEndpoint withDuid(String newDuid){return new TvEndpoint(host,mac,normalizeDuid(newDuid));}

    /** Directed broadcast for WoL: {@code x.x.x.255} of an IPv4 host, else the limited broadcast. */
    String broadcastAddress(){
        if(isIpv4(host))return host.substring(0,host.lastIndexOf('.'))+".255";
        return "255.255.255.255";
    }

    /**
     * Normalize a user-pasted host: trims, strips scheme/path/port, lowercases. Accepts an IPv4
     * literal or an RFC-952-shaped hostname; returns null when invalid (including numeric quads
     * that are not valid IPv4, e.g. 192.0.2.999).
     */
    static String normalizeHost(String raw){
        if(raw==null)return null;
        String host=raw.trim();
        int scheme=host.indexOf("://");if(scheme>=0)host=host.substring(scheme+3);
        int slash=host.indexOf('/');if(slash>=0)host=host.substring(0,slash);
        int colon=host.indexOf(':');if(colon>=0)host=host.substring(0,colon);
        host=host.toLowerCase(Locale.US);
        if(host.length()==0||host.length()>253)return null;
        if(isIpv4(host))return host;
        String[] labels=host.split("\\.",-1);
        boolean allNumeric=true;
        for(String label:labels){
            if(label.length()==0||label.length()>63)return null;
            if(label.charAt(0)=='-'||label.charAt(label.length()-1)=='-')return null;
            for(int i=0;i<label.length();i++){
                char c=label.charAt(i);
                if(!((c>='a'&&c<='z')||(c>='0'&&c<='9')||c=='-'))return null;
                if(!(c>='0'&&c<='9'))allNumeric=false;
            }
        }
        return allNumeric?null:host;   // all-numeric labels that were not valid IPv4 are typos, not hostnames
    }

    static boolean isIpv4(String host){
        String[] parts=host.split("\\.",-1);
        if(parts.length!=4)return false;
        for(String part:parts){
            if(part.length()==0||part.length()>3)return false;
            for(int i=0;i<part.length();i++)if(part.charAt(i)<'0'||part.charAt(i)>'9')return false;
            if(part.length()>1&&part.charAt(0)=='0')return false;
            if(Integer.parseInt(part)>255)return false;
        }
        return true;
    }

    /** Accepts <TV_MAC>, dashes, dots, or bare 12-hex; returns the canonical uppercase colon form, or null. */
    static String normalizeMac(String raw){
        if(raw==null)return null;
        String mac=raw.trim();
        if(mac.length()==0)return null;
        StringBuilder hex=new StringBuilder(12);
        for(int i=0;i<mac.length();i++){
            char c=mac.charAt(i);
            if(c==':'||c=='-'||c=='.')continue;
            if(Character.digit(c,16)<0)return null;
            hex.append(Character.toUpperCase(c));
        }
        if(hex.length()!=12)return null;
        StringBuilder out=new StringBuilder(17);
        for(int i=0;i<12;i+=2){if(i>0)out.append(':');out.append(hex.charAt(i)).append(hex.charAt(i+1));}
        return out.toString();
    }

    /** Trims and strips the {@code uuid:} prefix the :8001 device-info body carries; empty → null. */
    static String normalizeDuid(String raw){
        if(raw==null)return null;
        String duid=raw.trim();
        if(duid.regionMatches(true,0,"uuid:",0,5))duid=duid.substring(5);
        return duid.length()==0?null:duid;
    }
}
