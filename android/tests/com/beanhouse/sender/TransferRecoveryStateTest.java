package com.beanhouse.sender;

public final class TransferRecoveryStateTest {
    private static final String TOKEN="0123456789abcdef"+"0123456789abcdef"+"0123456789abcdef";
    private static int assertions;

    public static void main(String[] args){
        TransferRecoveryState.Validation active=valid(true,false,400,"http://192.0.2.8:8790/file/"+TOKEN,2.5,-1);
        check(active.isValid(),"active state validates");
        check(active.state.shouldResumeServing(),"active state resumes");
        check(active.state.received==400,"progress survives");
        check(active.state.url.equals("http://192.0.2.8:8790/file/"+TOKEN),"exact URL survives");
        check(TransferRecoveryState.defaultUrl("192.0.2.8",TOKEN).equals(active.state.url),"legacy URL migration is stable");
        check(TransferRecoveryState.routeMatches(active.state.url,"192.0.2.8",TOKEN),"persisted URL matches the current active route");
        check(!TransferRecoveryState.routeMatches(active.state.url,"192.0.2.9",TOKEN),"changed active route invalidates automatic recovery");
        check(!TransferRecoveryState.routeMatches(active.state.url,"",TOKEN),"missing active route fails recovery closed");

        TransferRecoveryState.Validation legacy=TransferRecoveryState.validate(0,"content://movie","Film.mkv",1000,TOKEN,TransferRecoveryState.defaultUrl("192.0.2.8",TOKEN),true,false,400,"Ready",2.5,-1);
        check(legacy.isValid()&&legacy.state.shouldResumeServing(),"0.5 state migrates as resumable");

        TransferRecoveryState.Validation blocked=valid(true,true,400,"http://192.0.2.8:8790/file/"+TOKEN,2.5,-1);
        check(blocked.isValid(),"blocked state remains readable");
        check(!blocked.state.active&&!blocked.state.shouldResumeServing(),"cancel wins over active");

        check(!TransferRecoveryState.validate(1,"content://movie","Film",1000,"short","http://192.0.2.8:8790/file/short",true,false,0,"",0,-1).isValid(),"short token rejected");
        check(!valid(true,false,0,"http://192.0.2.8:8790/file/not-"+TOKEN,0,-1).isValid(),"URL/token mismatch rejected");
        check(!valid(true,false,0,"https://192.0.2.8:8790/file/"+TOKEN,0,-1).isValid(),"HTTPS URL mismatch rejected");
        check(!valid(true,false,0,"http://192.0.2.8:8080/file/"+TOKEN,0,-1).isValid(),"wrong serving port rejected");
        check(!valid(true,false,1001,"http://192.0.2.8:8790/file/"+TOKEN,0,-1).isValid(),"out-of-bounds progress rejected");
        check(!TransferRecoveryState.validate(2,"content://movie","Film",1000,TOKEN,"http://192.0.2.8:8790/file/"+TOKEN,true,false,0,"",0,-1).isValid(),"future schema rejected");

        TransferRecoveryState.Validation normalized=valid(false,false,0,"http://192.0.2.8:8790/file/"+TOKEN,Double.NaN,-9);
        check(normalized.state.bytesPerSecond==0,"invalid rate normalized");
        check(normalized.state.etaSeconds==-1,"invalid ETA normalized");
        System.out.println("TransferRecoveryStateTest passed: "+assertions+" assertions");
    }

    private static TransferRecoveryState.Validation valid(boolean active,boolean blocked,long received,String url,double rate,long eta){return TransferRecoveryState.validate(1,"content://movie","Film.mkv",1000,TOKEN,url,active,blocked,received,"Ready",rate,eta);}
    private static void check(boolean condition,String message){assertions++;if(!condition)throw new AssertionError(message);}
}
