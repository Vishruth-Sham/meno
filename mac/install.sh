#!/bin/zsh
# Puts this Meno, and the Mac app if it changed, on this Mac: whole backups first, a comparison of every row after, and a way back.
#   mac/install.sh <name>          the backups are app.before-<name> and notebook.before-<name>
#   mac/install.sh <name> check    only says whether it could
#   mac/install.sh first           the first time, when there is no Meno to replace
# Run it from the main checkout, committed and built (npx vite build; cd mac && npm install). It leaves Meno open or closed, as it found it.
N=$1; W=${0:A:h:h}; PORT=${MENO_PORT:-5180}; D="${MENO_HOME_DIR:-$HOME/Library/Application Support/Meno}"; APPS="${MENO_APPS:-/Applications}"
O="$D/notebook"; B="$O.before-$N"; A="$D/app.before-$N"; UP="$D/updating"
[[ "$N" =~ '^[a-z0-9-]+$' ]] || { echo "give it a name, such as mac-app"; exit 1 }
for x in "$B" "$A"; do [[ -e "$x" ]] && { echo "exists already: ${x:t}"; exit 1 }; done
[[ -z "$(git -C $W status --porcelain)" && -d $W/dist ]] || { echo "the new version is not committed or built"; exit 1 }
# Meno Highlights stands by itself, because it goes by the exact Meno.app it was built with. So the two are only ever put in together.
H="$D/highlights.noindex"
sum=$(cd $W/mac && cat main.mjs server.mjs highlights.mjs place.mjs preload.cjs beside.cjs dot.cjs dot.html highlights/main.swift highlights/build.mjs highlights/meno.icns float.mm find.cjs find.html wait.html package.json build.mjs app.entitlements meno.icns | shasum | cut -d' ' -f1)
build() { new=$(cd $W/mac && node build.mjs | tail -1); [[ -d "$new" && -d "${new:h}/Meno Highlights.app" ]] || { echo "the Mac app was not built"; exit 1 } }
over() { rsync -a --delete --exclude .git --exclude 'meno.log*' --exclude meno.pid --exclude paper-tests --exclude test-results --exclude docs --exclude mac/node_modules --exclude mac/out.noindex --exclude mac/try.noindex --exclude 'onnxruntime-node/bin/*/linux' --exclude 'onnxruntime-node/bin/*/win32' "$W/" "$D/app/" }
if [[ "$N" == first ]]; then
  for x in "$D/app" "$H/Meno Highlights.app" "$APPS/Meno.app"; do [[ -e "$x" ]] && { echo "$x is there already. Give this update a name instead, such as: mac/install.sh update-1"; exit 1 }; done
  build; mkdir -p "$D/app" "$H" && over && ditto "${new:h}/Meno Highlights.app" "$H/Meno Highlights.app" && ditto "$new" "$APPS/Meno.app" && codesign --verify --deep --strict "$APPS/Meno.app" && codesign --verify --strict "$H/Meno Highlights.app" && echo "$sum" > "$D/mac-app.sum" || { rm -rf "$D/app" "$H/Meno Highlights.app" "$APPS/Meno.app"; echo "Meno could not be put on this Mac. Nothing of it was left behind"; exit 1 }
  echo "Meno is in $APPS"; exit 0
fi
q() { node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});'"$1" "$O/meno.db" }
idle() { q 'const n=(s)=>Object.values(d.prepare(s).get())[0];
  const last=Math.max(...["select max(changed) from page","select max(at) from entry","select max(at) from action"].map(n).filter(Boolean).map((x)=>+new Date(x)));
  const jobs=n("select count(*) from job where state not in (\x27done\x27,\x27failed\x27,\x27stopped\x27,\x27cancelled\x27,\x27canceled\x27,\x27parked\x27)"),ops=n("select count(*) from pending_op");
  console.log(`last written ${Math.round((Date.now()-last)/60000)} min ago, lessons being made ${jobs}, waiting changes ${ops}`);
  process.exit(Date.now()-last<(+(process.env.QUIET??15))*60000||jobs||ops?1:0)' }
pid() { lsof -tnP -iTCP:${PORT} -sTCP:LISTEN }
answers() { [[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${PORT}/)" == 200 ]] }
start() { (cd "$D/app" || exit 1; nohup node --import tsx server/main.ts >> meno.log 2>&1 < /dev/null & echo $! > "$D/app/meno.pid"); for i in {1..240}; do answers && return 0; sleep .25; done; return 1 }
gone() { for i in {1..120}; do kill -0 $1 2>/dev/null || return 0; sleep .25; done; return 1 }
halt() { local p=$(pid); [[ -z "$p" ]] && return 0; kill $p; gone $p }
MAC=$(pgrep -f "^$APPS/Meno.app/Contents/MacOS/Meno" | head -1); RAN=$(pid)
[[ -z "$RAN" || "$(ps -o command= -p $RAN)" == *server/main.ts* ]] || { echo "something else is at port $PORT"; exit 1 }
idle || { echo "not now: something was written in the last ${QUIET:-15} minutes, or is being made. Wait, or set QUIET=0"; exit 1 }
[[ "$2" == check ]] && { echo "ready"; exit 0 }
if [[ "$(cat "$D/mac-app.sum" 2>/dev/null)" != "$sum" || ! -d "$APPS/Meno.app" || ! -d "$H/Meno Highlights.app" ]]; then build; fi
echo $$ > "$UP"
# As it was before: the app open, a Meno without the app, or neither.
finish() { halt; rm -f "$UP"; if [[ -n "$MAC" ]]; then open -g "$APPS/Meno.app"; elif [[ -n "$RAN" ]]; then start; fi }
trap 'rm -f "$UP"' EXIT
[[ -n "$MAC" ]] && { kill $MAC; gone $MAC || { echo "the app did not close"; exit 1 } }
[[ -n "$RAN" && -n "$MAC" ]] && gone $RAN
halt || { echo "did not stop"; exit 1 }
cp -Rp "$O" "$B" && cp -Rp "$D/app" "$A" && diff -r "$O" "$B" >/dev/null && diff -r "$D/app" "$A" >/dev/null || { echo "backup failed or differs; look at ${B:t} and ${A:t} before trying again"; finish; exit 1 }
echo "backups made"
back() { echo "going back: $1"; halt; mv "$D/app" "$D/app.failed-$N"; mv "$O" "$O.failed-$N"; cp -Rp "$A" "$D/app" && cp -Rp "$B" "$O" && finish && echo "the old version is back"; exit 1 }
over || back "copying"
start || back "starting"
sleep 4
S=$(mktemp -d); cp "$O/meno.db"* "$S/"; mkdir "$S/was"; cp "$B/meno.db"* "$S/was/"
node $W/mac/compare.mjs "$S/was/meno.db" "$S/meno.db" || { rm -rf "$S"; back "the comparison" }
rm -rf "$S"
if [[ -n "$new" ]]; then
  # The old one is only taken away once the new one is there. It waits where Spotlight does not look, or that would keep its passing name.
  Q="$D/new.noindex"; rm -rf "$Q"; mkdir "$Q"
  ditto "$new" "$Q/Meno.app" && ditto "${new:h}/Meno Highlights.app" "$Q/Meno Highlights.app" && codesign --verify --deep --strict "$Q/Meno.app" && codesign --verify --strict "$Q/Meno Highlights.app" || { rm -rf "$Q"; back "the Mac app" }
  mkdir -p "$H" && rm -rf "$APPS/Meno.app" "$H/Meno Highlights.app" && mv "$Q/Meno.app" "$APPS/Meno.app" && mv "$Q/Meno Highlights.app" "$H/Meno Highlights.app" && echo "$sum" > "$D/mac-app.sum" && echo "the Mac app is in $APPS" || { echo "Meno is new, but the Mac app could not be put in $APPS"; BAD=1 }
  rmdir "$Q" 2>/dev/null; mdimport "$APPS/Meno.app"
fi
finish
echo "switched, and every word is there"
exit ${BAD:-0}
