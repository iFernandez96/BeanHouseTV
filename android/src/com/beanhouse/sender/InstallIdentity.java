package com.beanhouse.sender;

import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

public final class InstallIdentity {
    private static final Pattern ID=Pattern.compile("^phone-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$");
    private InstallIdentity(){}
    public static boolean isValid(String value){return value!=null&&ID.matcher(value.toLowerCase(Locale.US)).matches();}
    public static String fromUuid(UUID uuid){if(uuid==null)throw new IllegalArgumentException("uuid required");return"phone-"+uuid.toString().toLowerCase(Locale.US);}
}
