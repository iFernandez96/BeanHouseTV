package com.beanhouse.sender;

public final class DiagnosticEndpointPlan {
    public static final String LAN_URL="https://logs-primary.example.invalid/api/logs";
    public static final String TAILNET_URL="http://computer.example.invalid:8787/api/logs";
    private static final String[] URLS={LAN_URL,TAILNET_URL};
    private static final String[] NAMES={"lan","tailnet"};
    private DiagnosticEndpointPlan(){}
    public static int normalizePreferred(int preferred){return preferred>=0&&preferred<URLS.length?preferred:0;}
    public static int[] order(int preferred){int first=normalizePreferred(preferred);return first==0?new int[]{0,1}:new int[]{1,0};}
    public static String url(int index){return URLS[normalizePreferred(index)];}
    public static String name(int index){return NAMES[normalizePreferred(index)];}
    public static int count(){return URLS.length;}
}
