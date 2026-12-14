# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-12-14

### Added
- Extension icon.
- Automatic publishing to Open VSX on each GitHub release.

## [1.0.0] - 2026-12-14

Complete rewrite as a self-contained, cross-platform VS Code extension.

### Added

- Push detection through VS Code's built-in Git extension: works for pushes
  from the Source Control panel, sync button, command palette and the
  integrated terminal, with no global git hooks.
- Built-in TypeScript audio engine (WAV codec, varispeed pitch, bass boost,
  reverb, echo, compression, synthesized 808), replacing `sox`.
- OS-native text-to-speech: `say` on macOS, System.Speech on Windows,
  `espeak-ng` / `espeak` / `pico2wave` on Linux, with automatic fallback to a
  bundled sound.
- Three bundled tags (`808`, `hats`, `riser`) that play with zero setup.
- Native playback with no dependencies on macOS and Windows, and
  `pw-play` / `paplay` / `aplay` on Linux.
- Settings: enable, source, tag text with `${user}`, style, voice, 808 level,
  bundled tag, custom file, volume, trigger (success or attempt), cooldown,
  status bar.
- Commands: Play Tag, Set Custom Tag, Toggle, Choose Effect Style, install or
  remove an optional repo-local pre-push hook, Show Log.
- Unit tests for the configuration, platform selection, push detection,
  hook management and DSP code.

### Removed

- The `producer-tag` shell CLI, `install.sh` and the global
  `core.hooksPath` pre-push hook.
- The old `vscode-extension/` wrapper that required the CLI.

## [0.2.0]

- VS Code wrapper around the shell CLI (macOS focused, required `sox`).

## [0.1.0]

- Shell CLI with a global pre-push hook.
