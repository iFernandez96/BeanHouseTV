package com.beanhouse.sender;

import android.os.Handler;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * One observable state holder for the whole panel (android-architecture.md §3). Deliberately
 * hand-rolled rather than AndroidX LiveData/ViewModel (both are off the table under the legacy
 * dual build). Follows the existing house pattern: an immutable snapshot swapped atomically, and
 * observers always notified on the main {@link Handler} — the same main-thread discipline as the
 * existing {@code TransferService.Listener}. Sections attach on show, detach on hide.
 */
final class ControlStore {
    interface Observer { void onState(AppState state); }
    private final Handler handler;
    private final CopyOnWriteArrayList<Observer> observers=new CopyOnWriteArrayList<Observer>();
    private volatile AppState state=AppState.INITIAL;

    ControlStore(Handler mainHandler){this.handler=mainHandler;}

    AppState state(){return state;}

    void observe(final Observer observer){
        if(observer==null||observers.contains(observer))return;
        observers.add(observer);
        final AppState current=state;
        handler.post(new Runnable(){public void run(){observer.onState(current);}});
    }
    void removeObserver(Observer observer){observers.remove(observer);}

    /** Swap in the next snapshot and fan it out on the main handler. Safe to call from any thread. */
    void set(final AppState next){
        if(next==null||next==state)return;
        state=next;
        for(final Observer observer:observers)handler.post(new Runnable(){public void run(){observer.onState(next);}});
    }
}
