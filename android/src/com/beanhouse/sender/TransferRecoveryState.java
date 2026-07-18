package com.beanhouse.sender;

import java.net.URI;
import java.util.regex.Pattern;

/** Pure state validation for process-death transfer recovery. */
final class TransferRecoveryState {
    static final int SCHEMA_VERSION=1;
    private static final Pattern TOKEN=Pattern.compile("^[0-9a-f]{48}$");

    final String uri,name,token,url,message;
    final long size,received,etaSeconds;
    final double bytesPerSecond;
    final boolean active,blocked;

    private TransferRecoveryState(String uri,String name,long size,String token,String url,boolean active,boolean blocked,long received,String message,double rate,long eta){
        this.uri=uri;this.name=name;this.size=size;this.token=token;this.url=url;this.blocked=blocked;this.active=active&&!blocked;this.received=received;this.message=message;bytesPerSecond=rate;etaSeconds=eta;
    }

    boolean shouldResumeServing(){return active&&!blocked;}

    static Validation validate(int schema,String uri,String name,long size,String token,String url,boolean active,boolean blocked,long received,String message,double rate,long eta){
        if(schema<0||schema>SCHEMA_VERSION)return Validation.invalid("unsupported_schema");
        if(uri==null||uri.trim().length()==0||uri.length()>8192)return Validation.invalid("invalid_uri");
        if(size<=0)return Validation.invalid("invalid_size");
        if(token==null||!TOKEN.matcher(token).matches())return Validation.invalid("invalid_token");
        if(!validUrl(url,token))return Validation.invalid("invalid_url");
        if(received<0||received>size)return Validation.invalid("invalid_received");
        String safeName=name==null?"":name.trim();if(safeName.length()==0)safeName="House film.mp4";if(safeName.length()>512)safeName=safeName.substring(0,512);
        String safeMessage=message==null?"":message.trim();if(safeMessage.length()>1024)safeMessage=safeMessage.substring(0,1024);
        double safeRate=Double.isNaN(rate)||Double.isInfinite(rate)||rate<0?0:rate;
        long safeEta=eta<-1?-1:eta;
        return Validation.valid(new TransferRecoveryState(uri,safeName,size,token,url,active,blocked,received,safeMessage,safeRate,safeEta));
    }

    static String defaultUrl(String host,String token){return "http://"+host+":8790/file/"+token;}

    static boolean routeMatches(String url,String host,String token){
        if(host==null||host.length()==0||!validUrl(url,token))return false;
        try{return host.equalsIgnoreCase(new URI(url).getHost());}catch(Exception ignored){return false;}
    }

    private static boolean validUrl(String value,String token){
        if(value==null||value.length()>2048)return false;
        try{
            URI parsed=new URI(value);
            return "http".equalsIgnoreCase(parsed.getScheme())&&parsed.getHost()!=null&&parsed.getHost().length()>0&&parsed.getPort()==8790&&parsed.getUserInfo()==null&&parsed.getQuery()==null&&parsed.getFragment()==null&&("/file/"+token).equals(parsed.getPath());
        }catch(Exception ignored){return false;}
    }

    static final class Validation {
        final TransferRecoveryState state;
        final String error;
        private Validation(TransferRecoveryState state,String error){this.state=state;this.error=error;}
        static Validation valid(TransferRecoveryState state){return new Validation(state,null);}
        static Validation invalid(String error){return new Validation(null,error);}
        boolean isValid(){return state!=null;}
    }
}
