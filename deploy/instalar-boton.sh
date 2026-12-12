#!/bin/sh
# Instala (una sola vez) el vigilante del botón «Actualizar la app». Solo afecta a Plan SG.
set -e
install -m 755 /opt/plan-sg/deploy/update-watch.sh /usr/local/bin/plan-sg-update-watch
echo '* * * * * root /usr/local/bin/plan-sg-update-watch >/dev/null 2>&1' > /etc/cron.d/plan-sg-update
chmod 644 /etc/cron.d/plan-sg-update
C=$(git -C /opt/plan-sg log -1 --format='%H|%cI|%s')
python3 -c 'import json,sys,time;c=sys.argv[1].split("|",2);print(json.dumps({"state":"ok","at":int(time.time()*1000),"commit":c[0],"date":c[1],"msg":c[2]}))' "$C" > /opt/plan-sg/data/update-status.json
touch /opt/plan-sg/data/update-watch.alive
echo "BOTON-OK"
