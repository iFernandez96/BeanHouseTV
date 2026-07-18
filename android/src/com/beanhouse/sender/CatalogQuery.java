package com.beanhouse.sender;

import java.util.Locale;

public final class CatalogQuery {
    private CatalogQuery(){}
    public static String normalize(String raw){if(raw==null)return"";String value=raw.trim().replaceAll("\\s+"," ");return value.length()>100?value.substring(0,100):value;}
    public static boolean matches(String name,String query){String value=normalize(query);return value.length()==0||(name!=null&&name.toLowerCase(Locale.US).contains(value.toLowerCase(Locale.US)));}
    /** Storage providers expose in-progress camera artifacts as dotfiles. They are not stable media. */
    public static boolean browsableMediaName(String name){return name!=null&&name.length()>0&&name.charAt(0)!='.';}
    public static boolean isSubtitle(String name){String extension=extension(name);return"srt".equals(extension)||"vtt".equals(extension)||"smi".equals(extension)||"sami".equals(extension)||"ass".equals(extension)||"ssa".equals(extension);}
    public static boolean belongsTo(String subtitle,String video){if(!isSubtitle(subtitle))return false;String sidecar=stem(subtitle).toLowerCase(Locale.US),film=stem(video).toLowerCase(Locale.US);return sidecar.equals(film)||sidecar.startsWith(film+".");}
    public static String language(String subtitle,String video){if(!belongsTo(subtitle,video))return"";String suffix=stem(subtitle).substring(stem(video).length());if(suffix.startsWith("."))suffix=suffix.substring(1);for(String token:suffix.split("\\."))if(token.matches("(?i)[a-z]{2,3}(-[a-z]{2,4})?"))return token.toLowerCase(Locale.US);return"";}
    public static boolean forced(String subtitle,String video){if(!belongsTo(subtitle,video))return false;String suffix=stem(subtitle).substring(stem(video).length()).toLowerCase(Locale.US);for(String token:suffix.split("\\."))if("forced".equals(token)||"force".equals(token))return true;return false;}
    public static String label(String subtitle,String video){String language=language(subtitle,video);boolean forced=forced(subtitle,video);if(language.length()==0)return forced?"Forced subtitles":"Subtitles";return language.toUpperCase(Locale.US)+(forced?" • Forced":"");}
    public static String mime(String name){String extension=extension(name);if("vtt".equals(extension))return"text/vtt";if("smi".equals(extension)||"sami".equals(extension))return"application/smil+xml";if("ass".equals(extension)||"ssa".equals(extension))return"text/x-ssa";return"application/x-subrip";}
    private static String extension(String name){String value=name==null?"":name;int dot=value.lastIndexOf('.');return dot<0?"":value.substring(dot+1).toLowerCase(Locale.US);}
    private static String stem(String name){String value=name==null?"":name;int dot=value.lastIndexOf('.');return dot<0?value:value.substring(0,dot);}
}
