package com.beanhouse.sender;

/** User-facing durability rules for Storage Access Framework and share-sheet URIs. */
final class UriAccessPolicy {
    enum Durability { RESTORE_SAFE, SESSION_ONLY }

    private UriAccessPolicy(){}

    static Durability durability(boolean persisted){
        return persisted?Durability.RESTORE_SAFE:Durability.SESSION_ONLY;
    }

    static String queueSummary(int items,int waiting,boolean restoreSafe){
        String count=items+" film"+(items==1?"":"s")+" • "+waiting+" waiting • ";
        return count+(restoreSafe?"order is saved automatically":"session only • shared access cannot survive a House Courier restart");
    }

    static String selectionNotice(int items,boolean restoreSafe){
        if(restoreSafe)return items+" film"+(items==1?"":"s")+" added in order and saved for restart";
        return items+" shared film"+(items==1?"":"s")+" added for this session only";
    }

    static String sourceNotice(boolean restoreSafe){
        return restoreSafe?"This folder is open on BeanHouse TV and saved for restart":"This folder is open for this House Courier session only";
    }
}
