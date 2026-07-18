package com.beanhouse.sender;

/** Chooses durable commits for identity/output transitions and async writes for progress ticks. */
final class PreparationPersistencePolicy {
    private PreparationPersistencePolicy(){}

    static boolean requiresDurable(PreparationState before,PreparationState after){
        if(after==null)return true;
        if(before==null)return after.id.length()>0||after.isReady()||after.isFailed()||"canceled".equals(after.state);
        if(!before.id.equals(after.id))return true;
        if(!before.state.equals(after.state)&&(after.isReady()||after.isFailed()||"canceled".equals(after.state)))return true;
        if(!before.outputUrl.equals(after.outputUrl)||!before.outputSha256.equals(after.outputSha256)||!before.outputHashUrl.equals(after.outputHashUrl)||before.outputSize!=after.outputSize)return true;
        return false;
    }
}
