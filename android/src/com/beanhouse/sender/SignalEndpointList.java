package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;

/** Pure validation/normalization for user-editable House Courier endpoints. */
final class SignalEndpointList {
    static final class Result {
        final boolean valid;
        final String value,error;
        final String[] hosts;
        private Result(boolean ok,String normalized,String message,String[] values){valid=ok;value=normalized;error=message;hosts=values;}
    }
    private SignalEndpointList(){}
    static Result validate(String raw){
        String value=raw==null?"":raw.trim();
        if(value.length()==0)return invalid("Add at least one computer IP address or hostname.");
        String[] pieces=value.split("[,\\s]+");
        ArrayList<String> hosts=new ArrayList<String>();
        HashSet<String> seen=new HashSet<String>();
        for(String piece:pieces){
            String host=piece.trim().toLowerCase(Locale.US);
            if(host.length()==0)continue;
            if(host.length()>253||host.indexOf("://")>=0||host.indexOf('/')>=0||host.indexOf(':')>=0||!host.matches("[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?"))return invalid("Use only IP addresses or hostnames, without http:// or a port.");
            if(seen.add(host))hosts.add(host);
            if(hosts.size()>4)return invalid("Keep the list to four computer routes or fewer.");
        }
        if(hosts.isEmpty())return invalid("Add at least one computer IP address or hostname.");
        StringBuilder normalized=new StringBuilder();for(String host:hosts){if(normalized.length()>0)normalized.append(',');normalized.append(host);}
        return new Result(true,normalized.toString(),null,hosts.toArray(new String[hosts.size()]));
    }
    static Result failure(String error){return invalid(error);}
    private static Result invalid(String error){return new Result(false,null,error,new String[0]);}
}
