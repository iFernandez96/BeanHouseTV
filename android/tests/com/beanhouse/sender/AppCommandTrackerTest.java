package com.beanhouse.sender;

import java.util.List;

public final class AppCommandTrackerTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        AppCommandTracker t=new AppCommandTracker("phone-abc");
        // cid format: installId + "-" + monotonic counter.
        check(t.nextCid().equals("phone-abc-1"),"first cid is installId-1");
        check(t.nextCid().equals("phone-abc-2"),"cid counter increments");

        // Track + received stops the retransmit deadline.
        t.track("c1","dpad",0);
        check(t.pendingCount()==1,"tracked command is pending");
        check(t.retransmitDue(300).isEmpty(),"no retransmit before 600ms");
        check(t.markReceived("c1"),"received marks the pending command");
        check(t.retransmitDue(1000).isEmpty(),"a received command never retransmits");

        // Missing received past 600ms triggers exactly one retransmit.
        AppCommandTracker r=new AppCommandTracker("p");
        r.track("c2","transport",0);
        List<AppCommandTracker.Pending> due=r.retransmitDue(600);
        check(due.size()==1&&due.get(0).cid.equals("c2"),"retransmit fires once at the 600ms deadline");
        check(r.retransmitDue(2000).isEmpty(),"the same cid does not retransmit twice");

        // Terminal resolve removes; duplicate/stale ack for the same cid is a no-op.
        check(r.resolve("c2")!=null,"terminal ack resolves the pending command");
        check(r.resolve("c2")==null,"a duplicate terminal ack for a resolved cid is ignored");
        check(r.pendingCount()==0,"resolved command is no longer pending");

        // Retransmit reuses the same cid (idempotency): re-tracking is a no-op.
        AppCommandTracker d=new AppCommandTracker("p");
        AppCommandTracker.Pending first=d.track("c3","open",0);
        AppCommandTracker.Pending again=d.track("c3","open",50);
        check(first==again&&d.pendingCount()==1,"re-tracking an existing cid is idempotent");

        // No terminal ack within the ttl expires the command (UI reverts the optimistic control).
        AppCommandTracker e=new AppCommandTracker("p");
        e.track("c4","open",0);
        check(e.expire(2999,3000).isEmpty(),"a command is not expired before its ttl");
        List<AppCommandTracker.Pending> exp=e.expire(3000,3000);
        check(exp.size()==1&&exp.get(0).cid.equals("c4")&&e.pendingCount()==0,"a command with no terminal ack expires at the ttl");

        // Peer-left fails all outstanding commands and clears the map.
        AppCommandTracker f=new AppCommandTracker("p");
        f.track("a","dpad",0);f.track("b","transport",0);
        List<AppCommandTracker.Pending> failed=f.failAll();
        check(failed.size()==2,"failAll returns every outstanding command");
        check(f.pendingCount()==0,"failAll clears the pending map");

        System.out.println("AppCommandTrackerTest passed: "+assertions+" assertions");
    }
}
