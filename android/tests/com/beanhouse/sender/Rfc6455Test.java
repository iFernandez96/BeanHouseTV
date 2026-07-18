package com.beanhouse.sender;

import java.util.Arrays;

/** Host tests for the pure RFC 6455 client-frame codec (masking + length encoding). */
public final class Rfc6455Test {
    private static int assertions;

    public static void main(String[] args) {
        // Header bytes for a small text frame: FIN|opcode, mask bit + 7-bit length.
        byte[] mask = {0x11, 0x22, 0x33, 0x44};
        byte[] frame = Rfc6455.encodeClientFrame(1, "hi".getBytes(), mask);
        assertEquals(0x81, frame[0] & 255, "byte0 = FIN + text opcode");
        assertEquals(0x80 | 2, frame[1] & 255, "byte1 = mask bit + length 2");
        for (int i = 0; i < 4; i++) assertEquals(mask[i] & 255, frame[2 + i] & 255, "masking key byte " + i);
        // Payload is XORed with the rotating mask: masking then unmasking is identity.
        assertEquals(('h' ^ mask[0]) & 255, frame[6] & 255, "payload[0] masked");
        assertEquals(('i' ^ mask[1]) & 255, frame[7] & 255, "payload[1] masked");

        // Length-format boundaries: 7-bit (<126), 16-bit (<=65535), 64-bit (else).
        assertEquals(0x80 | 125, encodeLenByte(125), "125 stays a 7-bit length");
        assertEquals(0x80 | 126, encodeLenByte(126), "126 switches to the 16-bit length");
        assertEquals(0x80 | 126, encodeLenByte(65535), "65535 stays a 16-bit length");
        assertEquals(0x80 | 127, encodeLenByte(65536), "65536 switches to the 64-bit length");

        // Round-trip across every boundary: encode then parse the header + unmask,
        // proving the encoder's length format and the unmask are mutually consistent
        // (the decoder in WebSocketConnection.readLoop parses the same layout).
        for (int size : new int[]{0, 1, 2, 125, 126, 127, 65535, 65536, 100000}) {
            byte[] payload = pattern(size);
            check(Arrays.equals(payload, roundTrip(2, payload, mask)), "round-trip preserves payload of " + size + " bytes");
        }

        // A different mask must still round-trip (mask is not hardcoded anywhere).
        byte[] mask2 = {(byte) 0xFF, 0x00, (byte) 0xAB, 0x7E};
        check(Arrays.equals(pattern(300), roundTrip(1, pattern(300), mask2)), "round-trip with a second mask");

        // Guard: an invalid masking key is rejected rather than producing a short frame.
        boolean threw = false;
        try { Rfc6455.encodeClientFrame(1, new byte[]{1}, new byte[]{1, 2, 3}); } catch (IllegalArgumentException expected) { threw = true; }
        check(threw, "a mask that is not 4 bytes is rejected");

        System.out.println("Rfc6455Test passed: " + assertions + " assertions");
    }

    // The length byte the encoder emits for a given payload size (byte index 1).
    private static int encodeLenByte(int size) {
        return Rfc6455.encodeClientFrame(1, pattern(size), new byte[]{0, 0, 0, 0})[1] & 255;
    }

    // Encode a frame, then parse its header and unmask its payload the way the live
    // read loop does, returning the recovered plaintext payload.
    private static byte[] roundTrip(int opcode, byte[] payload, byte[] mask) {
        byte[] frame = Rfc6455.encodeClientFrame(opcode, payload, mask);
        int at = 0;
        int b0 = frame[at++] & 255;
        check((b0 & 128) != 0, "decoded FIN set");
        check((b0 & 15) == opcode, "decoded opcode");
        int b1 = frame[at++] & 255;
        check((b1 & 128) != 0, "decoded mask bit set");
        long len = b1 & 127;
        if (len == 126) len = ((frame[at++] & 255) << 8) | (frame[at++] & 255);
        else if (len == 127) { len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | (frame[at++] & 255); }
        assertEquals(payload.length, len, "decoded length matches payload");
        byte[] m = {frame[at++], frame[at++], frame[at++], frame[at++]};
        byte[] out = new byte[(int) len];
        System.arraycopy(frame, at, out, 0, (int) len);
        Rfc6455.unmask(out, m);
        return out;
    }

    private static byte[] pattern(int size) {
        byte[] data = new byte[size];
        for (int i = 0; i < size; i++) data[i] = (byte) (i * 31 + 7);
        return data;
    }

    private static void assertEquals(long expected, long actual, String message) { assertions++; if (expected != actual) throw new AssertionError(message + " expected=" + expected + " actual=" + actual); }
    private static void check(boolean value, String message) { assertions++; if (!value) throw new AssertionError(message); }
}
