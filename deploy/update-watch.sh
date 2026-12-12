#!/bin/sh
# Botón «Actualizar la app» (Ajustes). Lo ejecuta cron cada minuto en la VPS.
# Solo actúa si la app ha dejado el aviso data/update-request; entonces lanza /opt/plan-sg/update.sh
# y deja el resultado en data/update-status.json para que la app lo muestre. No toca nada fuera de /opt/plan-sg.
D=/opt/plan-sg/data
touch "$D/update-watch.alive"
[ -f "$D/update-request" ] || exit 0
exec 9>/tmp/plan-sg-update.lock
flock -n 9 || exit 0
rm -f "$D/update-request"
echo "{\"state\":\"running\",\"at\":$(date +%s)000}" > "$D/update-status.json"
/opt/plan-sg/update.sh > /tmp/plan-sg-update.log 2>&1
RC=$?
C=$(git -C /opt/plan-sg log -1 --format='%H|%cI|%s' 2>/dev/null)
python3 - "$RC" "$C" > "$D/update-status.json.tmp" <<'PY'
import json, sys, time
rc, c = int(sys.argv[1]), sys.argv[2].split('|', 2)
log = open('/tmp/plan-sg-update.log', errors='replace').read()[-1500:]
print(json.dumps({"state": "ok" if rc == 0 else "error", "at": int(time.time() * 1000), "rc": rc,
  "commit": c[0] if c else "", "date": c[1] if len(c) > 1 else "", "msg": c[2] if len(c) > 2 else "", "log": log}))
PY
mv "$D/update-status.json.tmp" "$D/update-status.json"
