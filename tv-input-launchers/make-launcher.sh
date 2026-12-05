#!/bin/sh
# Generate a tiny Tizen web app that switches the TV to HDMI <n> when opened.
# Usage: tv-input-launchers/make-launcher.sh <n>   -> tv-input-launchers/build/hdmi<n>/
#
# The output folder is recreated from scratch: a previously signed .wgt and its
# signature files in build/hdmi<n>/ are deleted. Copy them elsewhere first if
# they are the only copy.
set -eu

usage() {
  echo "Usage: $0 <n>" >&2
  echo "  <n>  HDMI input number, 1-4. Writes build/hdmi<n>/ next to this script." >&2
}

if [ "$#" -ne 1 ]; then
  usage
  exit 2
fi
N="$1"
case "$N" in
  1|2|3|4) ;;
  *) echo "HDMI number must be 1-4 (got '$N')" >&2; usage; exit 2 ;;
esac

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
TEMPLATE="$ROOT/launcher.html"
ICON="$ROOT/../tv/icon.png"
OUT="$ROOT/build/hdmi$N"

[ -f "$TEMPLATE" ] || { echo "Missing template: $TEMPLATE" >&2; exit 1; }
[ -f "$ICON" ] || { echo "Missing icon: $ICON" >&2; exit 1; }

rm -rf -- "$OUT"
mkdir -p -- "$OUT"
cp -- "$ICON" "$OUT/icon.png"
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
sed "s/__HDMI_NUMBER__/$N/g" "$TEMPLATE" > "$OUT/index.html"

# The page must be complete and fully substituted before anyone packages it.
[ -s "$OUT/index.html" ] || { echo "Generated index.html is empty" >&2; exit 1; }
if grep -q '__HDMI_NUMBER__' "$OUT/index.html"; then
  echo "Generated index.html still contains the __HDMI_NUMBER__ placeholder" >&2
  exit 1
fi
echo "$OUT"
