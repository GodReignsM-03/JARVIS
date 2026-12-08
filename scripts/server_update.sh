#!/usr/bin/env bash
# Runs every minute on the server (systemd timer). Installs new fixes from GitHub, if any, and restarts Jarvis.
cd "$HOME/jarvis" || exit 0
# One-time: servers set up before this check every 10 minutes; switch them to every minute.
T=/etc/systemd/system/jarvis-update.timer
if grep -q "OnUnitActiveSec=10min" "$T" 2>/dev/null; then
  sudo sed -i -e 's/OnUnitActiveSec=10min/OnUnitActiveSec=1min/' -e 's/every 10 minutes/every minute/' "$T" \
    && sudo systemctl daemon-reload && sudo systemctl restart jarvis-update.timer
fi
OLD=$(git rev-parse HEAD)
git pull -q --ff-only || exit 0
NEW=$(git rev-parse HEAD)
[ "$OLD" = "$NEW" ] && exit 0
echo "Updating Jarvis $OLD -> $NEW"
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python scripts/fetch_voice_models.py >/dev/null
sudo systemctl restart jarvis
