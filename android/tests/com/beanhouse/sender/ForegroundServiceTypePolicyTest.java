package com.beanhouse.sender;

import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class ForegroundServiceTypePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        check(!ForegroundServiceTypePolicy.useTypedOverload(33,34),"old OS uses the two-argument overload");
        check(!ForegroundServiceTypePolicy.useTypedOverload(34,28),"legacy target on Android 14 uses the two-argument overload");
        check(ForegroundServiceTypePolicy.useTypedOverload(34,34),"Android 14 target 34 may use the typed overload");
        if(args.length==1){
            String root=args[0],service=read(root+"/src/com/beanhouse/sender/TransferService.java"),manifest=read(root+"/AndroidManifest.xml");
            check(service.contains("ForegroundServiceTypePolicy.useTypedOverload(Build.VERSION.SDK_INT,getApplicationInfo().targetSdkVersion)"),"runtime checks both OS and application target SDK");
            check(!manifest.contains("foregroundServiceType=\"dataSync\""),"legacy target-28 manifest does not declare target-34 dataSync type");
        }
        System.out.println("ForegroundServiceTypePolicyTest passed: "+assertions+" assertions");
    }
    private static String read(String path)throws Exception{return new String(Files.readAllBytes(Paths.get(path)),Charset.forName("UTF-8"));}
}
