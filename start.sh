#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "需要 Node.js 18+"; exit 1; }
( sleep 1; (open http://localhost:5173 2>/dev/null || xdg-open http://localhost:5173 2>/dev/null) ) &
node serve.mjs
