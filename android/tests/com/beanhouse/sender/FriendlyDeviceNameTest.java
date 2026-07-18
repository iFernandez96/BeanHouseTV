package com.beanhouse.sender;

public final class FriendlyDeviceNameTest {
    public static void main(String[] args){assertValid("  Living   Room\nPhone  ","Living Room Phone");assertInvalid(" ");assertInvalid("x");assertInvalid("Phone\u0000Name");assertInvalid(repeat("x",41));assertValid("Mushu’s Phone","Mushu’s Phone");assertEquals("Samsung ExamplePhone",FriendlyDeviceName.defaultName("samsung","ExamplePhone"));System.out.println("FriendlyDeviceNameTest passed");}
    private static void assertValid(String raw,String expected){FriendlyDeviceName.Result value=FriendlyDeviceName.validate(raw);if(!value.valid||!expected.equals(value.value))throw new AssertionError(value.error+" value="+value.value);}
    private static void assertInvalid(String raw){if(FriendlyDeviceName.validate(raw).valid)throw new AssertionError("expected invalid: "+raw);}
    private static String repeat(String value,int count){StringBuilder result=new StringBuilder();while(count-->0)result.append(value);return result.toString();}
    private static void assertEquals(Object expected,Object actual){if(!expected.equals(actual))throw new AssertionError("expected="+expected+" actual="+actual);}
}
