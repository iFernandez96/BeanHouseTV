package com.beanhouse.sender;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * Best-effort one-shot SSDP discovery for the TV (android-architecture.md §5): an M-SEARCH for
 * the DIAL service (Samsung sets answer it via the embedded Cast/DIAL stack) plus upnp:rootdevice
 * as a wider net; each response's LOCATION header (or, failing that, its source address) yields a
 * candidate host. Blocking for ~{@code timeoutMs}: run on the TvControl worker. This only
 * PROPOSES candidates — the persisted/seed {@link TvEndpoint} remains the source of truth, and
 * the caller confirms a candidate by probing {@code :8001/api/v2/} for a Samsung device body.
 */
final class SsdpDiscovery {
    static final String SSDP_ADDRESS="239.255.255.250";
    static final int SSDP_PORT=1900;
    static final String ST_DIAL="urn:dial-multiscreen-org:service:dial:1";
    static final String ST_ROOT="upnp:rootdevice";
    private SsdpDiscovery(){}

    /** Candidate TV endpoints (host only — MAC/duid are learned from the :8001 device-info probe). */
    static List<TvEndpoint> discover(int timeoutMs){
        List<String> hosts=discoverHosts(timeoutMs);
        ArrayList<TvEndpoint> candidates=new ArrayList<TvEndpoint>(hosts.size());
        for(String host:hosts){
            try{candidates.add(TvEndpoint.of(host,null,null));}
            catch(IllegalArgumentException ignored){/* garbage LOCATION host — skip */}
        }
        return candidates;
    }

    static List<String> discoverHosts(int timeoutMs){
        LinkedHashSet<String> hosts=new LinkedHashSet<String>();
        DatagramSocket socket=null;
        try{
            socket=new DatagramSocket();
            socket.setSoTimeout(Math.max(250,Math.min(timeoutMs,1500)));
            InetAddress group=InetAddress.getByName(SSDP_ADDRESS);
            for(String st:new String[]{ST_DIAL,ST_ROOT}){
                byte[] probe=mSearch(st).getBytes("US-ASCII");
                socket.send(new DatagramPacket(probe,probe.length,group,SSDP_PORT));
            }
            long deadline=System.currentTimeMillis()+Math.max(500,timeoutMs);
            byte[] buffer=new byte[2048];
            while(System.currentTimeMillis()<deadline){
                DatagramPacket response=new DatagramPacket(buffer,buffer.length);
                try{socket.receive(response);}
                catch(SocketTimeoutException quietLan){break;}
                String headers=new String(response.getData(),0,response.getLength(),"US-ASCII");
                String host=hostFromLocation(headers);
                if(host==null&&response.getAddress()!=null)host=TvEndpoint.normalizeHost(response.getAddress().getHostAddress());
                if(host!=null)hosts.add(host);
            }
            LogStore.i("tvdiscover","ssdp_done",null,"candidates="+hosts.size()+" timeoutMs="+timeoutMs);
        }catch(IOException error){
            LogStore.w("tvdiscover","ssdp_failed",null,"errorType="+error.getClass().getSimpleName()+" error="+String.valueOf(error.getMessage()));
        }finally{
            if(socket!=null)socket.close();
        }
        return new ArrayList<String>(hosts);
    }

    static String mSearch(String st){
        return "M-SEARCH * HTTP/1.1\r\nHOST: "+SSDP_ADDRESS+":"+SSDP_PORT+"\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: "+st+"\r\n\r\n";
    }

    /** Host part of the LOCATION header of an SSDP response block; null when absent/garbled. */
    static String hostFromLocation(String headers){
        if(headers==null)return null;
        for(String line:headers.split("\r\n")){
            int colon=line.indexOf(':');
            if(colon<=0)continue;
            if(!"location".equalsIgnoreCase(line.substring(0,colon).trim()))continue;
            return TvEndpoint.normalizeHost(line.substring(colon+1).trim());
        }
        return null;
    }
}
