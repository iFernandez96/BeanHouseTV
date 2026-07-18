package com.beanhouse.sender;

public final class HttpRouteTest {
    private static int assertions;
    public static void main(String[] args){assertRoute(HttpRoute.Kind.CATALOG,"/source/catalog?doc=x");assertRoute(HttpRoute.Kind.THUMBNAIL,"/source/thumbnail?doc=x");assertRoute(HttpRoute.Kind.PROBE,"/source/probe?doc=x");assertRoute(HttpRoute.Kind.HASH,"/source/hash?doc=x");assertRoute(HttpRoute.Kind.MEDIA,"/source/media?doc=x");assertRoute(HttpRoute.Kind.TRANSFER,"/file/token");assertRoute(HttpRoute.Kind.UNKNOWN,"/source/missing");assertRoute(HttpRoute.Kind.UNKNOWN,"http://example/source/probe");assertEquals("/source/probe",HttpRoute.path("/source/probe?doc=a%2Fb"));System.out.println("HttpRouteTest passed: "+assertions+" assertions");}
    private static void assertRoute(HttpRoute.Kind expected,String target){assertions++;if(expected!=HttpRoute.classify(target))throw new AssertionError(target+" expected="+expected+" actual="+HttpRoute.classify(target));}
    private static void assertEquals(String expected,String actual){assertions++;if(!expected.equals(actual))throw new AssertionError("expected="+expected+" actual="+actual);}
}
