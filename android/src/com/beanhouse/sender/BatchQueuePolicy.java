package com.beanhouse.sender;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Pure ordering and terminal-transition rules for the delivery queue. */
final class BatchQueuePolicy {
    enum TerminalAction { RETAIN_CURRENT, ADVANCE_TO_NEXT }
    enum Outcome { SUCCESS, ERROR, USER_CANCEL }

    private BatchQueuePolicy(){}

    static <T> List<T> move(List<T> source,int index,int delta,int lockedPrefix){
        ArrayList<T> result=new ArrayList<T>(source);
        int target=index+delta;
        if(index<lockedPrefix||index<0||index>=result.size()||target<lockedPrefix||target>=result.size())return result;
        Collections.swap(result,index,target);
        return result;
    }

    static <T> List<T> remove(List<T> source,int index,int lockedPrefix){
        ArrayList<T> result=new ArrayList<T>(source);
        if(index>=lockedPrefix&&index>=0&&index<result.size())result.remove(index);
        return result;
    }

    static TerminalAction afterTerminal(boolean batchMode,int waitingCount){
        return afterTerminal(batchMode,waitingCount,Outcome.SUCCESS,true,true);
    }

    static TerminalAction afterTerminal(boolean batchMode,int waitingCount,Outcome outcome,boolean continueOnSuccess,boolean stopOnError){
        if(!batchMode||waitingCount<=0||outcome==Outcome.USER_CANCEL)return TerminalAction.RETAIN_CURRENT;
        if(outcome==Outcome.SUCCESS)return continueOnSuccess?TerminalAction.ADVANCE_TO_NEXT:TerminalAction.RETAIN_CURRENT;
        return stopOnError?TerminalAction.RETAIN_CURRENT:TerminalAction.ADVANCE_TO_NEXT;
    }

    static boolean canClearCurrent(boolean active){return !active;}
}
