package com.beanhouse.sender;

/**
 * Minimal dependency-free JSON field scanner for the small, fixed Samsung TV payloads (app-status
 * bodies, {@code ms.channel.*} frames). Deliberately NOT a general parser, but it IS structurally
 * aware: it walks the payload consuming string literals atomically, so a {@code "key"} that appears
 * inside another field's string VALUE is never mistaken for a key (the old first-{@code indexOf}
 * scan could). It returns the value of the first occurrence of {@code "key"} used as an object key
 * (a quoted name in key position, followed by a colon) at any nesting depth. Kept org.json-free so
 * the wire logic stays host-testable (the host-test classpath has no Android or org.json classes).
 */
final class JsonField {
    private JsonField(){}

    /** Value of the first {@code "key"} when it is a quoted JSON string; null otherwise. */
    static String stringValue(String json,String key){int v=valueStart(json,key);if(v<0||json.charAt(v)!='"')return null;return readString(json,v);}

    /** Value of the first {@code "key"} as a quoted string OR bare scalar (number/boolean); null when absent, null-literal, or an object/array. */
    static String scalarValue(String json,String key){
        int v=valueStart(json,key);if(v<0)return null;char c=json.charAt(v);
        if(c=='"')return readString(json,v);
        if(c=='{'||c=='[')return null;
        int end=v;while(end<json.length()&&",}] \t\r\n".indexOf(json.charAt(end))<0)end++;
        String raw=json.substring(v,end);
        return raw.length()==0||"null".equals(raw)?null:raw;
    }

    /** Boolean value of the first {@code "key"} ({@code true}/{@code false}, quoted or bare); {@code fallback} otherwise. */
    static boolean booleanValue(String json,String key,boolean fallback){String raw=scalarValue(json,key);if("true".equals(raw))return true;if("false".equals(raw))return false;return fallback;}

    /**
     * Index of the value that follows the first {@code "key":} in key position, or -1. Structural:
     * every string literal is consumed whole (escapes respected) so a quoted {@code "key"} sitting
     * inside a value string is skipped rather than matched. A string is only treated as a key when
     * the next non-whitespace char after its closing quote is a colon — value strings are followed
     * by {@code ,}/{@code }}/{@code ]}, so they are never mistaken for keys.
     */
    private static int valueStart(String json,String key){
        if(json==null||key==null)return -1;
        int n=json.length();
        for(int i=0;i<n;i++){
            if(json.charAt(i)!='"')continue;
            int close=stringEnd(json,i);
            if(close<0)return -1;                 // unterminated string → malformed frame
            int j=close+1;while(j<n&&Character.isWhitespace(json.charAt(j)))j++;
            if(j<n&&json.charAt(j)==':'){         // this string sits in key position
                if(matchesKey(json,i,close,key)){
                    j++;while(j<n&&Character.isWhitespace(json.charAt(j)))j++;
                    return j<n?j:-1;
                }
            }
            i=close;                              // skip past the whole string (value or non-match)
        }
        return -1;
    }

    /** Index of the unescaped closing quote for the string opening at {@code openQuote}, or -1. */
    private static int stringEnd(String json,int openQuote){
        int n=json.length();
        for(int i=openQuote+1;i<n;i++){
            char c=json.charAt(i);
            if(c=='\\'){i++;continue;}            // escape consumes the next char (e.g. quote, backslash, unicode)
            if(c=='"')return i;
        }
        return -1;
    }

    /** Raw content between the quotes equals {@code key} (our lookup keys carry no escapes). */
    private static boolean matchesKey(String json,int openQuote,int closeQuote,String key){
        int len=closeQuote-openQuote-1;
        return len==key.length()&&json.regionMatches(openQuote+1,key,0,len);
    }

    /**
     * Decodes the JSON string opening at {@code openQuote}. Full escape handling including
     * surrogate pairs: a high-surrogate {@code \\uD83D} followed by a low-surrogate {@code \\uDE00}
     * is combined so astral codepoints (emoji, non-BMP text) round-trip instead of being truncated.
     * A truncated/invalid {@code \\uXXXX} or a dangling backslash returns null (rejected as malformed,
     * not silently dropped). Null on an unterminated string.
     */
    private static String readString(String json,int openQuote){
        StringBuilder b=new StringBuilder();
        int n=json.length();
        for(int i=openQuote+1;i<n;i++){
            char c=json.charAt(i);
            if(c=='"')return b.toString();
            if(c=='\\'){
                if(i+1>=n)return null;            // dangling escape
                char e=json.charAt(++i);
                switch(e){
                    case '"':b.append('"');break;case '\\':b.append('\\');break;case '/':b.append('/');break;
                    case 'n':b.append('\n');break;case 'r':b.append('\r');break;case 't':b.append('\t');break;
                    case 'b':b.append('\b');break;case 'f':b.append('\f');break;
                    case 'u':{
                        if(i+4>=n)return null;     // truncated 4-hex escape
                        int unit=hex4(json,i+1);
                        if(unit<0)return null;
                        i+=4;
                        if(unit>=0xD800&&unit<=0xDBFF                     // high surrogate: pair it
                                &&i+6<n&&json.charAt(i+1)=='\\'&&json.charAt(i+2)=='u'){
                            int low=hex4(json,i+3);
                            if(low>=0xDC00&&low<=0xDFFF){b.append((char)unit).append((char)low);i+=6;break;}
                        }
                        b.append((char)unit);      // BMP char, or an unpaired surrogate (kept verbatim)
                        break;
                    }
                    default:b.append(e);
                }
            }else b.append(c);
        }
        return null;                              // unterminated string
    }

    /** Four hex digits at {@code at} as an int, or -1 if any is not a hex digit. */
    private static int hex4(String json,int at){
        int v=0;
        for(int k=0;k<4;k++){int d=Character.digit(json.charAt(at+k),16);if(d<0)return -1;v=(v<<4)|d;}
        return v;
    }
}
