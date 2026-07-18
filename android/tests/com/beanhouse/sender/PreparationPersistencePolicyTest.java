package com.beanhouse.sender;

public final class PreparationPersistencePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static PreparationState state(String id,String phase,int progress,String sha){String token="0123456789abcdef"+"0123456789abcdef"+"0123456789abcdef",key=PreparationState.keyForToken(token);boolean ready="ready".equals(phase);PreparationState.Validation checked=PreparationState.validate(1,id,key,phase,progress,ready?0:-1,ready?"http://phone.test:8787/prepared/"+id:"",ready?"Prepared.mp4":"",ready?1200:0,ready?sha:"",ready?"http://phone.test:8787/api/prepare/"+id+"/hash":"","","");if(!checked.isValid())throw new AssertionError(checked.error);return checked.state;}
    public static void main(String[] args){
        PreparationState queued=state("job_123","queued",1,"");
        check(PreparationPersistencePolicy.requiresDurable(null,queued),"first job id commits");
        check(!PreparationPersistencePolicy.requiresDurable(queued,state("job_123","queued",25,"")),"progress-only update applies asynchronously");
        check(!PreparationPersistencePolicy.requiresDurable(state("job_123","queued",25,""),state("job_123","transcoding",30,"")),"nonterminal phase progress stays async");
        String digest="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        check(PreparationPersistencePolicy.requiresDurable(queued,state("job_123","ready",100,digest)),"ready output and hash commit");
        check(PreparationPersistencePolicy.requiresDurable(queued,state("job_999","queued",1,"")),"job identity change commits");
        check(PreparationPersistencePolicy.requiresDurable(queued,state("job_123","failed",40,"")),"terminal failure commits");
        System.out.println("PreparationPersistencePolicyTest passed: "+assertions+" assertions");
    }
}
