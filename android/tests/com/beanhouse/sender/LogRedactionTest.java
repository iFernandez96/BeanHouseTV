package com.beanhouse.sender;

/** Host tests for {@link LogRedaction} — the prepare/health token must never survive into logs. */
public final class LogRedactionTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    private static final String EXAMPLE_VALUE="example_preparation_"+"credential_for_redaction_tests";

    public static void main(String[] args){
        // First query param.
        check("/api/prepare?token=***".equals(LogRedaction.redactToken("/api/prepare?token="+EXAMPLE_VALUE)),"first-param token masked");
        // Path segment before the token.
        check("/api/prepare/abc123?token=***".equals(LogRedaction.redactToken("/api/prepare/abc123?token="+EXAMPLE_VALUE)),"token after a path id masked");
        // Token followed by another param — mask only the value, keep the rest.
        check("/api/health?token=***&x=1".equals(LogRedaction.redactToken("/api/health?token="+EXAMPLE_VALUE+"&x=1")),"trailing params preserved");
        // Token as a later param.
        check("/p?a=1&token=***".equals(LogRedaction.redactToken("/p?a=1&token="+EXAMPLE_VALUE)),"later-param token masked");
        // Full URL form.
        check("http://h:8787/api/prepare?token=***".equals(LogRedaction.redactToken("http://h:8787/api/prepare?token="+EXAMPLE_VALUE)),"full url masked");

        // The secret never appears in the output.
        check(LogRedaction.redactToken("/api/prepare?token="+EXAMPLE_VALUE).indexOf(EXAMPLE_VALUE)<0,"example value absent from redacted output");

        // No token → unchanged; null → null; empty → empty.
        check("/api/prepare".equals(LogRedaction.redactToken("/api/prepare")),"no token → unchanged");
        check(LogRedaction.redactToken(null)==null,"null → null");
        check("".equals(LogRedaction.redactToken("")),"empty → empty");
        // A field merely named token-ish but not a query param is left alone.
        check("/tokens/list".equals(LogRedaction.redactToken("/tokens/list")),"non-query 'token' text untouched");

        System.out.println("LogRedactionTest passed: "+assertions+" assertions");
    }
}
