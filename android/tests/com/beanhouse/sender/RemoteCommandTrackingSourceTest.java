package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

/** Source contract: D-pad terminal failures must reach the same visible feedback path as buttons. */
public final class RemoteCommandTrackingSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        String root=args.length>0?args[0]:".";
        String source=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/RemoteSection.java")),StandardCharsets.UTF_8);
        check(source.contains("private void trackAppCommand(final View button,String name,String argsJson)"),"remote controls share tracked command delivery");
        check(source.contains("trackAppCommand(v,\"dpad\",\"{\\\"key\\\":\\\"\"+appKey+\"\\\"}\")"),"app-plane D-pad is terminal-ack tracked");
        check(source.contains("Pending p=pending.remove(cid)")&&source.contains("Toast.makeText(host,phaseMessage(phase,code)"),"ignored D-pad ack becomes visible feedback");
        System.out.println("RemoteCommandTrackingSourceTest passed: "+assertions+" assertions");
    }
}
