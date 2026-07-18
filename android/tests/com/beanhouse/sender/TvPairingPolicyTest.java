package com.beanhouse.sender;

public final class TvPairingPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Resting states.
        check(TvPairingPolicy.initial(false)==TvPairingPolicy.NEEDS_PAIRING,"fresh install rests at NEEDS_PAIRING");
        check(TvPairingPolicy.initial(true)==TvPairingPolicy.PAIRED,"stored token rests at PAIRED");

        // First-pair happy path: connect token-less -> Allow -> token in frame.
        check(TvPairingPolicy.onConnectStarted()==TvPairingPolicy.CONNECTING,"connect attempt is CONNECTING");
        check(TvPairingPolicy.onChannelConnect(true,false)==TvPairingPolicy.PAIRED,"Allow with fresh token pairs");

        // First-pair while the Allow dialog is still up: connect frame without a token.
        check(TvPairingPolicy.onChannelConnect(false,false)==TvPairingPolicy.NEEDS_PAIRING,"no token and none stored stays NEEDS_PAIRING");

        // Deny / revocation (tv-control-protocol.md §3.2 token invalidation).
        check(TvPairingPolicy.onUnauthorized()==TvPairingPolicy.NEEDS_PAIRING,"unauthorized drops to NEEDS_PAIRING");

        // Token'd reconnect: the TV may not echo the token, silence means honored.
        check(TvPairingPolicy.onChannelConnect(false,true)==TvPairingPolicy.PAIRED,"stored token honored without echo");
        check(TvPairingPolicy.onChannelConnect(true,true)==TvPairingPolicy.PAIRED,"re-minted token stays PAIRED");

        // Socket drops (reliability-security.md §3 reconnect model).
        check(TvPairingPolicy.onSocketClosed(true,true)==TvPairingPolicy.CONNECTING,"drop while running reconnects");
        check(TvPairingPolicy.onSocketClosed(true,false)==TvPairingPolicy.CONNECTING,"unpaired drop while running reconnects");
        check(TvPairingPolicy.onSocketClosed(false,true)==TvPairingPolicy.PAIRED,"stopped client falls back to the pairing fact");
        check(TvPairingPolicy.onSocketClosed(false,false)==TvPairingPolicy.NEEDS_PAIRING,"stopped unpaired client rests at NEEDS_PAIRING");

        // TV asleep / off-LAN with a token: ERROR, not a silent spin (never-stuck invariant).
        check(TvPairingPolicy.onConnectTimeout(true)==TvPairingPolicy.ERROR,"paired timeout is ERROR");
        check(TvPairingPolicy.onConnectTimeout(false)==TvPairingPolicy.NEEDS_PAIRING,"unpaired timeout re-raises pairing");

        // Key gating: only PAIRED sends token-gated keys.
        check(TvPairingPolicy.canSendKeys(TvPairingPolicy.PAIRED),"PAIRED can send keys");
        check(!TvPairingPolicy.canSendKeys(TvPairingPolicy.CONNECTING),"CONNECTING cannot send keys");
        check(!TvPairingPolicy.canSendKeys(TvPairingPolicy.NEEDS_PAIRING),"NEEDS_PAIRING cannot send keys");
        check(!TvPairingPolicy.canSendKeys(TvPairingPolicy.ERROR),"ERROR cannot send keys");

        // Diagnostic names are stable (they land in structured logs).
        check(TvPairingPolicy.name(TvPairingPolicy.NEEDS_PAIRING).equals("needs_pairing"),"needs_pairing name");
        check(TvPairingPolicy.name(TvPairingPolicy.CONNECTING).equals("connecting"),"connecting name");
        check(TvPairingPolicy.name(TvPairingPolicy.PAIRED).equals("paired"),"paired name");
        check(TvPairingPolicy.name(TvPairingPolicy.ERROR).equals("error"),"error name");
        check(TvPairingPolicy.name(99).equals("unknown"),"unknown state name");

        System.out.println("TvPairingPolicyTest passed: "+assertions+" assertions");
    }
}
