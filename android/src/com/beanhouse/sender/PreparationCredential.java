package com.beanhouse.sender;

/** Pure validation for the owner-supplied preparation API credential. */
final class PreparationCredential {
    static final int MIN_LENGTH=32;
    static final int MAX_LENGTH=128;

    static final class Result {
        final boolean valid;
        final String value,error;
        private Result(boolean ok,String normalized,String message){valid=ok;value=normalized;error=message;}
    }

    private PreparationCredential(){}

    static Result validate(String raw){
        String value=raw==null?"":raw.trim();
        if(value.length()<MIN_LENGTH)return invalid("Enter the preparation credential from the computer configuration.");
        if(value.length()>MAX_LENGTH)return invalid("The preparation credential is too long.");
        for(int i=0;i<value.length();i++){
            char c=value.charAt(i);
            boolean safe=(c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='-'||c=='_'||c=='.'||c=='~';
            if(!safe)return invalid("Use only letters, numbers, dots, dashes, underscores, or tildes.");
        }
        return new Result(true,value,null);
    }

    static Result failure(String message){return invalid(message);}
    private static Result invalid(String message){return new Result(false,null,message);}
}
