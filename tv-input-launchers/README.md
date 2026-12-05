# TV input helpers

2018+ Samsung TVs ignore `KEY_HDMI1`–`KEY_HDMI4` sent over the network, and silently drop
`ed.apps.launch` deep links for developer-installed apps. A plain REST launch
(`POST :8001/api/v2/applications/<id>`) does work, so each input gets a tiny app that switches to it
when opened (Tizen TVWindow `setSource`, then Samsung's TV viewer for the full-screen picture),
and closes itself.

Verified on the QN65Q7FDAFXZA (2026-12-04) with the first version of the template: opening
`bhInput001.HDMI1` switched the TV to HDMI 1 without the Gaming Hub (PS5 was off at the time).
The template has changed since (see below); the packages under `build/` are still that first
version until they are regenerated, signed and installed again.

## What the helper does

The sequence is the one that was verified and has not changed:

1. `tizen.systeminfo.getPropertyValue('VIDEOSOURCE')`, pick the HDMI `<n>` entry (connected or not).
2. `tizen.tvwindow.setSource(source, …, 'MAIN')`.
3. `tizen.application.launch('org.tizen.tv-viewer')`, then `exit()`.
4. If the viewer cannot be launched: `tizen.tvwindow.show(…)` and stay open, so the page itself
   carries the picture.

Around that sequence:

- **Nothing is drawn on success.** The page is plain black and the script runs from `<head>`, so the
  switch is requested before the page is laid out. A status pill appears only when something fails.
- **One switch per activation.** Every callback belongs to a numbered run and is ignored once a
  newer run exists, so a late callback from an earlier launch cannot `exit()` in the middle of a new
  switch. A "became visible" event within 1.5 s of a run starting is treated as the same activation
  (no double switch on a cold start). If the TV resumes the helper instead of starting it fresh, it
  switches again.
- **Callbacks held back while hidden.** The TV pauses JavaScript while the helper is hidden. A
  viewer-launch callback or a timer that arrives more than 4 s late is taken as "the helper was
  opened again": it restarts the switch once instead of exiting or reporting a failure.
- **Watchdog.** If the TV does not answer a step within 8 s (source list, `setSource`, viewer
  launch), the helper shows a message and exits.
- **Failures always end.** Every failure shows its message for 4 s and then exits, including
  "Show failed" and "Viewer error", which used to leave the helper on screen for good.
- **Back exits.** The remote's Back key (keyCode 10009) exits the helper at any time, including
  from the fallback window.

Failure messages: `HDMI <n> not found`, `Inputs unavailable: <error>`, `Switch failed: <error>`,
`Viewer error: <message>`, `Show failed: <error>`, `HDMI <n>: the TV did not answer`,
`HDMI <n>: the TV viewer did not open`.

### Timing marks

Each run records the elapsed milliseconds of its stages (`performance.now()` deltas) in memory and
writes one line to the console when the run ends, for example:

```
[bhInput] HDMI 1 [["run:start",0],["sources",140],["switched",1900],["viewer",2300],["exit",2300]]
```

The same array is available as `window.bhInputTimings`. Nothing is stored or sent anywhere. Read it
with the web inspector (`sdb` debug session) to see which stage dominates before changing the
sequence. Other marks: `run:visible` / `run:stale` (why the run started), `viewer-failed:<error>`,
`window` (fallback window shown), `fail`, `stale:viewer` / `stale:timer`.

### Not changed on purpose (each needs a test on the real TV first)

- Passing a hand-built `{type:'HDMI', number:n}` to `setSource` instead of looking the source up.
- Staying resident with `hide()` instead of `exit()`.
- Dropping the `org.tizen.tv-viewer` launch.
- The fallback window rectangle (`['0px','0px','1920px','1080px']`).

## Build

```sh
./make-launcher.sh 1        # -> build/hdmi1/ ; then sign with the BeanHouse profile:
(cd build/hdmi1 && ~/tizen-studio/tools/ide/bin/tizen package -t wgt -s BeanHouse -- .)
```

`make-launcher.sh` takes exactly one argument, the HDMI number `1`–`4`; anything else prints the
usage and exits with status 2 without touching `build/`. It recreates `build/hdmi<n>/` from scratch,
which **deletes a previously signed `.wgt` and its signature files in that folder** — copy them
elsewhere first if they are the only copy. It stops with an error if the generated `index.html` is
empty or still contains the `__HDMI_NUMBER__` placeholder. The widget version stays `1.0.0`.

All four:

```sh
for n in 1 2 3 4; do ./make-launcher.sh "$n"; done
```

Install with `sdb push` + `sdb shell 0 vd_appinstall bhInput00N.HDMIN <path>`.
Remove with `sdb shell 0 vd_appuninstall bhInput00N.HDMIN`.

## Tests

`tv/webUnitTest/hdmi-launcher.test.js` runs the template's script against a fake `tizen` object and
clock (part of `tv/tools/run-tests.sh`, no device contact). It covers the sequence, the run counter,
the Back key, the watchdog, the failure exits and the timing marks. The real ordering of callbacks
and visibility events on the TV can only be checked on the TV.
