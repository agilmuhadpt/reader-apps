#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(dirname "$SCRIPT_DIR")"

rm -rf "$SCRIPT_DIR/markread" "$SCRIPT_DIR/htmlview"
mkdir -p "$SCRIPT_DIR/markread" "$SCRIPT_DIR/htmlview"

cp -R "$APP_ROOT/markdown-reader/pwa/." "$SCRIPT_DIR/markread/"
cp -R "$APP_ROOT/html-reader/pwa/." "$SCRIPT_DIR/htmlview/"

echo "Synced markread/ and htmlview/ into $SCRIPT_DIR"
