# Release R8 rules.
# The app still calls a handful of framework APIs reflectively so one source
# tree can compile against both the legacy android-23 platform and SDK 36
# (typed startForeground, notification channels, getScaledFrameAtTime).
# Those are framework classes, untouched by R8. Keep our service and activity
# entry points plus their reflectively resolved names intact.
-keep class com.beanhouse.sender.MainActivity { *; }
-keep class com.beanhouse.sender.TransferService { *; }
-keep class com.beanhouse.sender.TransferService$LocalBinder { *; }
