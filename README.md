<div align="center">

# Producer Tag

### You're the artist. Your code is the beat.

**Every `git push` drops your personal, effects-processed producer tag.**

[![CI](https://github.com/OmarCodes022/producer-tag/actions/workflows/ci.yml/badge.svg)](https://github.com/OmarCodes022/producer-tag/actions/workflows/ci.yml)
![VS Code](https://img.shields.io/badge/VS%20Code-extension-007ACC?logo=visualstudiocode&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-supported-444)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

---

Every hit record opens with a tag: a producer's name, pitched down, drenched in reverb, riding an 808. Producers like Metro Boomin made the tag as iconic as the beat. Producer Tag brings that energy to your workflow: write the code, push it, and your tag announces the drop.

## Install

**VSIX (now):** build it, then install it.

```bash
git clone https://github.com/OmarCodes022/producer-tag.git && cd producer-tag
npm ci && npx vsce package
code --install-extension producer-tag-1.0.0.vsix
```

**Marketplace / Open VSX:** coming later.

## Usage

Open a Git repository and push. Pushes from the Source Control panel, the command palette and the terminal all play your tag (from an external terminal, it plays once VS Code has focus again).

| Command | What it does |
|---|---|
| `Producer Tag: Play Tag` | Preview your tag (also the status bar button) |
| `Producer Tag: Set Custom Tag` | Pick a spoken phrase, your own audio file or a bundled sound |
| `Producer Tag: Choose Effect Style` | `metro`, `chop`, `khaled` or `clean` |
| `Producer Tag: Toggle` | Turn it on or off |
| `Producer Tag: Show Log` | See what was detected and played |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `producerTag.enabled` | `true` | Play on push |
| `producerTag.source` | `tts` | `tts` (speak a phrase), `bundled` or `file` |
| `producerTag.tagText` | `${user} on the beat` | Phrase to speak; `${user}` is your OS user name |
| `producerTag.style` | `metro` | Effect chain for the spoken tag |
| `producerTag.voice` | `""` | TTS voice name (empty for the system default) |
| `producerTag.bundledTag` | `808` | `808`, `hats` or `riser` (also the TTS fallback) |
| `producerTag.customFile` | `""` | Path to your audio file when `source` is `file` |
| `producerTag.volume` | `80` | 0 to 100 |
| `producerTag.cooldownSeconds` | `5` | Minimum gap between two tags |

How it works: push detection uses VS Code's built-in Git extension (no global git hooks), and the effects and 808 are rendered by a small TypeScript audio engine, so there is nothing else to install.

## Platforms

macOS (`say` + `afplay`), Windows (PowerShell speech + player), Linux (`pw-play`, `paplay` or `aplay`; install `espeak-ng` to hear your phrase, otherwise the bundled tag plays).

## History

Producer Tag started as a macOS git hook. That first version is kept as it was in `hooks/`, `bin/` and `install.sh`.

## License

[MIT](LICENSE)
