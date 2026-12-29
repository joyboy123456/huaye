#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
 echo "需要 Node.js 22.14+。推荐使用 Node.js 24 LTS。"
 read -r answer
 exit 1
fi
node "start.mjs" --open
