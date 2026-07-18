package com.beanhouse.sender;

import java.util.Locale;

/** Pure, privacy-conscious label for the phone's current transfer route. */
final class NetworkRouteStatus {
    private NetworkRouteStatus(){}

    static String describe(boolean connected,String typeName,boolean metered,String localAddress){
        if(!connected)return "Route unavailable • no active network";
        String type=typeName==null?"":typeName.trim().toLowerCase(Locale.US),label;
        if(type.contains("wifi"))label="Wi-Fi";
        else if(type.contains("mobile")||type.contains("cell"))label="Cellular";
        else if(type.contains("ethernet"))label="Ethernet";
        else if(type.length()==0)label="Network";
        else label=Character.toUpperCase(type.charAt(0))+type.substring(1);
        String address=localAddress==null?"":localAddress.trim();
        return label+" • "+(metered?"metered":"unmetered")+(address.length()>0?" • "+address:" • no IPv4 serving address");
    }
}
