package com.beanhouse.sender;

public final class PreparationStateTest {
    private static int assertions;
    public static void main(String[] args){
        String token="0123456789abcdef"+"0123456789abcdef"+"0123456789abcdef";
        String key=PreparationState.keyForToken(token);
        check(key.equals("phone-selected:"+token),"stable key");
        PreparationState queued=valid("job_123","queued",9,-1,"",0,key);
        check(queued.shouldPoll(),"queued polls");
        check(queued.progress==9,"progress retained");
        PreparationState transcoding=valid("job_123","transcoding",41,22,"",0,key);
        check(transcoding.shouldPoll(),"transcoding polls");
        check(transcoding.etaSeconds==22,"eta retained");
        PreparationState ready=valid("job_123","ready",100,0,"http://192.0.2.75:8787/prepared/job_123?token=x",1234,key);
        check(ready.isReady(),"ready output deliverable");
        check(!ready.shouldPoll(),"ready terminal");
        String digest="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",hashUrl="http://192.0.2.75:8787/api/prepare/job_123/hash?token=x";
        PreparationState hashed=PreparationState.validate(1,"job_123",key,"ready",100,0,"http://192.0.2.75:8787/prepared/job_123?token=x","Prepared film.mp4",1234,digest,hashUrl,"","").state;
        check(digest.equals(hashed.outputSha256)&&hashUrl.equals(hashed.outputHashUrl),"ready integrity metadata retained");
        PreparationState failed=valid("job_123","failed",41,-1,"",0,key);
        check(failed.isFailed()&&!failed.shouldPoll(),"failed terminal");
        check(!PreparationState.validate(1,"job_123",key,"ready",100,0,"http://192.0.2.75:8787/api/devices","Prepared film.mp4",1234,"","","","").isValid(),"unrelated URL rejected");
        check(!PreparationState.validate(1,"job_123",key,"ready",100,0,"http://192.0.2.75:8787/prepared/job_123","Prepared film.mp4",1234,"bad","","","").isValid(),"bad digest rejected");
        check(!PreparationState.validate(2,"job_123",key,"queued",0,-1,"","",0,"","","","").isValid(),"future schema rejected");
        check(!PreparationState.validate(1,"job_123",key,"mystery",0,-1,"","",0,"","","","").isValid(),"unknown state rejected");
        boolean tokenRejected=false;try{PreparationState.keyForToken("bad");}catch(IllegalArgumentException expected){tokenRejected=true;}check(tokenRejected,"bad token rejected");
        System.out.println("PreparationStateTest passed: "+assertions+" assertions");
    }
    private static PreparationState valid(String id,String state,int progress,long eta,String url,long size,String key){PreparationState.Validation checked=PreparationState.validate(1,id,key,state,progress,eta,url,"Prepared film.mp4",size,"","","","");check(checked.isValid(),"valid "+state);return checked.state;}
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
}
