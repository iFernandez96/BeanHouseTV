package com.beanhouse.sender;

import android.view.View;

/**
 * In-house navigation unit for the control panel shell (android-architecture.md §1). Deliberately
 * NOT {@code android.app.Fragment} (deprecated, and its implicit lifecycle glue is exactly the kind
 * of hidden state this codebase avoids). {@link MainActivity} attaches exactly one section's view
 * at a time into a FrameLayout and drives these callbacks.
 */
interface Section {
    /** Build (once) and return the section's root view. */
    View onCreateView();
    /** Section became the visible tab: start observing / refresh from the current snapshot. */
    void onShown();
    /** Section left the visible tab: stop observing / release view-scoped resources. */
    void onHidden();
    /** Stable id used by the bottom nav ("remote" | "nowplaying" | "cast" | "settings"). */
    String navId();
    /** The service connected. */
    void onServiceBound(TransferService service);
    /** The service disconnected. */
    void onServiceUnbound();
    /** Activity teardown — release any long-lived resources. */
    void onDestroy();
}
