package com.beanhouse.sender;

public final class HttpRoute {
    public enum Kind {CATALOG,THUMBNAIL,PROBE,HASH,MEDIA,TRANSFER,UNKNOWN}
    private HttpRoute(){}
    public static Kind classify(String target){String path=path(target);if("/source/catalog".equals(path))return Kind.CATALOG;if("/source/thumbnail".equals(path))return Kind.THUMBNAIL;if("/source/probe".equals(path))return Kind.PROBE;if("/source/hash".equals(path))return Kind.HASH;if("/source/media".equals(path))return Kind.MEDIA;if(path.startsWith("/file/")&&path.length()>6)return Kind.TRANSFER;return Kind.UNKNOWN;}
    public static String path(String target){if(target==null||!target.startsWith("/"))return"";int question=target.indexOf('?'),fragment=target.indexOf('#'),end=target.length();if(question>=0)end=Math.min(end,question);if(fragment>=0)end=Math.min(end,fragment);return target.substring(0,end);}
}
