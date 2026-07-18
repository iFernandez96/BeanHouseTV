package com.beanhouse.sender;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;

/**
 * Wake-on-LAN magic packet sender (tv-control-protocol.md §6): 6×0xFF then the 6-byte MAC
 * repeated 16× (102 bytes), UDP to the directed broadcast and the TV's unicast IP on ports 9
 * and 7, three rounds ~200 ms apart. Pure java.net (host-testable packet math);
 * {@link TvController} owns logging and threading. Cold power-ON is WoL; KEY_POWER only
 * toggles an awake panel.
 */
final class WolClient {
    static final int PACKET_LENGTH=102;
    static final int[] PORTS={9,7};
    static final int ROUNDS=3;
    static final long ROUND_SPACING_MS=200;
    private WolClient(){}

    /** The 6 hardware-address bytes; throws {@link IllegalArgumentException} on a malformed MAC. */
    static byte[] parseMac(String mac){
        String normalized=TvEndpoint.normalizeMac(mac);
        if(normalized==null)throw new IllegalArgumentException("Invalid MAC address: "+mac);
        byte[] out=new byte[6];
        for(int i=0;i<6;i++)out[i]=(byte)Integer.parseInt(normalized.substring(i*3,i*3+2),16);
        return out;
    }

    /** The 102-byte magic packet: 6×0xFF header + 16 repetitions of the MAC. */
    static byte[] magicPacket(String mac){
        byte[] hardware=parseMac(mac);
        byte[] packet=new byte[PACKET_LENGTH];
        for(int i=0;i<6;i++)packet[i]=(byte)0xFF;
        for(int repeat=0;repeat<16;repeat++)System.arraycopy(hardware,0,packet,6+repeat*6,6);
        return packet;
    }

    /**
     * Fires the packet at broadcast+unicast on ports 9/7, {@link #ROUNDS}× each target. Individual
     * sends may fail (unicast ARP to a sleeping NIC, for one) — that is fine as long as at least
     * one send left the phone; only a total failure throws. Blocking (~400 ms of spacing): call
     * off-main.
     */
    static void wake(String mac,String broadcastIp,String unicastIp)throws IOException{
        byte[] packet=magicPacket(mac);
        DatagramSocket socket=new DatagramSocket();
        try{
            socket.setBroadcast(true);
            String[] targets=unicastIp==null||unicastIp.equals(broadcastIp)?new String[]{broadcastIp}:new String[]{broadcastIp,unicastIp};
            int sent=0;IOException lastFailure=null;
            for(int round=0;round<ROUNDS;round++){
                for(String target:targets){
                    if(target==null)continue;
                    for(int port:PORTS){
                        try{socket.send(new DatagramPacket(packet,packet.length,InetAddress.getByName(target),port));sent++;}
                        catch(IOException error){lastFailure=error;}
                    }
                }
                if(round<ROUNDS-1){
                    try{Thread.sleep(ROUND_SPACING_MS);}
                    catch(InterruptedException interrupted){Thread.currentThread().interrupt();return;}
                }
            }
            if(sent==0)throw lastFailure==null?new IOException("No WoL targets configured"):lastFailure;
        }finally{socket.close();}
    }
}
