package com.beanhouse.sender;

/**
 * Host tests for the hardened {@link JsonField} scanner (hack-audit 07 F1): structural key matching
 * that skips string values, and surrogate-pair-correct \\uXXXX decoding.
 */
public final class JsonFieldTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // --- Basic key/value extraction (behaviour preserved from the old scanner) ---
        check("ms.channel.connect".equals(JsonField.stringValue("{\"event\":\"ms.channel.connect\"}","event")),"top-level string value");
        check(JsonField.stringValue("{\"event\":\"x\"}","missing")==null,"absent key → null");
        check("42".equals(JsonField.scalarValue("{\"a\":1,\"n\":42}","n")),"bare number scalar");
        check(JsonField.booleanValue("{\"ok\":true}","ok",false),"bare boolean true");
        check(!JsonField.booleanValue("{\"ok\":false}","ok",true),"bare boolean false");
        check(JsonField.booleanValue("{}","ok",true),"absent boolean falls back");
        check(JsonField.scalarValue("{\"v\":null}","v")==null,"null literal → null");
        check(JsonField.stringValue("{\"v\":{\"nested\":1}}","v")==null,"object value is not a string");

        // --- Nested keys still resolve (token lives at data.token, not the root) ---
        String connect="{\"event\":\"ms.channel.connect\",\"data\":{\"clients\":[{\"attributes\":{\"token\":\"12345678\"}}],\"token\":\"12345678\"}}";
        check("12345678".equals(JsonField.scalarValue(connect,"token")),"nested token resolved");
        check("ms.channel.connect".equals(JsonField.stringValue(connect,"event")),"event alongside nested token");

        // --- Structural fix: a key name appearing inside a VALUE string is NOT matched ---
        String tricky="{\"label\":\"my \\\"token\\\":\\\"decoy\\\" here\",\"token\":\"REAL\"}";
        check("REAL".equals(JsonField.scalarValue(tricky,"token")),"key inside a value string is skipped; real key wins");
        check("my \"token\":\"decoy\" here".equals(JsonField.stringValue(tricky,"label")),"escaped quotes in the value decode correctly");

        // --- Empty token treated as present-but-empty (caller maps to absent) ---
        check("".equals(JsonField.stringValue("{\"token\":\"\"}","token")),"empty string value");

        // --- Surrogate-pair \\uXXXX decode: emoji round-trips (astral codepoint, U+1F600) ---
        String grinning=new String(Character.toChars(0x1F600));
        check(grinning.equals(JsonField.stringValue("{\"v\":\"\\uD83D\\uDE00\"}","v")),"surrogate pair combines to one emoji");
        check(grinning.length()==2,"emoji is two UTF-16 units (sanity)");
        // BMP escape still works.
        check("A".equals(JsonField.stringValue("{\"v\":\"\\u0041\"}","v")),"BMP \\u escape decodes");
        check("é".equals(JsonField.stringValue("{\"v\":\"\\u00e9\"}","v")),"BMP accented \\u escape decodes");

        // --- Malformed escapes are rejected (null), not silently mangled ---
        check(JsonField.stringValue("{\"v\":\"\\u12\"}","v")==null,"truncated \\uXXXX rejected");
        check(JsonField.stringValue("{\"v\":\"\\uZZZZ\"}","v")==null,"non-hex \\uXXXX rejected");

        // --- Unterminated string is malformed, not a partial match ---
        check(JsonField.stringValue("{\"v\":\"unterminated","v")==null,"unterminated value string → null");

        // --- Null inputs ---
        check(JsonField.stringValue(null,"k")==null,"null json → null");
        check(JsonField.scalarValue("{\"k\":1}",null)==null,"null key → null");

        System.out.println("JsonFieldTest passed: "+assertions+" assertions");
    }
}
