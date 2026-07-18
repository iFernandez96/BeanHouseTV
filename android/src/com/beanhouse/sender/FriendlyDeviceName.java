package com.beanhouse.sender;

public final class FriendlyDeviceName {
    public static final int MAX_CODE_POINTS=40;
    private FriendlyDeviceName(){}
    public static Result validate(String raw){
        if(raw==null)return new Result(false,"","Enter a name for this phone.");
        StringBuilder cleaned=new StringBuilder();boolean spacing=false;
        for(int offset=0;offset<raw.length();){int point=raw.codePointAt(offset);offset+=Character.charCount(point);if(Character.isISOControl(point)&&!Character.isWhitespace(point))return new Result(false,"","The name cannot contain control characters.");if(Character.isWhitespace(point)){spacing=cleaned.length()>0;}else{if(spacing)cleaned.append(' ');cleaned.appendCodePoint(point);spacing=false;}}
        String value=cleaned.toString();int count=value.codePointCount(0,value.length());
        if(count<2)return new Result(false,value,"Use at least 2 characters.");
        if(count>MAX_CODE_POINTS)return new Result(false,value,"Keep the name to "+MAX_CODE_POINTS+" characters or fewer.");
        return new Result(true,value,null);
    }
    public static String defaultName(String manufacturer,String model){String maker=manufacturer==null?"":manufacturer.trim(),device=model==null?"":model.trim();if(maker.length()==0)maker="Android";maker=maker.substring(0,1).toUpperCase(java.util.Locale.US)+maker.substring(1);String candidate=maker+(device.length()>0?" "+device:" phone");Result result=validate(candidate);return result.valid?result.value:"Android phone";}
    public static Result failure(String error){return new Result(false,"",error);}
    public static final class Result {public final boolean valid;public final String value,error;Result(boolean valid,String value,String error){this.valid=valid;this.value=value;this.error=error;}}
}
