#!/usr/bin/env bash
# One-shot installer: drops `producer-tag` into your PATH, wires up the global
# git pre-push hook, and seeds a default tag so your next push plays something.

set -euo pipefail

self_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bin_src="$self_dir/bin/producer-tag"
chmod +x "$bin_src" "$self_dir/hooks/pre-push"

target_dir=""
for candidate in /usr/local/bin "$HOME/.local/bin" "$HOME/bin"; do
  if [ -d "$candidate" ] && [ -w "$candidate" ]; then
    target_dir="$candidate"
    break
  fi
done

if [ -z "$target_dir" ]; then
  target_dir="$HOME/.local/bin"
  mkdir -p "$target_dir"
  echo "created $target_dir — make sure it's on your PATH"
fi

ln -sf "$bin_src" "$target_dir/producer-tag"
echo "linked: $target_dir/producer-tag → $bin_src"

"$bin_src" install
echo
echo "try it:  producer-tag play"
echo "change:  producer-tag set \"if young $USER don't trust you\""
