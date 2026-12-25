#!/bin/sh
# Builds docs/images from the captures and captions here: showcase/build.sh [lang]
# Needs Google Chrome (or CHROME=/path/to/chromium) and npx.
set -e
cd "$(dirname "$0")"
lang=${1:-en}
[ "$lang" = en ] && out=../docs/images || out=../docs/images/$lang
chrome=${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}
tmp=$(mktemp -d)
mkdir -p "$out"
for image in hero dashboard sidebar marks triage phone; do
  "$chrome" --headless --user-data-dir="$tmp/profile-$image" --hide-scrollbars --allow-file-access-from-files \
    --window-size=1600,900 --force-device-scale-factor=2 --virtual-time-budget=3000 \
    --screenshot="$tmp/$image.png" "file://$PWD/index.html?image=$image&lang=$lang" 2>/dev/null &
done
wait
npx --yes sharp-cli@5.2.0 -i "$tmp"/*.png -o "$out" -f png --palette --quality 100 --dither 0
rm -rf "$tmp"
