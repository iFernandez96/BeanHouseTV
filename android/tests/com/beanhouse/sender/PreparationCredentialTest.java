package com.beanhouse.sender;

public final class PreparationCredentialTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        String example="example_owner_credential_0123456789";
        PreparationCredential.Result valid=PreparationCredential.validate("  "+example+"  ");
        check(valid.valid,"valid credential accepted");
        check(example.equals(valid.value),"credential trimmed");
        check(!PreparationCredential.validate(null).valid,"null rejected");
        check(!PreparationCredential.validate("").valid,"blank rejected");
        check(!PreparationCredential.validate("too-short").valid,"short rejected");
        check(!PreparationCredential.validate(example+"?").valid,"query delimiter rejected");
        check(!PreparationCredential.validate(example+" ").value.contains(" "),"outer whitespace removed");
        StringBuilder oversized=new StringBuilder();for(int i=0;i<PreparationCredential.MAX_LENGTH+1;i++)oversized.append('a');
        check(!PreparationCredential.validate(oversized.toString()).valid,"oversized rejected");
        System.out.println("PreparationCredentialTest passed: "+assertions+" assertions");
    }
}
