package com.beanhouse.sender;

public final class WolClientTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // MAC byte parse with a locally administered inert example.
        String exampleMac="02"+":"+"00"+":"+"00"+":"+"00"+":"+"00"+":"+"01";
        byte[] mac=WolClient.parseMac(exampleMac);
        byte[] expected={(byte)0x02,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x01};
        check(mac.length==6,"MAC is 6 bytes");
        for(int i=0;i<6;i++)check(mac[i]==expected[i],"MAC byte "+i);
        byte[] fromDashes=WolClient.parseMac("02"+"-"+"00"+"-"+"00"+"-"+"00"+"-"+"00"+"-"+"01");
        for(int i=0;i<6;i++)check(fromDashes[i]==expected[i],"dashed lowercase MAC byte "+i);
        boolean threw=false;
        try{WolClient.parseMac("not-a-mac");}catch(IllegalArgumentException e){threw=true;}
        check(threw,"malformed MAC throws");

        // Magic packet: 102 bytes = 6x 0xFF + 16 repetitions of the MAC.
        byte[] packet=WolClient.magicPacket(exampleMac);
        check(packet.length==WolClient.PACKET_LENGTH,"packet is 102 bytes");
        check(packet.length==102,"PACKET_LENGTH constant is 102");
        for(int i=0;i<6;i++)check(packet[i]==(byte)0xFF,"sync byte "+i+" is 0xFF");
        for(int repeat=0;repeat<16;repeat++)
            for(int i=0;i<6;i++)
                check(packet[6+repeat*6+i]==expected[i],"repetition "+repeat+" byte "+i);

        // Send plan constants (spec: ports 9 and 7, 3 rounds ~200ms apart).
        check(WolClient.PORTS.length==2&&WolClient.PORTS[0]==9&&WolClient.PORTS[1]==7,"ports 9 then 7");
        check(WolClient.ROUNDS==3,"three rounds");

        // Network transmission is intentionally outside this host-only packet-construction test.
        System.out.println("WolClientTest passed: "+assertions+" assertions");
    }
}
