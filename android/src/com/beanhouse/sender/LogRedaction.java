package com.beanhouse.sender;

/**
 * Pure log-hygiene helper: the owner-supplied preparation credential is interpolated into
 * prepare/health request URLs (e.g. {@code /api/prepare?token=<credential>}), so any logged URL/route
 * would leak it into diagnostics. {@link #redactToken} rewrites a {@code token=} query-param VALUE to
 * {@code ***} for logging ONLY — the real URL used on the wire is unchanged. No android.* — host-tested.
 */
final class LogRedaction {
    static final String MASK="***";
    private LogRedaction(){}

    /**
     * Returns {@code url} with every {@code ?token=...} / {@code &token=...} query-param value replaced
     * by {@code ***}. Non-token text is untouched; a null input returns null. The token value itself is
     * never mutated for the request — this is a logging-only transform.
     */
    static String redactToken(String url){
        if(url==null)return null;
        int n=url.length();
        StringBuilder b=new StringBuilder(n);
        int i=0;
        while(i<n){
            char c=url.charAt(i);
            b.append(c);
            if((c=='?'||c=='&')&&url.regionMatches(i+1,"token=",0,6)){
                b.append("token=").append(MASK);
                int j=i+1+6;                       // skip the real value up to the next '&' or end
                while(j<n&&url.charAt(j)!='&')j++;
                i=j;
                continue;
            }
            i++;
        }
        return b.toString();
    }
}
