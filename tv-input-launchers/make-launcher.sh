#!/bin/sh
# Generate a tiny Tizen web app that switches the TV to HDMI <n> when opened.
# Usage: tv-input-launchers/make-launcher.sh <n>   -> tv-input-launchers/build/hdmi<n>/
set -eu
N="$1"
case "$N" in 1|2|3|4) ;; *) echo "HDMI number must be 1-4" >&2; exit 2 ;; esac
ROOT=$(cd "$(dirname "$0")" && pwd)
OUT="$ROOT/build/hdmi$N"
rm -rf "$OUT"; mkdir -p "$OUT"
cp "$ROOT/../tv/icon.png" "$OUT/icon.png"
cat > "$OUT/config.xml" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="http://local.example/BeanHouseHdmi$N" version="1.0.0" viewmodes="maximized">
	<tizen:application id="bhInput00$N.HDMI$N" package="bhInput00$N" required_version="5.0"/>
	<name>BeanHouse HDMI $N</name>
	<icon src="icon.png"/>
	<tizen:privilege name="http://tizen.org/privilege/tv.window"/>
	<tizen:privilege name="http://tizen.org/privilege/application.launch"/>
	<content src="index.html"/>
	<tizen:profile name="tv"/>
	<tizen:setting background-support="disable" context-menu="disable" encryption="disable" hwkey-event="enable" install-location="auto" screen-orientation="landscape"/>
</widget>
XML
sed "s/__HDMI_NUMBER__/$N/g" "$ROOT/launcher.html" > "$OUT/index.html"
echo "$OUT"
