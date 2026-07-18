package com.beanhouse.sender;

public final class TvAppLauncherTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    // Live probe bodies from tv-control-protocol.md §1.2 (verified against the real set).
    private static final String BEANHOUSE_STATUS=
        "{\"id\":\"uyFx2sjYOv.BeanHouseTV\",\"name\":\"BeanHouseTV\",\"running\":true,\"version\":\"0.6.1\",\"visible\":true}";
    private static final String YOUTUBE_STATUS=
        "{\"id\":\"111299001912\",\"name\":\"YouTube\",\"running\":true,\"version\":\"2.1.527\",\"visible\":false}";

    public static void main(String[] args){
        // URL construction (tv-control-protocol.md §5) — the exact verified endpoints.
        check(TvAppLauncher.applicationUrl("192.0.2.68","uyFx2sjYOv.BeanHouseTV")
            .equals("http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV"),"application URL is byte-exact");
        check(TvAppLauncher.deviceInfoUrl("192.0.2.68").equals("http://192.0.2.68:8001/api/v2/"),"device-info URL is byte-exact");
        check(TvAppLauncher.PORT==8001,"REST rides :8001 (the wss key channel is :8002)");

        // Status parse: the real foregrounded body.
        TvAppLauncher.AppStatus beanhouse=TvAppLauncher.parseStatus(BEANHOUSE_STATUS);
        check(beanhouse!=null,"BeanHouse status parses");
        check(beanhouse.running,"running true");
        check(beanhouse.visible,"visible true");
        check("0.6.1".equals(beanhouse.version),"version 0.6.1");

        // Backgrounded app: running but not visible drives the POST decision in openApp().
        TvAppLauncher.AppStatus youtube=TvAppLauncher.parseStatus(YOUTUBE_STATUS);
        check(youtube!=null,"YouTube status parses");
        check(youtube.running&&!youtube.visible,"running but not visible");
        check("2.1.527".equals(youtube.version),"YouTube version");

        // Cold app / partial bodies.
        TvAppLauncher.AppStatus cold=TvAppLauncher.parseStatus("{\"running\":false,\"visible\":false}");
        check(cold!=null&&!cold.running&&!cold.visible&&cold.version==null,"cold app parses without a version");
        check(TvAppLauncher.parseStatus("{\"id\":\"x\"}")==null,"body without running/visible is unparseable");
        check(TvAppLauncher.parseStatus("not json")==null,"garbage is unparseable");
        check(TvAppLauncher.parseStatus(null)==null,"null body is unparseable");
        TvAppLauncher.AppStatus quoted=TvAppLauncher.parseStatus("{\"running\":\"true\",\"visible\":\"false\"}");
        check(quoted!=null&&quoted.running&&!quoted.visible,"quoted booleans tolerated");

        // openApp poll budget (spec §5: poll GET up to ~5s at 250-500ms).
        check(TvAppLauncher.OPEN_POLL_TIMEOUT_MS==5000,"openApp polls up to 5s");
        check(TvAppLauncher.OPEN_POLL_INTERVAL_MS>=250&&TvAppLauncher.OPEN_POLL_INTERVAL_MS<=500,"poll interval within spec band");

        // Note: live GET/POST/DELETE against :8001 are on-device checks (POST launch of
        // uyFx2sjYOv.BeanHouseTV was verified returning running/visible this session).
        System.out.println("TvAppLauncherTest passed: "+assertions+" assertions");
    }
}
