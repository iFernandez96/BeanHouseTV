package com.beanhouse.sender;

public final class AppCommandsTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Exact wire bytes for a dpad command (app-control-protocol.md §2.1).
        String dpad=AppCommands.command("phone-3f2a1c00-0007-4a1b-8c2d-000000000001-7","dpad","{\"key\":\"right\"}",1752686400123L);
        check(dpad.equals("{\"type\":\"app-command\",\"cid\":\"phone-3f2a1c00-0007-4a1b-8c2d-000000000001-7\",\"name\":\"dpad\",\"args\":{\"key\":\"right\"},\"ts\":1752686400123}"),"dpad frame is byte-exact");

        // Arg-less command omits the args key entirely.
        String home=AppCommands.command("cid-1","home",null,5L);
        check(home.equals("{\"type\":\"app-command\",\"cid\":\"cid-1\",\"name\":\"home\",\"ts\":5}"),"arg-less command omits args");
        check(AppCommands.command("cid-1","home","",5L).equals(home),"empty args string is treated as no args");

        // Escaping in cid/name.
        check(AppCommands.quote("a\"b\\c").equals("\"a\\\"b\\\\c\""),"quote escapes quote and backslash");
        check(AppCommands.quote("line\n").equals("\"line\\n\""),"quote escapes control chars");
        String q=AppCommands.command("we\"ird","na\\me",null,1L);
        check(q.contains("\"cid\":\"we\\\"ird\"")&&q.contains("\"name\":\"na\\\\me\""),"cid and name are escaped in the frame");

        // Seek-to args ride through literally.
        String seek=AppCommands.command("cid-2","seek-to","{\"positionMs\":750000}",9L);
        check(seek.equals("{\"type\":\"app-command\",\"cid\":\"cid-2\",\"name\":\"seek-to\",\"args\":{\"positionMs\":750000},\"ts\":9}"),"seek-to args pass through literally");

        System.out.println("AppCommandsTest passed: "+assertions+" assertions");
    }
}
