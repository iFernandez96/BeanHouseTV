package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tiny dependency-free JSON parser + serializer for the host-side fixture contract test. The
 * shipped app uses org.json (framework); host tests compile with no classpath, so this stands in.
 * Parses to LinkedHashMap / ArrayList / String / Long / Double / Boolean / null.
 */
final class JsonLite {
    private final String s;private int i;
    private JsonLite(String s){this.s=s;}

    static Object parse(String text){JsonLite p=new JsonLite(text);p.ws();Object v=p.value();p.ws();if(p.i!=text.length())throw new RuntimeException("trailing JSON at "+p.i);return v;}

    private Object value(){
        char c=s.charAt(i);
        if(c=='{')return object();
        if(c=='[')return array();
        if(c=='"')return string();
        if(c=='t'){expect("true");return Boolean.TRUE;}
        if(c=='f'){expect("false");return Boolean.FALSE;}
        if(c=='n'){expect("null");return null;}
        return number();
    }
    private Map<String,Object> object(){LinkedHashMap<String,Object> m=new LinkedHashMap<String,Object>();i++;ws();if(s.charAt(i)=='}'){i++;return m;}while(true){ws();String k=string();ws();if(s.charAt(i)!=':')throw new RuntimeException("expected :");i++;ws();m.put(k,value());ws();char c=s.charAt(i++);if(c=='}')return m;if(c!=',')throw new RuntimeException("expected , or }");}}
    private List<Object> array(){ArrayList<Object> a=new ArrayList<Object>();i++;ws();if(s.charAt(i)==']'){i++;return a;}while(true){ws();a.add(value());ws();char c=s.charAt(i++);if(c==']')return a;if(c!=',')throw new RuntimeException("expected , or ]");}}
    private String string(){if(s.charAt(i)!='"')throw new RuntimeException("expected string");i++;StringBuilder b=new StringBuilder();while(true){char c=s.charAt(i++);if(c=='"')return b.toString();if(c=='\\'){char e=s.charAt(i++);switch(e){case '"':b.append('"');break;case '\\':b.append('\\');break;case '/':b.append('/');break;case 'n':b.append('\n');break;case 'r':b.append('\r');break;case 't':b.append('\t');break;case 'b':b.append('\b');break;case 'f':b.append('\f');break;case 'u':b.append((char)Integer.parseInt(s.substring(i,i+4),16));i+=4;break;default:throw new RuntimeException("bad escape");}}else b.append(c);}}
    private Object number(){int start=i;if(s.charAt(i)=='-')i++;while(i<s.length()&&"0123456789.eE+-".indexOf(s.charAt(i))>=0)i++;String n=s.substring(start,i);if(n.indexOf('.')<0&&n.indexOf('e')<0&&n.indexOf('E')<0)return Long.valueOf(Long.parseLong(n));return Double.valueOf(Double.parseDouble(n));}
    private void expect(String w){if(!s.startsWith(w,i))throw new RuntimeException("expected "+w);i+=w.length();}
    private void ws(){while(i<s.length()&&Character.isWhitespace(s.charAt(i)))i++;}

    @SuppressWarnings("unchecked")
    static String serialize(Object o){
        StringBuilder b=new StringBuilder();write(o,b);return b.toString();
    }
    @SuppressWarnings("unchecked")
    private static void write(Object o,StringBuilder b){
        if(o==null){b.append("null");return;}
        if(o instanceof String){b.append(AppCommands.quote((String)o));return;}
        if(o instanceof Boolean||o instanceof Long||o instanceof Double){b.append(String.valueOf(o));return;}
        if(o instanceof Map){b.append('{');boolean first=true;for(Map.Entry<String,Object> e:((Map<String,Object>)o).entrySet()){if(!first)b.append(',');first=false;b.append(AppCommands.quote(e.getKey())).append(':');write(e.getValue(),b);}b.append('}');return;}
        if(o instanceof List){b.append('[');boolean first=true;for(Object e:(List<Object>)o){if(!first)b.append(',');first=false;write(e,b);}b.append(']');return;}
        throw new RuntimeException("cannot serialize "+o.getClass());
    }

    @SuppressWarnings("unchecked")
    static boolean deepEquals(Object a,Object b){
        if(a==null||b==null)return a==b;
        if(a instanceof Map&&b instanceof Map){Map<String,Object> ma=(Map<String,Object>)a,mb=(Map<String,Object>)b;if(ma.size()!=mb.size())return false;for(Map.Entry<String,Object> e:ma.entrySet()){if(!mb.containsKey(e.getKey()))return false;if(!deepEquals(e.getValue(),mb.get(e.getKey())))return false;}return true;}
        if(a instanceof List&&b instanceof List){List<Object> la=(List<Object>)a,lb=(List<Object>)b;if(la.size()!=lb.size())return false;for(int k=0;k<la.size();k++)if(!deepEquals(la.get(k),lb.get(k)))return false;return true;}
        return a.equals(b);
    }
}
