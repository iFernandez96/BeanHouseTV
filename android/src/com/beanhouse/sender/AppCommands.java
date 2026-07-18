package com.beanhouse.sender;

/**
 * Pure builder for outbound {@code app-command} wire frames (app-control-protocol.md §2.1).
 * The exact bytes are defined here once so they are host-tested against the golden fixtures and
 * reused verbatim by {@link TransferService#sendAppCommand}. No org.json (so it stays
 * host-testable): {@code cid} and {@code name} are JSON-escaped; {@code argsJson} is a
 * caller-provided, already-serialized JSON object inserted literally (or omitted).
 */
final class AppCommands {
    private AppCommands(){}

    static String command(String cid,String name,String argsJson,long ts){
        StringBuilder b=new StringBuilder(64);
        b.append("{\"type\":\"app-command\",\"cid\":").append(quote(cid));
        b.append(",\"name\":").append(quote(name));
        if(argsJson!=null&&argsJson.length()>0)b.append(",\"args\":").append(argsJson);
        b.append(",\"ts\":").append(ts).append('}');
        return b.toString();
    }

    /** JSON string literal with the minimal RFC8259 escaping org.json also applies. */
    static String quote(String value){
        if(value==null)return "\"\"";
        StringBuilder b=new StringBuilder(value.length()+2);
        b.append('"');
        for(int i=0;i<value.length();i++){
            char c=value.charAt(i);
            switch(c){
                case '"':b.append("\\\"");break;
                case '\\':b.append("\\\\");break;
                case '\n':b.append("\\n");break;
                case '\r':b.append("\\r");break;
                case '\t':b.append("\\t");break;
                case '\b':b.append("\\b");break;
                case '\f':b.append("\\f");break;
                default:
                    if(c<0x20)b.append(String.format("\\u%04x",(int)c));
                    else b.append(c);
            }
        }
        b.append('"');
        return b.toString();
    }
}
