package com.beanhouse.sender;

public final class PadRoutePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        // Green: the app WS outranks everything (design-revision §5.2 — app plane when BeanHouse is up).
        check(PadRoutePolicy.route(true,false,true,true)==PadRoutePolicy.APP_PLANE,"green routes app plane");
        check(PadRoutePolicy.route(true,false,true,false)==PadRoutePolicy.APP_PLANE,"green needs no pairing");
        check(PadRoutePolicy.route(true,false,false,false)==PadRoutePolicy.APP_PLANE,"app WS over tailscale still green even when :8001 is off-LAN");

        // Stale green: a native app (YouTube) foregrounded, the widget is suspended but its hello
        // lingers — the TV-plane truth demotes to Samsung keys so the pad keeps landing.
        check(PadRoutePolicy.route(true,true,true,true)==PadRoutePolicy.TV_PLANE,"stale hello behind YouTube rides Samsung keys");
        check(PadRoutePolicy.route(true,true,true,false)==PadRoutePolicy.TV_PLANE_DORMANT,"stale hello unpaired sits dormant (JIT pairing on touch)");

        // Amber: TV on another context — Samsung keys, token-gated.
        check(PadRoutePolicy.route(false,true,true,true)==PadRoutePolicy.TV_PLANE,"amber paired rides Samsung keys");
        check(PadRoutePolicy.route(false,true,true,false)==PadRoutePolicy.TV_PLANE_DORMANT,"amber unpaired sits dormant (JIT pairing on touch)");

        // Asleep/off-LAN: quiet, the hero offers wake.
        check(PadRoutePolicy.route(false,false,false,true)==PadRoutePolicy.UNAVAILABLE,"unreachable is unavailable even when paired");
        check(PadRoutePolicy.route(false,false,false,false)==PadRoutePolicy.UNAVAILABLE,"unreachable unpaired is unavailable");

        // The demotion fact itself: only an affirmative REST not-visible counts.
        check(PadRoutePolicy.widgetBackgrounded(true,false),"reachable + not visible = backgrounded");
        check(!PadRoutePolicy.widgetBackgrounded(true,true),"BeanHouse foreground is not backgrounded");
        check(!PadRoutePolicy.widgetBackgrounded(false,false),"an asleep TV proves nothing about the widget");

        // Liveness helpers drive the opacity grammar (opacity tracks routing context).
        check(PadRoutePolicy.isLive(PadRoutePolicy.APP_PLANE),"app plane is live");
        check(PadRoutePolicy.isLive(PadRoutePolicy.TV_PLANE),"tv plane is live");
        check(!PadRoutePolicy.isLive(PadRoutePolicy.TV_PLANE_DORMANT),"dormant is not live");
        check(!PadRoutePolicy.isLive(PadRoutePolicy.UNAVAILABLE),"unavailable is not live");
        check(PadRoutePolicy.isDormant(PadRoutePolicy.TV_PLANE_DORMANT),"dormant flag");
        check(!PadRoutePolicy.isDormant(PadRoutePolicy.TV_PLANE),"paired tv plane is not dormant");

        // App-key -> Samsung KEY_* map (tv-control-protocol §4.1) — the amber fallback wire.
        check("KEY_UP".equals(PadRoutePolicy.tvKeyFor("up")),"up maps");
        check("KEY_DOWN".equals(PadRoutePolicy.tvKeyFor("down")),"down maps");
        check("KEY_LEFT".equals(PadRoutePolicy.tvKeyFor("left")),"left maps");
        check("KEY_RIGHT".equals(PadRoutePolicy.tvKeyFor("right")),"right maps");
        check("KEY_ENTER".equals(PadRoutePolicy.tvKeyFor("enter")),"enter maps");
        check("KEY_RETURN".equals(PadRoutePolicy.tvKeyFor("back")),"back maps to KEY_RETURN (the reliable one)");
        check("KEY_HOME".equals(PadRoutePolicy.tvKeyFor("home")),"home maps");
        check(PadRoutePolicy.tvKeyFor("scroll")==null,"unknown app key has no TV twin");
        check(PadRoutePolicy.tvKeyFor(null)==null,"null is safe");

        // Every mapped key passes the Samsung frame guard (no injection surface).
        String[] names={"up","down","left","right","enter","back","home"};
        for(String name:names)check(TvRemoteProtocol.isValidKey(PadRoutePolicy.tvKeyFor(name)),"mapped key is a valid KEY_* code: "+name);

        // Stable diagnostic names.
        check("app".equals(PadRoutePolicy.name(PadRoutePolicy.APP_PLANE)),"app name");
        check("tv".equals(PadRoutePolicy.name(PadRoutePolicy.TV_PLANE)),"tv name");
        check("tv_dormant".equals(PadRoutePolicy.name(PadRoutePolicy.TV_PLANE_DORMANT)),"dormant name");
        check("unavailable".equals(PadRoutePolicy.name(PadRoutePolicy.UNAVAILABLE)),"unavailable name");
        check("unknown".equals(PadRoutePolicy.name(42)),"unknown name");

        System.out.println("PadRoutePolicyTest passed: "+assertions+" assertions");
    }
}
