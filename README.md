<div align="center">

# Producer Tag

### You're the artist. Your code is the beat.

**Every `git push` drops your personal, effects-processed producer tag.**

Windows · macOS · Linux · nothing to install

</div>

---

Every hit record opens with a tag: a few seconds of a producer's name, pitched down, drenched in reverb, riding an 808. Producers like Metro Boomin made the tag as iconic as the beat. Producer Tag brings that energy to your workflow: write the code, push it, and your tag announces that the drop just landed.

## Demo

<!--
  Demo GIF goes here: record a short clip of pushing from the Source Control
  panel with sound on (for example with a screen recorder that captures audio,
  then export a GIF plus a linked MP4 since GIFs are silent), save it as
  media/demo.gif and replace this comment with:
  ![Producer Tag demo](media/demo.gif)
-->

> Demo GIF coming soon. Until then: install it, hit **Producer Tag: Play Tag**, turn your speakers up.

## Features

- **Plays on every push.** Detects pushes through VS Code's built-in Git extension. Pushing from the Source Control panel, the command palette, or even the integrated terminal all count. Zero setup, no global git hooks.
- **Your name, your phrase.** Type any phrase (default: `${user} on the beat`) and your OS's own text-to-speech voice says it.
- **Studio effects, no studio.** Three effect chains inspired by famous tags, processed by a tiny built-in audio engine (pitch, bass boost, reverb, slapback echo, compression) with a synthesized 808 layered underneath:

  | Style | Vibe |
  |---|---|
  | `metro` | Dark: pitched down, bass boost, big hall reverb, slapback echo (default) |
  | `chop` | Chipmunk / drill: pitched up and sped up, short room reverb |
  | `khaled` | Hype: heavy compression, reverb, loud and in your face |
  | `clean` | Just your voice over the 808 |

- **Bring your own sound.** Point it at any WAV (or MP3 on most systems) and that becomes your tag.
- **Bundled tags that always work.** Three sounds ship inside the extension (`808`, `hats`, `riser`) and are used automatically if text-to-speech is not available.
- **Plays nice.** Volume control, cooldown so a burst of pushes does not turn into a remix, one-click toggle, and it never blocks or slows a push.

## Install

**From a VSIX (now):**

1. Download `producer-tag-<version>.vsix` from the [Releases](https://github.com/OmarCodes022/producer-tag/releases) page, or build it yourself (see [Contributing](#contributing)).
2. In VS Code: Extensions view, `...` menu, **Install from VSIX...**, or from a terminal:

   ```bash
   code --install-extension producer-tag-1.0.0.vsix
   ```

**From the Marketplace / Open VSX:** coming soon. Search for "Producer Tag".

## Usage

1. Open any Git repository in VS Code.
2. Run **Producer Tag: Set Custom Tag** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and pick a phrase, your own audio file, or a bundled sound. You hear a preview right away.
3. Push. Hear yourself.

The **Tag** button (megaphone icon) in the status bar previews your tag; its tooltip shows what is loaded.

### Commands

| Command | What it does |
|---|---|
| `Producer Tag: Play Tag` | Preview your tag (works even while disabled) |
| `Producer Tag: Set Custom Tag` | Choose a phrase (TTS), your own audio file, or a bundled sound |
| `Producer Tag: Toggle` | Turn push tags on or off |
| `Producer Tag: Choose Effect Style` | Pick `metro`, `chop`, `khaled` or `clean` and preview it |
| `Producer Tag: Install Pre-Push Hook in This Repository (optional)` | Adds a tiny repo-local hook so the tag can fire the instant a push starts (see below) |
| `Producer Tag: Remove Pre-Push Hook from This Repository` | Removes that hook (only if Producer Tag installed it) |
| `Producer Tag: Show Log` | Shows what was detected, rendered and played |

## Settings

| Setting | Default | Description |
|---|---|---|
| `producerTag.enabled` | `true` | Play your tag when you push |
| `producerTag.source` | `tts` | `tts` (speak your phrase), `bundled` (shipped sound) or `file` (your own audio) |
| `producerTag.tagText` | `${user} on the beat` | The phrase to speak. `${user}` becomes your OS user name |
| `producerTag.style` | `metro` | Effect chain for the spoken tag: `metro`, `chop`, `khaled`, `clean` |
| `producerTag.voice` | `""` | TTS voice name (platform specific, empty for the system default) |
| `producerTag.boomVolume` | `0.7` | Level of the 808 under the vocal, `0` to `1` (`0` turns it off) |
| `producerTag.bundledTag` | `808` | Bundled sound: `808`, `hats`, `riser`. Also the fallback when TTS is unavailable |
| `producerTag.customFile` | `""` | Absolute path to your audio file (`~` allowed) when `source` is `file` |
| `producerTag.volume` | `80` | Playback volume, `0` to `100` |
| `producerTag.trigger` | `success` | `success`: play after a push lands. `attempt`: also play the moment a push starts, even if it fails |
| `producerTag.cooldownSeconds` | `5` | Minimum seconds between two tags |
| `producerTag.showStatusBar` | `true` | Show the status bar button |

Example `settings.json`:

```jsonc
{
  "producerTag.tagText": "${user} cooked this one",
  "producerTag.style": "metro",
  "producerTag.voice": "Daniel",
  "producerTag.volume": 70
}
```

## How it works

```
 you push (Source Control panel, palette or terminal)
        |
        v
 VS Code Git extension refreshes the repo state
        |   HEAD stays on the same commit while "ahead" drops to 0
        |   (or the branch gets an upstream on its first push)
        v
 Producer Tag sees a successful push  --(cooldown)-->  plays your tag
```

**Push detection.** The built-in Git extension does not publish a "push finished" event, so Producer Tag watches each repository's state instead. A successful push is the only everyday operation that keeps `HEAD` on the same commit while the branch catches up with its upstream, so commits, pulls, checkouts and resets are never mistaken for pushes. Because VS Code refreshes repository state when refs change on disk, terminal pushes are detected too, as long as the repository is open in VS Code.

**Rendering.** When your tag is text-to-speech, Producer Tag renders it once and caches the result, so a push plays instantly:

1. **TTS** with your OS's native engine writes a raw WAV.
2. **Effects** are applied by a small DSP engine written in TypeScript and shipped inside the extension (varispeed pitch, low-shelf bass boost, Schroeder reverb, slapback echo, compressor, soft clipper). No `sox`, no `ffmpeg`.
3. **808**: a sine sweep with a fast pitch drop and exponential decay is synthesized and mixed under the vocal, then the tag is normalized.

The rendered file lives in VS Code's extension storage and is re-rendered only when the phrase, voice, style or 808 level changes.

**Playback** uses the player your OS already has (see below). Volume is baked into a WAV copy before playback, so it sounds the same everywhere.

### The optional pre-push hook

You do not need it: pushes are detected without any hook. It exists for one case: with `producerTag.trigger` set to `attempt`, you want the tag to fire the instant a push *starts* (before the network round trip), including terminal pushes and pushes that end up failing.

**Producer Tag: Install Pre-Push Hook in This Repository** writes a small POSIX `sh` script to this repository's `pre-push` hook (respecting `core.hooksPath`). The hook plays nothing itself: it just writes a timestamp to `.git/producer-tag-push`, which the extension watches. It always exits successfully, so it can never block a push. If you already have a `pre-push` hook (Husky, lint-staged, secret scanners), Producer Tag leaves it untouched and offers a snippet you can paste into it. Nothing is ever written to your global git config.

## Cross-platform notes

| OS | Text-to-speech | Player | Needs anything? |
|---|---|---|---|
| **macOS** | `say` (built in) | `afplay` (built in) | No |
| **Windows** | System.Speech via PowerShell (built in) | PowerShell `SoundPlayer` / `MediaPlayer` (built in) | No |
| **Linux** | `espeak-ng`, `espeak` or `pico2wave` (optional) | `pw-play`, `paplay` or `aplay` (one ships with nearly every desktop) | Optional: a TTS engine |

- **Linux TTS is optional.** Without an engine, Producer Tag tells you once and plays the bundled tag instead. To speak your phrase: `sudo apt install espeak-ng` (Debian/Ubuntu), `sudo dnf install espeak-ng` (Fedora) or `sudo pacman -S espeak-ng` (Arch).
- **Custom MP3/OGG/etc. files on Linux** need `ffplay` (ffmpeg), `mpv` or `play` (sox). WAV works with the default players. On macOS and Windows common formats work out of the box.
- **Voice names are platform specific.** macOS: run `say -v '?'` (for example `Samantha`, `Daniel`). Windows: names such as `Microsoft David Desktop` or `Microsoft Zira Desktop` (Settings, Time & Language, Speech). espeak-ng: `espeak-ng --voices` (for example `en-us+m3`). An unknown voice falls back to the bundled tag and logs why.
- **Remote development** (SSH, WSL, Dev Containers, Codespaces): the extension runs where your Git repository is, so audio plays on the remote machine, which usually has no speakers. Local folders are the supported setup for now.
- Nothing is downloaded at runtime and no binaries are bundled. Everything the extension runs is part of your OS (or something you installed yourself).

## Known limitations

- Detection follows the **checked-out branch**. Pushing another branch (`git push origin other-branch`) or only tags is not detected, unless you use the optional hook with `trigger: attempt`.
- **Sync** (pull then push in one go) is detected when the push changes the branch state VS Code observes; if a sync both pulls new commits and pushes in a single refresh, the tag may not play.
- Pushes made while the repository is not open in VS Code (or with `git.autorefresh` turned off) are not detected.

## Troubleshooting

- **No sound on push?** Run **Producer Tag: Show Log** and push again. You should see `push (push) in <repo>`. If nothing shows up, make sure the repository appears in the Source Control view and `git.enabled` is on.
- **Hear the 808 but not your words?** TTS failed and the bundled tag played. The log (and a one-time notification) says why, typically a missing Linux TTS engine or an unknown voice name.
- **Too loud at 3 AM?** `Producer Tag: Toggle`, or lower `producerTag.volume`.

## Contributing

Pull requests are welcome. Ideas: more styles, per-event tags (commit, merge), a sound for failed pushes, richer bundled beats.

```bash
git clone https://github.com/OmarCodes022/producer-tag.git
cd producer-tag
npm install
npm run compile      # typecheck + bundle to dist/extension.js
npm test             # unit tests (Node's built-in test runner)
```

- Press `F5` in VS Code to launch an Extension Development Host with the extension loaded.
- `npm run package` builds a `.vsix` with `vsce`.
- `npm run generate:tags` regenerates the bundled sounds in `media/tags/` from `src/audio/synth.ts`.

Project layout:

```
src/
  extension.ts          activation, commands, status bar
  config.ts             settings validation (pure)
  tagSource.ts          bundled / file / TTS tag resolution and render cache
  audioPlayer.ts        spawns the OS player
  audio/                WAV codec, DSP effects, 808 synth, style chains (pure)
  platform/             per-OS player and TTS selection, PATH lookup (pure)
  push/                 push detection, Git extension wiring, optional hook
test/                   unit tests for everything pure
media/tags/             bundled sounds
```

Keep pure logic free of `vscode` imports so it stays unit testable, and run `npm test` before opening a PR.

## License

[MIT](LICENSE)

Producer Tag is a fan-made tribute to producer culture. It is not affiliated with or endorsed by any artist, and it ships no samples or lyrics from anyone's records: every sound is synthesized or spoken by your own computer.
