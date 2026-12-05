# TV input helpers

2018+ Samsung TVs ignore `KEY_HDMI1`–`KEY_HDMI4` sent over the network, and silently drop
`ed.apps.launch` deep links for developer-installed apps. A plain REST launch
(`POST :8001/api/v2/applications/<id>`) does work, so each input gets a tiny app that switches to it
when opened (Tizen TVWindow `setSource`, then Samsung's TV viewer for the full-screen picture),
and closes itself.

Verified on the QN65Q7FDAFXZA (2026-12-04): opening `bhInput001.HDMI1` switched the TV to HDMI 1
without the Gaming Hub (PS5 was off at the time).

```sh
./make-launcher.sh 1        # -> build/hdmi1/ ; then sign with the BeanHouse profile:
(cd build/hdmi1 && ~/tizen-studio/tools/ide/bin/tizen package -t wgt -s BeanHouse -- .)
```

Install with `sdb push` + `sdb shell 0 vd_appinstall bhInput00N.HDMIN <path>`.
Remove with `sdb shell 0 vd_appuninstall bhInput00N.HDMIN`.
