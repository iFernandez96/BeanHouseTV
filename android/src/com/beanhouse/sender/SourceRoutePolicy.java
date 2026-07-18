package com.beanhouse.sender;

/** Pure policy for choosing and describing the phone HTTP serving route. */
final class SourceRoutePolicy {
    private SourceRoutePolicy(){}

    static String select(String signalingSocketAddress,String lanAddress){
        if(isPrivateLan(signalingSocketAddress))return signalingSocketAddress;
        return isPrivateLan(lanAddress)?lanAddress:"";
    }

    static String reason(String signalingSocketAddress,String lanAddress){
        if(isPrivateLan(signalingSocketAddress))return"signal_socket";
        if(isPrivateLan(lanAddress))return"local_lan_fallback";
        return"unavailable";
    }

    static boolean usableIpv4(String raw){
        int[] octets=parse(raw);if(octets==null)return false;
        return octets[0]!=0&&octets[0]!=127&&octets[0]<224&&!(octets[0]==169&&octets[1]==254)&&!(octets[0]==255&&octets[1]==255&&octets[2]==255&&octets[3]==255);
    }

    static String routeClass(String raw){
        int[] value=parse(raw);if(value==null)return"unavailable";
        if(value[0]==10||value[0]==192&&value[1]==168||value[0]==172&&value[1]>=16&&value[1]<=31)return"private_lan";
        if(value[0]==100&&value[1]>=64&&value[1]<=127)return"carrier_grade_nat";
        return"other_ipv4";
    }

    private static boolean isPrivateLan(String raw){return"private_lan".equals(routeClass(raw));}

    private static int[] parse(String raw){
        if(raw==null)return null;String[] parts=raw.trim().split("\\.",-1);if(parts.length!=4)return null;int[] result=new int[4];
        try{for(int i=0;i<4;i++){if(parts[i].length()==0||parts[i].length()>3)return null;result[i]=Integer.parseInt(parts[i]);if(result[i]<0||result[i]>255)return null;}}catch(NumberFormatException invalid){return null;}
        return result;
    }
}
