package com.beanhouse.sender;

/**
 * Pure catalog of the Samsung-store apps the remote can launch and recognize on the REST app
 * plane (:8001; tv-control-protocol.md §5 — no token applies). App IDs come in two shapes on
 * Tizen: numeric Smart-Hub product IDs (Netflix, YouTube, Prime) and org-prefixed package IDs
 * (e.g. {@code rJeHak5zRg.Crunchyroll}, same shape as BeanHouseTV's own {@code uyFx2sjYOv.BeanHouseTV}).
 * An ID this TV doesn't have installed answers 404, which callers treat as "not this one"
 * (detection) or a graceful "isn't installed" (launch). BeanHouseTV itself is NOT in the catalog —
 * it is the hero flow with its own endpoint identity. No android.* — host-tested.
 *
 * <p>NOTE: the Crunchyroll and Samsung-browser IDs below are best-effort and UNVERIFIED (the TV
 * was off when they were added). A wrong ID degrades to the clean "isn't installed" message, and
 * fixing it is a one-line edit here — confirm the real IDs by reading the TV's installed-app list
 * once it is on.
 */
final class TvAppCatalog {
    /**
     * One launchable/recognizable app: Samsung app ID, full label (status line + a11y), short chip
     * label, the brand's signature ARGB accent, and a {@code logo} key the renderer maps to a
     * brand drawable (netflix/youtube/crunchyroll) or a drawn mark (prime/browser). Colours are
     * plain ints so this stays android-free and host-tested.
     */
    static final class Entry {
        final String appId,label,chip,logo;
        final int bg,fg;   // tile background + logo/mark colour, each brand's official palette (ARGB)
        Entry(String appId,String label,String chip,int bg,int fg,String logo){
            this.appId=appId;this.label=label;this.chip=chip;this.bg=bg;this.fg=fg;this.logo=logo;
        }
    }

    private static final Entry[] ENTRIES={
        // Verified against the live ExampleTV (2026-07-17, :8001 GET returned the app name).
        // Colours are each brand's own icon palette (white mark tinted onto the brand background).
        new Entry("3201907018807","Netflix","Netflix",0xFF000000,0xFFE50914,"netflix"),        // red N on black
        new Entry("3201910019365","Prime Video","Prime",0xFF00A8E1,0xFFFFFFFF,"prime"),        // white on Prime blue
        new Entry("111299001912","YouTube","YouTube",0xFFFF0000,0xFFFFFFFF,"youtube"),         // white on YouTube red
        new Entry("3202010022079","Internet Browser","Browser",0xFF1F6FEB,0xFFFFFFFF,"browser"), // white globe on blue
        // Crunchyroll is installed per the owner but under an id not in any common list, and this
        // TV refuses app enumeration — id still pending. A wrong id degrades to "isn't installed".
        new Entry("rJeHak5zRg.Crunchyroll","Crunchyroll","Crunchyroll",0xFFF47521,0xFFFFFFFF,"crunchyroll"), // white on orange
    };
    private TvAppCatalog(){}

    /** Defensive copy: callers may not mutate the catalog order the chips render in. */
    static Entry[] entries(){
        Entry[] copy=new Entry[ENTRIES.length];
        System.arraycopy(ENTRIES,0,copy,0,ENTRIES.length);
        return copy;
    }

    /** Label for a catalog app ID; null for unknown IDs (including BeanHouse's own). */
    static String labelFor(String appId){
        if(appId==null)return null;
        for(Entry entry:ENTRIES)if(entry.appId.equals(appId))return entry.label;
        return null;
    }

    /**
     * Launch/status guard: an ID rides into a {@code /api/v2/applications/<id>} URL path, so allow
     * only the Samsung app-id charset — letters, digits, dot, underscore — which covers both the
     * numeric Smart-Hub IDs and the org-prefixed package IDs, and blocks path traversal / injection.
     */
    static boolean isValidAppId(String appId){
        if(appId==null||appId.length()==0||appId.length()>64)return false;
        for(int i=0;i<appId.length();i++){
            char c=appId.charAt(i);
            boolean ok=(c>='0'&&c<='9')||(c>='a'&&c<='z')||(c>='A'&&c<='Z')||c=='.'||c=='_';
            if(!ok)return false;
        }
        return true;
    }
}
