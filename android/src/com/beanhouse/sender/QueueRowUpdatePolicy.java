package com.beanhouse.sender;

/** Identity-preserving queue row update rules. */
final class QueueRowUpdatePolicy {
    private QueueRowUpdatePolicy(){}
    static boolean requiresRecreate(boolean wasCurrent,boolean isCurrent){return wasCurrent!=isCurrent;}
    static boolean textChanged(String before,String after){return before==null?!"".equals(after):!before.equals(after);}
}
