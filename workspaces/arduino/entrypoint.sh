#!/bin/bash
set -euo pipefail

# Retain the official two-process design. Package installation belongs to
# the Docker build; this entrypoint performs no network setup or downloads.
python3 - <<'PY'
import json
import os
import re
from pathlib import Path

base = os.environ.get('WORKSPACE_BASE_URL', '/')
if not re.fullmatch(r'/[A-Za-z0-9/_-]*', base) or base.startswith('//'):
    raise SystemExit('WORKSPACE_BASE_URL must be an absolute URL path.')
base = base.rstrip('/') + '/'
Path('/tmp/velxio-workspace-config.js').write_text(
    'window.__VELXIO_WORKSPACE_BASE__ = ' + json.dumps(base) + ';\n'
    'window.__VELXIO_API_BASE__ = ' + json.dumps(base + 'api') + ';\n',
    encoding='utf-8',
)
PY

uvicorn app.main:app --host 127.0.0.1 --port 8001 &
backend_pid=$!
children=("$backend_pid")
stop_children() {
    kill "${children[@]}" 2>/dev/null || true
    wait "${children[@]}" 2>/dev/null || true
}
trap stop_children EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
# PrairieLearn opens the page once port 8080 answers, so nginx listens only
# after the backend does; otherwise the first project load can get a 502.
for _ in $(seq 600); do
    curl -fsS -o /dev/null http://127.0.0.1:8001/health 2>/dev/null && break
    if ! kill -0 "$backend_pid" 2>/dev/null; then
        set +e
        wait "$backend_pid"
        exit $?
    fi
    sleep 0.1
done
nginx -c /app/pl-nginx.conf -g 'daemon off;' &
nginx_pid=$!
children+=("$nginx_pid")
set +e
wait -n "$backend_pid" "$nginx_pid"
status=$?
exit "$status"
