package com.beanhouse.sender;

public final class HeartbeatPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        long interval=20_000;   // 20 s heartbeat, matching WebSocketConnection

        // No ping outstanding → never dead.
        check(!HeartbeatPolicy.linkDead(0,0,999_999,interval),"no ping sent yet is not dead");

        // Ping answered (pong at or after ping) → alive regardless of age.
        check(!HeartbeatPolicy.linkDead(1000,1000,999_999,interval),"pong == ping is answered");
        check(!HeartbeatPolicy.linkDead(1000,1500,999_999,interval),"pong after ping is answered");

        // Ping unanswered but still inside the grace window → not yet dead.
        long ping=100_000;
        check(!HeartbeatPolicy.linkDead(ping,50_000,ping+2*interval,interval),"exactly 2 intervals is still within grace");
        check(!HeartbeatPolicy.linkDead(ping,50_000,ping+interval,interval),"one interval unanswered is fine");

        // Ping unanswered past the grace window → dead.
        check(HeartbeatPolicy.linkDead(ping,50_000,ping+2*interval+1,interval),"past 2 intervals unanswered is dead");
        check(HeartbeatPolicy.linkDead(ping,0,ping+10*interval,interval),"long silence is dead");

        // A stale pong from a PREVIOUS ping (pong < current ping) still counts as unanswered.
        check(HeartbeatPolicy.linkDead(200_000,199_000,200_000+3*interval,interval),"older pong than current ping is unanswered");

        // Pong-seen safety (#19): a channel that never ponged is NEVER declared dead by the
        // watchdog (the Samsung TV channel may not implement pong), while a channel that has
        // ponged keeps the fast dead-detection.
        check(!HeartbeatPolicy.linkDead(false,ping,0,ping+10*interval,interval),"never-ponged channel is never watchdog-killed");
        check(!HeartbeatPolicy.linkDead(false,ping,50_000,ping+3*interval,interval),"stale pong without pongSeen stays alive");
        check(HeartbeatPolicy.linkDead(true,ping,50_000,ping+2*interval+1,interval),"ponging channel still fast-dead-detects");
        check(!HeartbeatPolicy.linkDead(true,ping,ping,ping+10*interval,interval),"answered ping stays alive with pongSeen");
        check(!HeartbeatPolicy.linkDead(true,0,0,999_999,interval),"pongSeen with no outstanding ping is alive");

        System.out.println("HeartbeatPolicyTest passed: "+assertions+" assertions");
    }
}
