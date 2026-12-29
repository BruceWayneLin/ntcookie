#!/bin/sh
# The gate: run it before every push. One line at the end says PASS or FAIL (exit code 0 or 1).
#
#   tools/gate.sh                           everything, about four minutes
#   tools/gate.sh --expect=shop-phone,…     these screens are meant to look different (they must, or it fails)
#   tools/gate.sh --base=<commit>           compare the screens with another version than the release (origin/main)
#   tools/gate.sh --only=tests,smoke        part of it while working (tests, smoke, screens); not enough for a push
#   tools/gate.sh --selftest                the gate's own checks: a screen waits until its page is ready, however busy the Mac (slow data after a click,
#                                           lazy pictures, the loading cover), and the logo is drawn the same however full the page; stopped by Ctrl-C,
#                                           kill or a closed terminal, it leaves nothing running (about 2½ minutes)
#
# What it does, all on this Mac, without the QA stage, AWS or the live site:
#   tests    every server/qa/*.test.mjs, against server/index.mjs on a local database
#   smoke    server/qa/*.browser.mjs, then the core loop in Chrome: shop, basket, order, transfer, lookup, owner ships it, price change
#   screens  every page on a phone and a desktop, pixel by pixel against the release
#   console  any page error, console error, failed request or crashed server call along the way fails the gate
# Pictures and logs of the last run: server/.gate/ (ignored by git).
set -eu
cd "$(dirname "$0")/../server"
major() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
node=$(command -v node || true)
if [ -z "$node" ] || [ "$(major "$node")" -lt 22 ]; then # the Lambda runs on Node 22
  node=
  for n in "${NVM_DIR:-$HOME/.nvm}"/versions/node/v22.*/bin/node; do [ -x "$n" ] && node=$n; done
  [ -n "$node" ] || { echo "FAIL: the gate needs Node 22 or newer (nvm install 22)"; exit 1; }
fi
PATH="$(dirname "$node"):$PATH"; export PATH
if [ ! -d node_modules/dynalite ] || [ ! -d node_modules/playwright-core ] || [ ! -d node_modules/pixelmatch ]; then
  echo "▸ packages (first time)"; npm ci --ignore-scripts --no-audit --no-fund --loglevel=error || { echo "FAIL: npm ci"; exit 1; }
fi
if [ "${1:-}" = --selftest ]; then
  settle=0; node qa/gate/selftest-settle.mjs || settle=$?
  [ "$settle" -le 128 ] || exit "$settle" # stopped by Ctrl-C or kill: stop here
  node qa/gate/selftest-signals.mjs && exit "$settle"; exit 1
fi
exec node --import ./qa/gate/offline.mjs qa/gate/run.mjs "$@"
