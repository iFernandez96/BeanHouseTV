package com.beanhouse.sender;

/**
 * Pure RFC 6455 client-frame byte math, extracted from {@link WebSocketConnection}.
 *
 * The masking and length-encoding is exactly the kind of byte arithmetic the rest
 * of this app host-tests religiously, yet it lived embedded in a socket class with
 * no coverage: a masking or length-boundary bug here silently corrupts every frame
 * on the wire and no test would catch it. These methods have no android/socket
 * dependencies so they run as plain host tests (see Rfc6455Test).
 *
 * Behaviour is byte-for-byte identical to the previous inline implementation; the
 * only change is that the 4-byte masking key is supplied by the caller (so output
 * is deterministic for tests) rather than generated internally.
 */
final class Rfc6455 {
    private Rfc6455() {}

    /**
     * Build a masked client-to-server frame (RFC 6455 sections 5.2/5.3): FIN set,
     * the given opcode, a 7/16/64-bit payload length with the mask bit set, the
     * 4-byte masking key, then the masked payload.
     */
    static byte[] encodeClientFrame(int opcode, byte[] payload, byte[] mask) {
        if (mask == null || mask.length != 4) throw new IllegalArgumentException("mask must be 4 bytes");
        int n = payload.length;
        int headerLen = 2 + (n < 126 ? 0 : n <= 65535 ? 2 : 8) + 4; // fin+opcode, len, [ext len], 4-byte mask
        byte[] frame = new byte[headerLen + n];
        int at = 0;
        frame[at++] = (byte) (128 | opcode);
        if (n < 126) frame[at++] = (byte) (128 | n);
        else if (n <= 65535) { frame[at++] = (byte) (128 | 126); frame[at++] = (byte) (n >> 8); frame[at++] = (byte) n; }
        else { frame[at++] = (byte) (128 | 127); long value = n; for (int i = 7; i >= 0; i--) frame[at++] = (byte) ((value >> (8 * i)) & 255); }
        frame[at++] = mask[0]; frame[at++] = mask[1]; frame[at++] = mask[2]; frame[at++] = mask[3];
        for (int i = 0; i < n; i++) frame[at++] = (byte) (payload[i] ^ mask[i & 3]);
        return frame;
    }

    /** Unmask a received payload in place with a 4-byte masking key (RFC 6455 section 5.3). */
    static void unmask(byte[] payload, byte[] mask) {
        if (mask == null) return;
        for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
}
