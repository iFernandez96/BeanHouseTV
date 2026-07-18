package com.beanhouse.sender;

import java.util.UUID;

public final class InstallIdentityTest {
    public static void main(String[] args){String id=InstallIdentity.fromUuid(UUID.fromString("123e4567-e89b-42d3-a456-426614174000"));check("phone-123e4567-e89b-42d3-a456-426614174000".equals(id));check(InstallIdentity.isValid(id));check(!InstallIdentity.isValid("phone"));check(!InstallIdentity.isValid("phone-not-a-uuid"));System.out.println("InstallIdentityTest passed: 4 assertions");}
    private static void check(boolean value){if(!value)throw new AssertionError();}
}
