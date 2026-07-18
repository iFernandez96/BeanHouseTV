package com.beanhouse.sender;

import java.util.Arrays;
import java.util.List;

public final class BatchQueuePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        List<String> queue=Arrays.asList("current","second","third");
        check(BatchQueuePolicy.move(queue,2,-1,1).equals(Arrays.asList("current","third","second")),"waiting item moves up");
        check(BatchQueuePolicy.move(queue,1,1,1).equals(Arrays.asList("current","third","second")),"waiting item moves down");
        check(BatchQueuePolicy.move(queue,0,1,1).equals(queue),"current is locked");
        check(BatchQueuePolicy.move(queue,1,-1,1).equals(queue),"waiting item cannot cross current");
        check(BatchQueuePolicy.move(queue,2,1,1).equals(queue),"cannot move past end");
        check(BatchQueuePolicy.remove(queue,1,1).equals(Arrays.asList("current","third")),"waiting item removes");
        check(BatchQueuePolicy.remove(queue,0,1).equals(queue),"current remove is locked while active");
        check(BatchQueuePolicy.afterTerminal(true,2)==BatchQueuePolicy.TerminalAction.ADVANCE_TO_NEXT,"batch advances");
        check(BatchQueuePolicy.afterTerminal(true,0)==BatchQueuePolicy.TerminalAction.RETAIN_CURRENT,"last batch item remains");
        check(BatchQueuePolicy.afterTerminal(false,2)==BatchQueuePolicy.TerminalAction.RETAIN_CURRENT,"single workflow remains");
        check(BatchQueuePolicy.afterTerminal(true,2,BatchQueuePolicy.Outcome.SUCCESS,true,true)==BatchQueuePolicy.TerminalAction.ADVANCE_TO_NEXT,"continue-on-success advances");
        check(BatchQueuePolicy.afterTerminal(true,2,BatchQueuePolicy.Outcome.SUCCESS,false,true)==BatchQueuePolicy.TerminalAction.RETAIN_CURRENT,"disabled success continuation stops");
        check(BatchQueuePolicy.afterTerminal(true,2,BatchQueuePolicy.Outcome.ERROR,true,true)==BatchQueuePolicy.TerminalAction.RETAIN_CURRENT,"stop-on-error retains queue");
        check(BatchQueuePolicy.afterTerminal(true,2,BatchQueuePolicy.Outcome.ERROR,true,false)==BatchQueuePolicy.TerminalAction.ADVANCE_TO_NEXT,"continue-on-error advances when selected");
        check(BatchQueuePolicy.afterTerminal(true,2,BatchQueuePolicy.Outcome.USER_CANCEL,true,false)==BatchQueuePolicy.TerminalAction.RETAIN_CURRENT,"explicit cancel never advances");
        check(BatchQueuePolicy.canClearCurrent(false),"idle current can clear");
        check(!BatchQueuePolicy.canClearCurrent(true),"active current cannot clear");
        System.out.println("BatchQueuePolicyTest passed: "+assertions+" assertions");
    }
}
