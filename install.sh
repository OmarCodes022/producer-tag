#!/usr/bin/env bash
# One-shot installer: checks deps, drops `producer-tag` into your PATH, wires
# up the global git pre-push hook, and seeds a default tag.

set -euo pipefail

self_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bin_src="$self_dir/bin/producer-tag"
chmod +x "$bin_src" "$self_dir/hooks/pre-push"

platform="$(uname -s)"

missing=()
command -v sox >/dev/null 2>&1 || missing+=("sox")
case "$platform" in
  Darwin)
    command -v say >/dev/null 2>&1 || missing+=("say (macOS built-in)")
    ;;
  Linux)
    command -v espeak-ng >/dev/null 2>&1 || command -v espeak >/dev/null 2>&1 \
      || missing+=("espeak-ng")
    ;;
  MINGW*|CYGWIN*|MSYS*)
    command -v powershell.exe >/dev/null 2>&1 || missing+=("powershell.exe")
    ;;
  *)
    echo "unsupported platform: $platform" >&2
    exit 1
    ;;
esac

if [ ${#missing[@]} -gt 0 ]; then
  echo "missing dependencies: ${missing[*]}"
  case "$platform" in
    Darwin)  echo "install with: brew install sox" ;;
    Linux)   echo "install with: sudo apt install sox espeak-ng  (or dnf/pacman/zypper equivalents)" ;;
    MINGW*|CYGWIN*|MSYS*) echo "install with: scoop install sox  (or choco install sox)" ;;
  esac
  exit 1
fi

target_dir=""
for candidate in /usr/local/bin "$HOME/.local/bin" "$HOME/bin"; do
  if [ -d "$candidate" ] && [ -w "$candidate" ]; then
    target_dir="$candidate"; break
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
echo "change:  producer-tag set \"if young ${USER:-coder} don't trust you\""
