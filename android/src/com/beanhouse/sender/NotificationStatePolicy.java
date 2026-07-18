package com.beanhouse.sender;

/** Pure notification-state and action rules for transfer controls. */
final class NotificationStatePolicy {
    enum Kind { IDLE, ACTIVE, PAUSED, COMPLETE, CANCELED, FAILURE }
    enum PrimaryAction { NONE, PAUSE, RESUME }

    private NotificationStatePolicy(){}

    static Kind classify(boolean active,boolean paused,String stage){
        if(paused)return Kind.PAUSED;
        if(active)return Kind.ACTIVE;
        String value=stage==null?"":stage.trim();
        if("Complete".equalsIgnoreCase(value))return Kind.COMPLETE;
        if("Canceled".equalsIgnoreCase(value))return Kind.CANCELED;
        if("Failed".equalsIgnoreCase(value))return Kind.FAILURE;
        return Kind.IDLE;
    }

    static PrimaryAction primaryAction(boolean active,boolean paused,boolean canPause,boolean canResume){
        if(!active)return PrimaryAction.NONE;
        if(paused)return canResume?PrimaryAction.RESUME:PrimaryAction.NONE;
        return canPause?PrimaryAction.PAUSE:PrimaryAction.NONE;
    }

    static String terminalTitle(Kind kind,String name){
        String safe=name==null||name.trim().length()==0?"film":name.trim();
        if(kind==Kind.COMPLETE)return "Delivery complete • "+safe;
        if(kind==Kind.CANCELED)return "Delivery canceled • "+safe;
        if(kind==Kind.FAILURE)return "Delivery needs attention • "+safe;
        if(kind==Kind.PAUSED)return "Delivery paused • "+safe;
        return "BeanHouse TV • House Courier";
    }

    static boolean terminal(Kind kind){return kind==Kind.COMPLETE||kind==Kind.CANCELED||kind==Kind.FAILURE;}
    static boolean ongoing(Kind kind){return kind==Kind.ACTIVE||kind==Kind.PAUSED;}
}
