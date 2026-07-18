package com.beanhouse.sender;

public final class DiagnosticEndpointPlanTest {
    public static void main(String[] args){assertEquals(DiagnosticEndpointPlan.LAN_URL,DiagnosticEndpointPlan.url(0));assertEquals(DiagnosticEndpointPlan.TAILNET_URL,DiagnosticEndpointPlan.url(1));assertArray(new int[]{0,1},DiagnosticEndpointPlan.order(-1));assertArray(new int[]{0,1},DiagnosticEndpointPlan.order(0));assertArray(new int[]{1,0},DiagnosticEndpointPlan.order(1));System.out.println("DiagnosticEndpointPlanTest passed");}
    private static void assertEquals(Object expected,Object actual){if(!expected.equals(actual))throw new AssertionError("expected="+expected+" actual="+actual);}
    private static void assertArray(int[] expected,int[] actual){if(expected.length!=actual.length)throw new AssertionError("length");for(int i=0;i<expected.length;i++)if(expected[i]!=actual[i])throw new AssertionError("index="+i);}
}
