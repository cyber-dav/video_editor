#!/bin/bash
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Instala Node.js desde https://nodejs.org y vuelve a abrir este archivo."; read -r; exit 1; }
[ -f node_modules/.package-lock.json ] || npm ci --omit=dev --no-audit --no-fund || exit 1
node server/prepare.js && node server/index.js --abrir
