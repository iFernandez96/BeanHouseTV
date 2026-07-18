package com.beanhouse.sender;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Pure validation and recovery rules for desktop Prepare for TV jobs. */
final class PreparationState {
    static final int SCHEMA_VERSION=1;
    private static final Pattern ID=Pattern.compile("^[A-Za-z0-9_-]{6,128}$");
    private static final Pattern KEY=Pattern.compile("^[A-Za-z0-9:._-]{8,256}$");
    private static final Pattern TOKEN=Pattern.compile("^[0-9a-f]{48}$");
    private static final Pattern SHA256=Pattern.compile("^[0-9a-fA-F]{64}$");

    final String id,key,state,outputUrl,outputName,outputSha256,outputHashUrl,errorCode,errorMessage;
    final int progress;
    final long etaSeconds,outputSize;

    private PreparationState(String id,String key,String state,int progress,long eta,String outputUrl,String outputName,long outputSize,String outputSha256,String outputHashUrl,String errorCode,String errorMessage){
        this.id=id;this.key=key;this.state=state;this.progress=progress;etaSeconds=eta;this.outputUrl=outputUrl;this.outputName=outputName;this.outputSize=outputSize;this.outputSha256=outputSha256;this.outputHashUrl=outputHashUrl;this.errorCode=errorCode;this.errorMessage=errorMessage;
    }

    static String keyForToken(String token){
        if(token==null||!TOKEN.matcher(token).matches())throw new IllegalArgumentException("Invalid transfer token");
        return "phone-selected:"+token;
    }

    boolean shouldPoll(){return !isTerminal(state);}
    boolean isReady(){return "ready".equals(state)&&outputSize>0&&validOutputUrl(outputUrl);}
    boolean isFailed(){return "failed".equals(state);}

    static boolean isTerminal(String state){return "ready".equals(state)||"failed".equals(state)||"canceled".equals(state);}

    static Validation validate(int schema,String id,String key,String state,int progress,long eta,String outputUrl,String outputName,long outputSize,String outputSha256,String outputHashUrl,String errorCode,String errorMessage){
        if(schema!=SCHEMA_VERSION)return Validation.invalid("unsupported_schema");
        String safeId=trim(id),safeKey=trim(key),safeState=trim(state).toLowerCase(Locale.US);
        if(!ID.matcher(safeId).matches())return Validation.invalid("invalid_id");
        if(!KEY.matcher(safeKey).matches())return Validation.invalid("invalid_key");
        if(!allowedState(safeState))return Validation.invalid("invalid_state");
        int safeProgress=Math.max(0,Math.min(100,progress));long safeEta=eta<-1?-1:eta;
        String safeName=trim(outputName);if(safeName.length()>512)safeName=safeName.substring(0,512);
        String safeCode=trim(errorCode);if(safeCode.length()>128)safeCode=safeCode.substring(0,128);
        String safeMessage=trim(errorMessage);if(safeMessage.length()>1024)safeMessage=safeMessage.substring(0,1024);
        String safeSha256=trim(outputSha256).toLowerCase(Locale.US),safeHashUrl=trim(outputHashUrl);
        if("ready".equals(safeState)&&(outputSize<=0||safeName.length()==0||!validOutputUrl(outputUrl)))return Validation.invalid("invalid_ready_output");
        if("ready".equals(safeState)&&safeSha256.length()>0&&!SHA256.matcher(safeSha256).matches())return Validation.invalid("invalid_output_sha256");
        if("ready".equals(safeState)&&safeHashUrl.length()>0&&!validHashUrl(safeHashUrl))return Validation.invalid("invalid_output_hash_url");
        if(!"ready".equals(safeState)){outputUrl="";safeName="";outputSize=0;safeSha256="";safeHashUrl="";}
        return Validation.valid(new PreparationState(safeId,safeKey,safeState,safeProgress,safeEta,trim(outputUrl),safeName,outputSize,safeSha256,safeHashUrl,safeCode,safeMessage));
    }

    private static boolean allowedState(String value){return "queued".equals(value)||"probing".equals(value)||"remuxing".equals(value)||"transcoding".equals(value)||"verifying".equals(value)||"ready".equals(value)||"failed".equals(value)||"canceled".equals(value);}
    private static boolean validOutputUrl(String value){
        try{URI parsed=new URI(trim(value));String scheme=parsed.getScheme(),path=parsed.getPath();return ("http".equalsIgnoreCase(scheme)||"https".equalsIgnoreCase(scheme))&&parsed.getHost()!=null&&parsed.getHost().length()>0&&parsed.getUserInfo()==null&&parsed.getFragment()==null&&path!=null&&(path.startsWith("/prepared/")||path.startsWith("/media")||path.startsWith("/file/"));}catch(Exception ignored){return false;}
    }
    private static boolean validHashUrl(String value){try{URI parsed=new URI(trim(value));String scheme=parsed.getScheme(),path=parsed.getPath();return ("http".equalsIgnoreCase(scheme)||"https".equalsIgnoreCase(scheme))&&parsed.getHost()!=null&&parsed.getHost().length()>0&&parsed.getUserInfo()==null&&parsed.getFragment()==null&&path!=null&&(path.startsWith("/api/hash")||path.startsWith("/api/prepare/")||path.startsWith("/source/hash")||path.startsWith("/hash/"));}catch(Exception ignored){return false;}}
    private static String trim(String value){return value==null?"":value.trim();}

    static final class Validation {
        final PreparationState state;final String error;
        private Validation(PreparationState state,String error){this.state=state;this.error=error;}
        static Validation valid(PreparationState state){return new Validation(state,null);}
        static Validation invalid(String error){return new Validation(null,error);}
        boolean isValid(){return state!=null;}
    }
}
