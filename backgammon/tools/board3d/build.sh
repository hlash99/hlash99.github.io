#!/bin/bash
# Rebuild backgammon/board3d.js from this folder. Needs: npm i three@0.187 cannon-es@0.20 esbuild (anywhere; pass that folder as $1)
set -e; here="$(cd "$(dirname "$0")" && pwd)"; mods="${1:?folder with node_modules}"
NODE_PATH="$mods/node_modules" "$mods/node_modules/.bin/esbuild" "$here/main.js" --bundle --minify --format=iife --target=es2020 --legal-comments=inline --outfile="$here/../../board3d.js"
