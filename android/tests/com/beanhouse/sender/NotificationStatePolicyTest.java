package com.beanhouse.sender;

public final class NotificationStatePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(NotificationStatePolicy.classify(false,false,"Ready")==NotificationStatePolicy.Kind.IDLE,"idle state");
        check(NotificationStatePolicy.classify(true,false,"Sending")==NotificationStatePolicy.Kind.ACTIVE,"active state");
        check(NotificationStatePolicy.classify(true,true,"Paused")==NotificationStatePolicy.Kind.PAUSED,"pause wins over active");
        check(NotificationStatePolicy.classify(false,false,"Complete")==NotificationStatePolicy.Kind.COMPLETE,"complete state");
        check(NotificationStatePolicy.classify(false,false,"Canceled")==NotificationStatePolicy.Kind.CANCELED,"canceled state");
        check(NotificationStatePolicy.classify(false,false,"Failed")==NotificationStatePolicy.Kind.FAILURE,"failure state");
        check(NotificationStatePolicy.primaryAction(true,false,true,false)==NotificationStatePolicy.PrimaryAction.PAUSE,"eligible active delivery pauses");
        check(NotificationStatePolicy.primaryAction(true,false,false,false)==NotificationStatePolicy.PrimaryAction.NONE,"unsafe phase has no pause action");
        check(NotificationStatePolicy.primaryAction(true,true,false,true)==NotificationStatePolicy.PrimaryAction.RESUME,"ready paused delivery resumes");
        check(NotificationStatePolicy.primaryAction(true,true,false,false)==NotificationStatePolicy.PrimaryAction.NONE,"blocked paused delivery hides futile resume");
        check(NotificationStatePolicy.primaryAction(false,false,true,true)==NotificationStatePolicy.PrimaryAction.NONE,"idle delivery has no control action");
        check(NotificationStatePolicy.terminalTitle(NotificationStatePolicy.Kind.COMPLETE,"Film.mkv").startsWith("Delivery complete"),"completion title is distinct");
        check(NotificationStatePolicy.terminalTitle(NotificationStatePolicy.Kind.CANCELED,"Film.mkv").startsWith("Delivery canceled"),"cancellation title is distinct");
        check(NotificationStatePolicy.terminalTitle(NotificationStatePolicy.Kind.FAILURE,"Film.mkv").startsWith("Delivery needs attention"),"failure title is distinct");
        check(NotificationStatePolicy.terminal(NotificationStatePolicy.Kind.CANCELED),"cancellation receives terminal notification behavior");
        check(NotificationStatePolicy.ongoing(NotificationStatePolicy.Kind.PAUSED),"paused notification remains ongoing");
        check(!NotificationStatePolicy.ongoing(NotificationStatePolicy.Kind.COMPLETE),"completion notification is dismissible");
        check(!NotificationStatePolicy.ongoing(NotificationStatePolicy.Kind.CANCELED),"cancellation notification is dismissible");
        check(NotificationStatePolicy.terminal(NotificationStatePolicy.Kind.FAILURE),"failure receives terminal notification behavior");
        check(!NotificationStatePolicy.terminal(NotificationStatePolicy.Kind.PAUSED),"pause is ongoing rather than terminal");
        check(!NotificationStatePolicy.ongoing(NotificationStatePolicy.Kind.FAILURE),"failure notification is dismissible");
        System.out.println("NotificationStatePolicyTest passed: "+assertions+" assertions");
    }
}
