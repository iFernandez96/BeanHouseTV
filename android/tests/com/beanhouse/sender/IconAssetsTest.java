package com.beanhouse.sender;

/** Host tests for {@link IconAssets} — the #21 tofu-glyph replacement policy. */
public final class IconAssetsTest {
    private static int failures;

    public static void main(String[] args){
        // The confirmed tofu glyph and every risk-block glyph the remote used must map to an asset.
        expect("power maps",IconAssets.POWER.equals(IconAssets.assetFor(0x23FB)));
        expect("home maps",IconAssets.HOME.equals(IconAssets.assetFor(0x2302)));
        expect("play/pause maps",IconAssets.PLAY_PAUSE.equals(IconAssets.assetFor(0x23EF)));
        expect("enter maps",IconAssets.ENTER.equals(IconAssets.assetFor(0x23CE)));
        expect("keyboard maps",IconAssets.KEYBOARD.equals(IconAssets.assetFor(0x2328)));
        // Risk-block detection brackets.
        expect("block start risky",IconAssets.tofuRisk(0x2300));
        expect("block end risky",IconAssets.tofuRisk(0x23FF));
        expect("below block safe",!IconAssets.tofuRisk(0x22FF));
        expect("above block safe",!IconAssets.tofuRisk(0x2400));
        // No safe-listed text glyph may live in the risk block.
        for(int i=0;i<IconAssets.SAFE_TEXT_GLYPHS.length();){
            int cp=IconAssets.SAFE_TEXT_GLYPHS.codePointAt(i);
            expect("safe glyph U+"+Integer.toHexString(cp)+" outside risk block",!IconAssets.tofuRisk(cp));
            i+=Character.charCount(cp);
        }
        // Every verified-exception glyph must actually be in the risk block (else it belongs in SAFE).
        for(int i=0;i<IconAssets.VERIFIED_RISK_GLYPHS.length();){
            int cp=IconAssets.VERIFIED_RISK_GLYPHS.codePointAt(i);
            expect("verified glyph U+"+Integer.toHexString(cp)+" inside risk block",IconAssets.tofuRisk(cp));
            i+=Character.charCount(cp);
        }
        // Asset names are stable resource identifiers (lowercase, ic_ prefix).
        String[] assets={IconAssets.POWER,IconAssets.HOME,IconAssets.PLAY_PAUSE,IconAssets.ENTER,
                         IconAssets.KEYBOARD,IconAssets.POINTER,IconAssets.TRACKPAD,IconAssets.DPAD,
                         IconAssets.KEYS,IconAssets.MIC};
        for(String asset:assets)expect("asset name valid: "+asset,asset.startsWith("ic_")&&asset.equals(asset.toLowerCase()));
        expect("no replacement for safe glyph",IconAssets.assetFor(0x2039)==null);

        if(failures>0){System.err.println(failures+" IconAssets test(s) failed");System.exit(1);}
        System.out.println("IconAssetsTest passed");
    }

    private static void expect(String name,boolean ok){
        if(!ok){failures++;System.err.println("FAIL: "+name);}
    }
}
